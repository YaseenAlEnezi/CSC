import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { register } from '../src/main/features/actions/index.js'
import { actionScript, markerReader } from '../src/main/features/actions/script.js'
import { createActions } from '../src/main/store/actions.js'

const posix = process.platform !== 'win32'

function read(chunks) {
  const out = []
  const reader = markerReader('m-1', { onText: (text) => out.push(text), onStep: (index) => out.push(index) })
  chunks.forEach((chunk) => reader.push(chunk))
  reader.end()
  return out
}

describe('markers between steps', () => {
  it('are found however the output is cut', () => {
    const all = 'a\x01m-1 0\x01b\x01c\x01m-1 12\x01d'
    for (let cut = 1; cut < all.length; cut += 1) {
      const out = read([all.slice(0, cut), all.slice(cut)])
      expect(out.filter((item) => typeof item === 'number')).toEqual([0, 12])
      expect(out.filter((item) => typeof item === 'string').join('')).toBe('ab\x01cd')
    }
  })
})

describe('quick actions', () => {
  let dir
  let runs
  let stops
  const handlers = new Map()
  const events = []
  const invoke = (channel, payload) => handlers.get(channel)({ serverId: 'one', ...payload })

  /** Stands in for the server: the script really runs, in a local shell. */
  const ssh = {
    stream(_serverId, script, { onData, onEnd }) {
      let code = 0
      let output
      try {
        output = execFileSync('sh', ['-c', script], { env: { ...process.env, HOME: dir }, stdio: 'pipe' })
      } catch (error) {
        code = error.status
        output = error.stdout
      }
      onData(output.toString())
      queueMicrotask(() => onEnd({ code, error: null }))
      return { stop: () => stops.push(true) }
    },
  }

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "csc actions ' مشروع-"))
    runs = 0
    stops = []
    events.length = 0
  })
  afterEach(() => rm(dir, { recursive: true, force: true }))

  let feature
  const start = () => {
    feature = register({
      ipc: {
        handle: (channel, handler) => handlers.set(channel, handler),
        emit: (_channel, event) => events.push(event),
      },
      stores: { actions: createActions(join(dir, 'actions.json')) },
      ssh,
    })
  }

  async function run(steps) {
    const action = await invoke('actions:save', { action: { name: 'Update', steps } })
    const runId = `run${(runs += 1)}`
    await invoke('actions:run', { runId, id: action.id })
    await feature.wait(runId)
    const mine = events.filter((event) => event.runId === runId)
    return {
      action,
      end: mine.at(-1),
      output: mine.map((event) => event.data ?? '').join(''),
      steps: mine.filter((event) => event.type === 'step').map((event) => event.index),
    }
  }

  it.skipIf(!posix)('runs the commands in one shell, in order', async () => {
    start()
    await mkdir(join(dir, 'hassa_delivery'))
    const result = await run(['cd hassa_delivery', '  ', "echo \"it's $(basename \"$PWD\")\" > ../seen"])
    expect(result.end).toMatchObject({ type: 'end', status: 'success', message: null })
    expect(result.steps).toEqual([0, 1, 2])
    expect(result.output).toContain('$ cd hassa_delivery\n')
    expect(await readFile(join(dir, 'seen'), 'utf8')).toBe("it's hassa_delivery\n")
    const [saved] = await invoke('actions:list', {})
    expect(saved.lastRun.status).toBe('success')
  })

  it.skipIf(!posix)('stops at the first command that fails', async () => {
    start()
    const result = await run(['echo one', 'sh -c "exit 3"', 'echo three > after'])
    expect(result.end).toMatchObject({ status: 'failed', message: 'Command 2 failed with exit code 3.' })
    expect(result.steps).toEqual([0, 1])
    await expect(readFile(join(dir, 'after'))).rejects.toThrow()
  })

  it.skipIf(!posix)('does not call an early exit a success', async () => {
    start()
    const result = await run(['exit 0', 'echo two'])
    expect(result.end.status).toBe('failed')
  })

  it.skipIf(!posix)('fails a command with an unfinished quote', async () => {
    start()
    const result = await run(['echo "open', 'echo after > after'])
    expect(result.end.status).toBe('failed')
    await expect(readFile(join(dir, 'after'))).rejects.toThrow()
  })

  it('refuses an action without a name or commands', () => {
    start()
    expect(() => invoke('actions:save', { action: { name: ' ', steps: ['ls'] } })).toThrow('name')
    expect(() => invoke('actions:save', { action: { name: 'x', steps: [' '] } })).toThrow('command')
    expect(() => invoke('actions:save', { action: { name: 'x', steps: ['a\nb'] } })).toThrow('character')
  })

  it('keeps every server its own actions', async () => {
    start()
    await invoke('actions:save', { action: { name: 'x', steps: ['ls'] } })
    expect(await invoke('actions:list', { serverId: 'two' })).toEqual([])
  })

  it('builds a script that a POSIX shell accepts', () => {
    if (posix) execFileSync('sh', ['-n', '-c', actionScript(['cd a', "echo 'b'"], 'm-1')])
  })
})
