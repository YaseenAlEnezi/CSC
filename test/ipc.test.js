import { describe, expect, it, vi } from 'vitest'
import { registerFeatures } from '../src/main/features/index.js'
import { createIpc } from '../src/main/ipc.js'
import { createBridge } from '../src/shared/bridge.js'
import { INVOKE_CHANNELS } from '../src/shared/channels.js'
import { CscError } from '../src/shared/errors.js'

function setup({ trusted = true } = {}) {
  const handlers = new Map()
  const ipcMain = { handle: (channel, handler) => handlers.set(channel, handler) }
  const send = vi.fn()
  const ipc = createIpc({ ipcMain, isTrustedSender: () => trusted, send })
  return { ipc, send, handlers, run: (channel, payload) => handlers.get(channel)({}, payload) }
}

describe('ipc', () => {
  it('refuses to register or emit an unlisted channel', () => {
    const { ipc, send } = setup()
    expect(() => ipc.handle('shell:run', () => {})).toThrow('Unlisted')
    expect(() => ipc.emit('shell:output', {})).toThrow('Unlisted')
    expect(send).not.toHaveBeenCalled()
  })

  it('rejects an untrusted sender without running the handler', async () => {
    const { ipc, run } = setup({ trusted: false })
    const handler = vi.fn()
    ipc.handle('servers:list', handler)
    expect(await run('servers:list')).toMatchObject({ ok: false, error: { code: 'PERMISSION_DENIED' } })
    expect(handler).not.toHaveBeenCalled()
  })

  it('wraps results and errors, and hides unknown error text', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { ipc, run } = setup()
    ipc.handle('servers:list', () => [1])
    ipc.handle('servers:save', () => {
      throw new CscError('INVALID_INPUT', 'Bad port.')
    })
    ipc.handle('servers:delete', () => {
      throw new Error('password=hunter2')
    })
    expect(await run('servers:list')).toEqual({ ok: true, data: [1] })
    expect(await run('servers:save')).toEqual({
      ok: false,
      error: { code: 'INVALID_INPUT', message: 'Bad port.' },
    })
    const unknown = await run('servers:delete')
    expect(unknown.error.code).toBe('COMMAND_FAILED')
    expect(unknown.error.message).not.toContain('hunter2')
  })

  it('has a handler for every listed channel', () => {
    const { ipc, handlers } = setup()
    registerFeatures({ ipc, stores: {}, ssh: {} })
    expect([...handlers.keys()].sort()).toEqual([...INVOKE_CHANNELS].sort())
  })
})

describe('preload bridge', () => {
  it('never forwards an unlisted channel', async () => {
    const ipcRenderer = { invoke: vi.fn(), on: vi.fn() }
    const bridge = createBridge(ipcRenderer)
    expect(await bridge.invoke('shell:run')).toMatchObject({ ok: false, error: { code: 'INVALID_INPUT' } })
    expect(() => bridge.on('shell:output', () => {})).toThrow('Unknown channel')
    expect(ipcRenderer.invoke).not.toHaveBeenCalled()
    expect(ipcRenderer.on).not.toHaveBeenCalled()
  })
})
