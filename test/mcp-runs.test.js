import { describe, expect, it, vi } from 'vitest'
import { createRuns } from '../src/main/features/mcp/runs.js'

function setup(options = {}) {
  const runs = createRuns({ allowed: async () => true, onAsk() {}, onChange() {}, onEnd() {}, ...options })
  const start = vi.fn(async () => ({ state: 'success' }))
  const request = (key, extra = {}) =>
    runs.request({
      key,
      grant: JSON.stringify(['app', 'server', key]),
      app: { id: 'app', name: 'A' },
      connection: 'c',
      serverId: 'server',
      serverName: 'S',
      title: 'T',
      facts: [],
      start,
      ...extra,
    })
  return { runs, start, request }
}

describe('runs', () => {
  it('expires a question nobody answers, and never runs it', async () => {
    vi.useFakeTimers()
    const { runs, start, request } = setup({ expiryMs: 1000 })
    const run = request('a')
    vi.advanceTimersByTime(1001)
    vi.useRealTimers()
    expect(run.state).toBe('expired')
    runs.answer(run.id, 'once')
    expect(start).not.toHaveBeenCalled()
  })

  it('lets five wait at once', () => {
    const { request } = setup()
    for (const key of 'abcde') request(key)
    expect(() => request('f')).toThrow('Too many')
  })

  it('asks again after access was revoked, and checks access before starting', async () => {
    const allowed = vi.fn(async () => true)
    const { runs, start, request } = setup({ allowed })
    runs.answer(request('a').id, 'session')
    await vi.waitFor(() => expect(start).toHaveBeenCalledTimes(1))
    expect(request('a').state).not.toBe('waiting_for_approval')
    await vi.waitFor(() => expect(start).toHaveBeenCalledTimes(2))
    runs.revoke({ appId: 'app' })
    const asked = request('a')
    expect(asked.state).toBe('waiting_for_approval')
    allowed.mockResolvedValue(false)
    runs.answer(asked.id, 'once')
    await vi.waitFor(() => expect(asked.state).toBe('cancelled'))
    expect(start).toHaveBeenCalledTimes(2)
  })
})
