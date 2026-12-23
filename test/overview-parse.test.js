import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createCounters, disks, memory, parseOverview, parseSummary, ports, sections } from '../src/main/features/overview/parse.js'

// Captured from the overview script on Ubuntu 24.04, then trimmed to a few processes.
const ubuntu = readFileSync(new URL('./fixtures/overview-ubuntu.txt', import.meta.url), 'utf8')

describe('parseOverview', () => {
  const data = parseOverview(ubuntu)

  it('reads the system, load and uptime', () => {
    expect(data.system).toEqual({
      os: 'Ubuntu 24.04.5 LTS',
      kernel: 'Linux 6.8.0-generic',
      hostname: 'vm',
      architecture: 'x86_64',
      cpuModel: 'Intel(R) Xeon(R) Processor @ 2.30GHz',
    })
    expect(data.load).toEqual([0.12, 0.07, 0.02])
    expect(data.uptime).toBe(160.93)
    expect(data.cpu.cores).toBe(4)
  })

  it('counts memory the way free does', () => {
    expect(data.memory.total).toBe(16473164 * 1024)
    expect(data.memory.used).toBe((16473164 - 16056424) * 1024)
  })

  it('lists real disks with the percentage df shows', () => {
    expect(data.disks).toMatchObject([{ mount: '/', percent: 15, total: 264212084 * 1024 }])
  })

  it('lists ports and processes', () => {
    expect(data.ports).toEqual([
      { protocol: 'tcp', port: 8080, addresses: ['0.0.0.0'], process: 'python3' },
    ])
    expect(data.processes.map((item) => item.command)).toEqual([
      'python3 -m http.server 8080',
      '/sbin/init',
    ])
    expect(data.processes[0]).toMatchObject({ pid: 1943, user: 'root', memory: 18276 * 1024 })
  })

  it('refuses a server without /proc', () => {
    expect(() => parseOverview('@@stat\n')).toThrow(/Linux/)
  })
})

describe('rates', () => {
  const task = (ticks) => `7 (my (odd) app) R 1 7 7 0 -1 0 0 0 0 0 ${ticks} 0 0 0 20 0 1 0 500 0 0`
  const net = (received, sent) =>
    [`  eth0: ${received} 0 0 0 0 0 0 0 ${sent} 0`, `docker0: ${received * 9} 0 0 0 0 0 0 0 0 0`].join('\n')
  const reading = ({ busy, idle, at, received = 0, sent = 0, ticks = 0, boot = 1 }) =>
    [
      '@@stat', `cpu  ${busy} 0 0 ${idle} 0 0 0 0`, 'cpu0 0', 'cpu1 0', `btime ${boot}`,
      '@@clock', `${at} 0`,
      '@@net', net(received, sent),
      '@@tasks', task(ticks),
      '@@ps', '    7 deploy 2048 node خادم.js', '@@not-a-section', '@@memory',
    ].join('\n')
  const first = { busy: 100, idle: 900, at: '10.00', received: 1000, sent: 500, ticks: 10 }
  const second = { busy: 150, idle: 1050, at: '12.00', received: 5000, sent: 1500, ticks: 60 }

  function reader() {
    const earlierThan = createCounters()
    return (values, serverId = 'one') => parseOverview(reading(values), (found) => earlierThan(serverId, found))
  }

  it('come from the reading before', () => {
    const read = reader()
    read(first)
    const data = read(second)
    expect(data.measuring).toBe(false)
    expect(data.cpu.percent).toBe(25)
    expect(data.network).toEqual({ received: 2000, sent: 500 })
    // 50 of the 100 ticks one core had.
    expect(data.processes).toEqual([
      { pid: 7, user: 'deploy', name: 'my (odd) app', command: 'node خادم.js', memory: 2048 * 1024, cpu: 50 },
    ])
  })

  it('are null in the first reading of a server', () => {
    const read = reader()
    read(first)
    const data = read(second, 'two')
    expect(data).toMatchObject({ measuring: true, cpu: { percent: null, cores: 2 }, network: { received: null, sent: null } })
    expect(data.processes[0]).toMatchObject({ pid: 7, cpu: null })
  })

  it('are not worked out from a reading of the same moment, too old, or before a restart', () => {
    const read = reader()
    read(first)
    expect(read({ ...second, at: '10.10' }).measuring).toBe(true)
    // The reading of the same moment did not replace the first one.
    expect(read(second).cpu.percent).toBe(25)
    expect(read({ ...second, at: '60.00' }).measuring).toBe(true)
    expect(read({ ...second, at: '62.00', boot: 2 }).measuring).toBe(true)
    expect(read({ ...second, at: '5.00', boot: 2 }).measuring).toBe(true)
  })
})

it('does not let the process list start a section', () => {
  expect(sections('@@ps\n@@memory\nMemTotal: 1 kB').memory).toBeUndefined()
})

it('reads Debian disks, keeping one line per device and the root overlay', () => {
  const found = disks([
    'Filesystem     Type     1024-blocks    Used Available Capacity Mounted on',
    'udev           devtmpfs     1988000       0   1988000       0% /dev',
    'overlay        overlay     41000000 9000000  30000000      24% /',
    '/dev/sdb1      ext4       100000000 95000000   4000000      96% /mnt/my data',
    '/dev/sdb1      ext4       100000000 95000000   4000000      96% /srv/a/longer/bind',
    'overlay        overlay     41000000 9000000  30000000      24% /var/lib/docker/overlay2/x/merged',
  ])
  expect(found.map((disk) => [disk.mount, disk.percent])).toEqual([
    ['/', 24],
    ['/mnt/my data', 96],
  ])
})

it('works without MemAvailable and reports swap', () => {
  const found = memory(['MemTotal: 1000 kB', 'MemFree: 100 kB', 'Cached: 300 kB', 'SwapTotal: 50 kB', 'SwapFree: 20 kB'])
  expect(found).toMatchObject({ used: 600 * 1024, percent: 60, swapUsed: 30 * 1024 })
})

it('joins the addresses of a port and handles a missing ss', () => {
  expect(
    ports([
      'tcp LISTEN 0 511 0.0.0.0:80 0.0.0.0:* users:(("nginx",pid=1,fd=6),("nginx",pid=2,fd=6))',
      'tcp LISTEN 0 511 [::]:80 [::]:*',
      'udp UNCONN 0 0 127.0.0.53%lo:53 0.0.0.0:*',
    ]),
  ).toEqual([
    { protocol: 'udp', port: 53, addresses: ['127.0.0.53%lo'], process: '' },
    { protocol: 'tcp', port: 80, addresses: ['0.0.0.0', '[::]'], process: 'nginx' },
  ])
  expect(ports(['missing'])).toBeNull()
})

it('gives a server card its numbers', () => {
  const data = parseSummary(ubuntu)
  expect(data.cpu.cores).toBe(4)
  expect(data.disks).toHaveLength(1)
  expect(data.memory.percent).toBeGreaterThan(0)
})
