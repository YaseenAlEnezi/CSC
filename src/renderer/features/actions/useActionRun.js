import { useCallback, useEffect, useRef, useState } from 'react'
import { call, subscribe } from '../../app/api.js'
import { createLineBuffer } from '../logs/lineBuffer.js'

const FLUSH_MS = 150

/** The run this screen started: the command it is on, its output, and how it ended. */
export function useActionRun(serverId, onEnd) {
  const [run, setRun] = useState(null)
  const current = useRef(null)
  const ended = useRef(onEnd)
  useEffect(() => {
    ended.current = onEnd
  })

  useEffect(() => {
    let changed = false
    const off = subscribe('actions:event', (event) => {
      const active = current.current
      if (event.runId !== active?.state.id) return
      if (event.type === 'output') active.buffer.push(event.data, 'stdout')
      else if (event.type === 'step') active.state = { ...active.state, step: event.index }
      else {
        active.buffer.end()
        active.state = { ...active.state, status: event.status, message: event.message }
        ended.current()
      }
      changed = true
    })
    const timer = setInterval(() => {
      const active = current.current
      if (!changed || !active) return
      changed = false
      setRun({ ...active.state, lines: active.buffer.lines() })
    }, FLUSH_MS)
    return () => {
      off()
      clearInterval(timer)
    }
  }, [])

  const start = useCallback(
    async (action) => {
      const id = crypto.randomUUID()
      // The steps are copied: the run shows what was sent, also after an edit.
      const state = { id, action, status: 'running', step: 0, message: null }
      current.current = { state, buffer: createLineBuffer() }
      setRun({ ...state, lines: [] })
      try {
        await call('actions:run', { serverId, runId: id, id: action.id })
      } catch (error) {
        current.current = null
        setRun(null)
        throw error
      }
    },
    [serverId],
  )

  const cancel = useCallback(() => call('actions:cancel', { runId: current.current?.state.id }), [])
  const close = useCallback(() => {
    current.current = null
    setRun(null)
  }, [])

  return { run, start, cancel, close }
}
