import { CscError } from '../../../shared/errors.js'

/** pm2 can print notices, some in brackets, before the JSON. */
export function findList(text) {
  for (const { index } of text.matchAll(/\[\s*[{\]]/g)) {
    try {
      const value = JSON.parse(text.slice(index).trim())
      if (Array.isArray(value)) return value
    } catch {
      // Not the start of the list. The error quotes the text, which holds secrets: drop it.
    }
  }
  throw new CscError('COMMAND_FAILED', 'PM2 did not return a list that CSC can read.')
}

const number = (value) => (Number.isFinite(value) ? value : 0)

/**
 * `pm2 jlist` includes every environment variable of every app. Each field is
 * picked by name, so nothing else leaves this function.
 */
export function parseProcesses(text) {
  const now = Number(/^csc-now (\d+)$/m.exec(text)?.[1]) * 1000
  return findList(text).map((item) => {
    const env = item.pm2_env ?? {}
    const status = String(env.status ?? 'unknown')
    const started = number(env.pm_uptime)
    return {
      id: number(item.pm_id),
      name: String(item.name ?? ''),
      namespace: String(env.namespace ?? 'default'),
      mode: env.exec_mode === 'cluster_mode' ? 'cluster' : 'fork',
      status,
      pid: number(item.pid) || null,
      cpu: number(item.monit?.cpu),
      memory: number(item.monit?.memory),
      restarts: number(env.restart_time),
      uptimeMs: status === 'online' && started && now ? Math.max(0, now - started) : null,
    }
  })
}
