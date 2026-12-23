import { CscError } from '../../../shared/errors.js'

const PROCESSES_KEPT = 15
const COMMAND_LENGTH = 200

// Interfaces that carry traffic already counted on a real one, or that stays inside.
const VIRTUAL_INTERFACE = /^(lo$|veth|docker|br-|virbr|tun|tap|wg|tailscale|cni|flannel|cali)/
const PSEUDO_FILESYSTEM = /^(tmpfs|devtmpfs|squashfs|overlay|efivarfs|ramfs|devfs|iso9660|udf)$/

/** Splits the output at its "@@name" lines. */
export function sections(text) {
  const found = {}
  let current = null
  for (const line of text.split('\n')) {
    const header = /^@@(\w+)$/.exec(line)
    // Nothing after the process list can start a section: its text is not ours.
    if (header && current !== 'ps') {
      current = header[1]
      found[current] = []
    } else if (current && line !== '') {
      found[current].push(line)
    }
  }
  return found
}

function cpuTimes(lines = []) {
  const total = lines.find((line) => line.startsWith('cpu '))
  if (!total) {
    throw new CscError('TOOL_MISSING', 'This server has no /proc to read. CSC reads Linux servers.')
  }
  // user nice system idle iowait irq softirq steal. Guest time is already inside user.
  const values = total.trim().split(/\s+/).slice(1, 9).map(Number)
  return {
    total: values.reduce((sum, value) => sum + value, 0),
    idle: values[3] + (values[4] || 0),
    cores: Math.max(1, lines.filter((line) => /^cpu\d/.test(line)).length),
  }
}

const percent = (part, whole) => (whole > 0 ? Math.min(100, Math.max(0, (part / whole) * 100)) : 0)

/** `percent` and `ticks` are null when there is no earlier reading to compare with. */
function cpuUsage(found, earlier) {
  const after = cpuTimes(found.stat)
  if (!earlier) return { percent: null, cores: after.cores, ticks: null }
  const before = cpuTimes(earlier.stat)
  const elapsed = after.total - before.total
  return {
    percent: percent(elapsed - (after.idle - before.idle), elapsed),
    cores: after.cores,
    // The clock ticks that passed on one core, which process times are compared with.
    ticks: elapsed / after.cores,
  }
}

const uptimeOf = (lines = []) => Number(lines[0]?.split(' ')[0]) || 0

const SHORTEST_SECONDS = 0.5
const LONGEST_SECONDS = 30
const bootOf = (lines = []) => lines.find((line) => line.startsWith('btime '))

/**
 * Keeps each server's last counters, and gives the ones a new reading is compared with:
 * `null` when there are none, or when they are too old, or from before a restart.
 */
export function createCounters() {
  const kept = new Map()
  return function earlierThan(serverId, { stat, clock, net, tasks }) {
    const earlier = kept.get(serverId) ?? null
    const seconds = earlier && uptimeOf(clock) - uptimeOf(earlier.clock)
    const comparable = earlier && bootOf(stat) === bootOf(earlier.stat) && seconds >= 0
    // Two readings at almost the same moment say nothing: the next one uses the older.
    if (comparable && seconds < SHORTEST_SECONDS) return null
    kept.set(serverId, { stat, clock, net, tasks })
    return comparable && seconds <= LONGEST_SECONDS ? earlier : null
  }
}

export function memory(lines = []) {
  const kb = {}
  for (const line of lines) {
    const match = /^(\w+):\s+(\d+)/.exec(line)
    if (match) kb[match[1]] = Number(match[2]) * 1024
  }
  const total = kb.MemTotal ?? 0
  // The same "available" and "used" that `free` shows.
  const available = kb.MemAvailable ?? (kb.MemFree ?? 0) + (kb.Buffers ?? 0) + (kb.Cached ?? 0)
  const swapTotal = kb.SwapTotal ?? 0
  return {
    total,
    available,
    used: total - available,
    percent: percent(total - available, total),
    swapTotal,
    swapUsed: swapTotal - (kb.SwapFree ?? 0),
  }
}

/** Reads `df -PkT`. The percentage is df's own, which leaves reserved blocks out. */
export function disks(lines = []) {
  const found = new Map()
  for (const line of lines) {
    const match = /^(.+?)\s+(\S+)\s+(\d+)\s+(\d+)\s+(-?\d+)\s+(\d+)%\s+(\/.*)$/.exec(line)
    if (!match) continue
    const [, source, type, size, used, available, capacity, mount] = match
    // In a container the root folder itself is an overlay.
    if (PSEUDO_FILESYSTEM.test(type) && mount !== '/') continue
    if (Number(size) === 0) continue
    // One device mounted twice is one disk. Keep the shorter path.
    const key = source.startsWith('/') ? source : mount
    if (found.has(key) && found.get(key).mount.length <= mount.length) continue
    found.set(key, {
      source,
      type,
      mount,
      total: Number(size) * 1024,
      used: Number(used) * 1024,
      available: Math.max(0, Number(available)) * 1024,
      percent: Number(capacity),
    })
  }
  return [...found.values()].sort((a, b) => a.mount.localeCompare(b.mount))
}

