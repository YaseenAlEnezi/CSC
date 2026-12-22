import { useEffect, useRef, useState } from 'react'
import { call, subscribe } from '../../app/api.js'
import { createLineBuffer } from './lineBuffer.js'

const FLUSH_MS = 150

/**
 * Follows a remote stream for as long as the component is mounted.
 *
 * @param {(streamId: string) => Promise<unknown>} start Asks the main process to
 *   open the stream under this id. It is called again only when `key` changes.
 * @param {string} key
 * @returns {{ lines: string[], status: 'starting' | 'live' | 'ended' | 'error', message: string | null }}
 */
export function useLogStream(start, key) {
  const [state, setState] = useState({ key, lines: [], status: 'starting', message: null })
  const latest = useRef(start)
  useEffect(() => {
    latest.current = start
  })

  useEffect(() => {
    const streamId = crypto.randomUUID()
    const buffer = createLineBuffer()
    let gone = false
    let changed = true
    let status = 'starting'
    let message = null
    // Batched, so that a busy log does not redraw on every chunk.
    const flush = () => {
      if (!changed) return
      changed = false
      setState({ key, lines: buffer.lines(), status, message })
    }
    const stop = () => call('stream:stop', { streamId }).catch(() => {})
    const finish = (next, text) => {
      buffer.end()
      status = next
      message = text
      changed = true
      flush()
    }

    const offData = subscribe('stream:data', (event) => {
      if (event.streamId !== streamId) return
      buffer.push(event.data, event.source)
      status = 'live'
      changed = true
    })
    const offEnd = subscribe('stream:end', (event) => {
      if (event.streamId !== streamId) return
      if (event.error) finish('error', event.error.message)
      else if (event.code) finish('error', `The log command stopped with code ${event.code}.`)
      else finish('ended', null)
    })
    const timer = setInterval(flush, FLUSH_MS)

    latest.current(streamId).then(
      () => {
        // The screen was left while the stream was opening.
        if (gone) return stop()
        if (status === 'starting') {
          status = 'live'
          changed = true
        }
      },
      (error) => {
        if (!gone) finish('error', error.message)
      },
    )

    return () => {
      gone = true
      clearInterval(timer)
      offData()
      offEnd()
      stop()
    }
  }, [key])

  // Lines of the previous source are not shown under the new one.
  return state.key === key ? state : { lines: [], status: 'starting', message: null }
}
