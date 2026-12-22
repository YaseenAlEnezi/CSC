import { useEffect, useState, useSyncExternalStore } from 'react'
import { call } from '../../app/api.js'

export const REFRESH_MS = 5000

const watchVisibility = (changed) => {
  document.addEventListener('visibilitychange', changed)
  return () => document.removeEventListener('visibilitychange', changed)
}
const isVisible = () => document.visibilityState === 'visible'

/**
 * Reads a channel for one server every few seconds, only while `enabled` and the window
 * can be seen. The next read is planned after the last one ends, so they never pile up.
 *
 * @param {string} channel
 * @param {string} serverId
 * @param {boolean} enabled
 * @param {(data: any) => void} [onData] must not change between renders
 */
export function usePoll(channel, serverId, enabled, onData) {
  const [result, setResult] = useState({ data: null, error: null })
  const visible = useSyncExternalStore(watchVisibility, isVisible)
  const running = enabled && visible

  useEffect(() => {
    if (!running) return
    let stopped = false
    let timer = null
    async function read() {
      try {
        const data = await call(channel, { serverId })
        if (stopped) return
        onData?.(data)
        setResult({ data, error: null })
      } catch (error) {
        if (stopped) return
        setResult((previous) => ({ data: previous.data, error }))
      }
      timer = setTimeout(read, REFRESH_MS)
    }
    read()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [channel, serverId, running, onData])

  return result
}
