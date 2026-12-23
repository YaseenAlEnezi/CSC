import { useCallback, useEffect, useRef, useState } from 'react'
import { call } from '../../app/api.js'
import { keepAnswer, lastAnswer } from '../../app/cache.js'

const EMPTY = { data: null, error: null }

/**
 * Reads a channel for one server while `enabled`, starting from the last answer, and again every `every` milliseconds while the last load
 * worked. A failure waits for Retry, so that a sudo question is not repeated.
 */
export function useResource(channel, serverId, { enabled, every }) {
  const [state, setState] = useState(() => ({ data: lastAnswer(serverId, channel), error: null }))
  const busy = useRef(null)

  const reload = useCallback(() => {
    busy.current ??= call(channel, { serverId })
      .then(
        (data) => {
          keepAnswer(serverId, channel, data)
          setState({ data, error: null })
        },
        (error) => setState((previous) => ({ data: previous.data, error })),
      )
      .finally(() => {
        busy.current = null
      })
    return busy.current
  }, [channel, serverId])

  // After a change: a load already under way may show what was there before it.
  const refresh = useCallback(() => Promise.resolve(busy.current).then(reload), [reload])

  useEffect(() => {
    if (enabled) reload()
    // eslint-disable-next-line react-hooks/set-state-in-effect
    else setState(EMPTY)
  }, [enabled, reload])

  const failed = state.error !== null
  useEffect(() => {
    if (!enabled || failed) return undefined
    const timer = setInterval(() => !document.hidden && reload(), every)
    return () => clearInterval(timer)
  }, [enabled, failed, every, reload])

  return { ...state, reload, refresh }
}
