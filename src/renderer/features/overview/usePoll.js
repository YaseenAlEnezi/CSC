import { useEffect, useState, useSyncExternalStore } from 'react'
import { call } from '../../app/api.js'
import { keepAnswer, lastAnswer } from '../../app/cache.js'

export const REFRESH_MS = 5000
// The first reading has no rates yet: they need a second one to compare with.
const MEASURE_MS = 1000

const watchVisibility = (changed) => {
  document.addEventListener('visibilitychange', changed)
  return () => document.removeEventListener('visibilitychange', changed)
}
const isVisible = () => document.visibilityState === 'visible'

/**
 * Reads a channel for one server every few seconds, only while `enabled` and the window
 * can be seen. It starts from the last answer, if there is one. The next read is planned after the last one ends, so they never pile up.
 *
 * @param {string} channel
 * @param {string} serverId
 * @param {boolean} enabled
 * @param {(data: any) => void} [onData] must not change between renders
 */
export function usePoll(channel, serverId, enabled, onData) {
  const [result, setResult] = useState(() => ({ data: lastAnswer(serverId, channel), error: null }))
  const visible = useSyncExternalStore(watchVisibility, isVisible)
  const running = enabled && visible

  useEffect(() => {
    if (!running) return
    let stopped = false
    let timer = null
    async function read() {
      let wait = REFRESH_MS
      try {
        const data = await call(channel, { serverId })
        if (stopped) return
        if (data.measuring) {
          wait = MEASURE_MS
          // Rates shown a moment ago are better than none.
          setResult((previous) => ({ data: previous.data ?? data, error: null }))
        } else {
          keepAnswer(serverId, channel, data)
          onData?.(data)
          setResult({ data, error: null })
        }
      } catch (error) {
        if (stopped) return
        setResult((previous) => ({ data: previous.data, error }))
      }
      timer = setTimeout(read, wait)
    }
    read()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [channel, serverId, running, onData])

  return result
}