function networkBytes(lines = []) {
  let received = 0
  let sent = 0
  for (const line of lines) {
    const match = /^\s*([^:]+):\s*(.*)$/.exec(line)
    if (!match || VIRTUAL_INTERFACE.test(match[1])) continue
    const values = match[2].trim().split(/\s+/).map(Number)
    received += values[0] || 0
    sent += values[8] || 0
  }
  return { received, sent }
}

function network(found, earlier) {
  if (!earlier) return { received: null, sent: null }
  const seconds = uptimeOf(found.clock) - uptimeOf(earlier.clock) || 1
  const before = networkBytes(earlier.net)
  const after = networkBytes(found.net)
  return {
    received: Math.max(0, after.received - before.received) / seconds,
    sent: Math.max(0, after.sent - before.sent) / seconds,
  }
}

/** /proc/<pid>/stat. The name can hold spaces and brackets, so split at the last ")". */
function tasks(lines = []) {
  const found = new Map()
  for (const line of lines) {
    const match = /^(\d+) \((.*)\) (.*)$/.exec(line)
    if (!match) continue
    const fields = match[3].split(' ')
    found.set(Number(match[1]), {
      name: match[2],
      parent: Number(fields[1]),
      ticks: Number(fields[11]) + Number(fields[12]),
      started: fields[19],
    })
  }
  return found
}

/** The busiest processes by CPU and by memory, measured since the earlier reading, as `top` does. */
function processes(found, earlier, ticks) {
  const before = tasks(earlier?.tasks)
  const after = tasks(found.tasks)
  const self = Number(found.self?.[0])
  const all = []
  for (const line of found.ps ?? []) {
    const match = /^\s*(\d+)\s+(\S+)\s+(\d+)\s+(.*)$/.exec(line)
    if (!match) continue
    const pid = Number(match[1])
    const task = after.get(pid)
    // Leave out this reading's own shell and commands.
    if (!task || pid === self || task.parent === self) continue
    const last = before.get(pid)
    const used = last?.started === task.started ? task.ticks - last.ticks : 0
    all.push({
      pid,
      user: match[2],
      name: task.name,
      command: match[4].slice(0, COMMAND_LENGTH),
      memory: Number(match[3]) * 1024,
      cpu: ticks === null ? null : ticks > 0 ? Math.max(0, (used / ticks) * 100) : 0,
    })
  }
  const busiest = (key) => [...all].sort((a, b) => b[key] - a[key] || b.memory - a.memory).slice(0, PROCESSES_KEPT)
  return [...new Set([...busiest('cpu'), ...busiest('memory')])]
}

/** Reads `ss -lntup`. Returns null when the server has no `ss`. */
export function ports(lines = []) {
  if (lines[0] === 'missing') return null
  const found = new Map()
  for (const line of lines) {
    const columns = line.trim().split(/\s+/)
    if (!/^(tcp|udp)$/.test(columns[0])) continue
    const local = columns[4] ?? ''
    const split = local.lastIndexOf(':')
    const port = Number(local.slice(split + 1))
    if (split < 0 || !port) continue
    // `ss` names the process only for the signed-in user's own, unless that is root.
    const names = [...line.matchAll(/\("([^"]*)",pid=/g)].map((match) => match[1])
    const process = [...new Set(names)].join(', ')
    const key = `${columns[0]}/${port}`
    const entry = found.get(key) ?? { protocol: columns[0], port, addresses: [], process: '' }
    const address = local.slice(0, split)
    if (!entry.addresses.includes(address)) entry.addresses.push(address)
    entry.process ||= process
    found.set(key, entry)
  }
  return [...found.values()].sort((a, b) => a.port - b.port || a.protocol.localeCompare(b.protocol))
}

function osName(lines = []) {
  const line = lines.find((item) => item.startsWith('PRETTY_NAME='))
  return line?.slice('PRETTY_NAME='.length).replace(/^["']|["']$/g, '') || 'Linux'
}

/**
 * What a server card on the home screen shows. `earlierOf` gives the counters to compare
 * with. Without them the rates are null and `measuring` is true.
 */
export function parseSummary(text, earlierOf = () => null) {
  const found = sections(text)
  const earlier = earlierOf(found)
  const cpu = cpuUsage(found, earlier)
  return {
    measuring: !earlier,
    cpu: { percent: cpu.percent, cores: cpu.cores },
    memory: memory(found.memory),
    disks: disks(found.disks),
  }
}

export function parseOverview(text, earlierOf = () => null) {
  const found = sections(text)
  const earlier = earlierOf(found)
  const cpu = cpuUsage(found, earlier)
  const [kernel = '', hostname = '', architecture = ''] = found.system ?? []
  return {
    measuring: !earlier,
    system: {
      os: osName(found.os),
      kernel,
      hostname,
      architecture,
      cpuModel: found.model?.[0]?.split(':').slice(1).join(':').trim() ?? '',
    },
    cpu: { percent: cpu.percent, cores: cpu.cores },
    memory: memory(found.memory),
    disks: disks(found.disks),
    load: (found.load?.[0] ?? '').split(' ').slice(0, 3).map(Number),
    uptime: uptimeOf(found.clock),
    network: network(found, earlier),
    processes: processes(found, earlier, cpu.ticks),
    ports: ports(found.ports),
  }
}
