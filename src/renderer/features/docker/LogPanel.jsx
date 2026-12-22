import { useEffect, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { call, subscribe } from '../../app/api.js'
import { Button, LogViewer } from '../../ui/index.js'
import { addChunk } from './logLines.js'

/** A followed log. Closing it, or leaving the screen, stops the remote command. */
export function LogPanel(props) {
  const [attempt, setAttempt] = useState(0)
  // A new key starts again with an empty log.
  return <Follow key={attempt} {...props} onAgain={() => setAttempt(attempt + 1)} />
}

function Follow({ channel, payload, title, onClose, onAgain }) {
  const [lines, setLines] = useState([])
  const [ended, setEnded] = useState(null)
  const request = JSON.stringify(payload)

  useEffect(() => {
    const streamId = crypto.randomUUID()
    const all = []
    const partial = {}
    let timer = null
    const show = () => {
      timer = null
      setLines(all.slice())
    }
    // Drawing at most ten times a second keeps a busy log from freezing the window.
    const later = () => {
      timer ??= setTimeout(show, 100)
    }
    const offData = subscribe('stream:data', (event) => {
      if (event.streamId !== streamId) return
      addChunk(all, partial, event)
      later()
    })
    const offEnd = subscribe('stream:end', (event) => {
      if (event.streamId !== streamId) return
      for (const source of Object.keys(partial)) {
        if (partial[source]) addChunk(all, partial, { data: '\n', source })
      }
      later()
      setEnded(event.error?.message ?? 'The log ended.')
    })
    const started = call(channel, { ...JSON.parse(request), streamId })
    started.catch((error) => setEnded(error.message))

    return () => {
      offData()
      offEnd()
      clearTimeout(timer)
      // Stop only once it has started, or the stop would find nothing.
      started.then(() => call('stream:stop', { streamId })).catch(() => {})
    }
  }, [channel, request])

  return (
    <div className="log-panel">
      <div className="toolbar">
        <Button variant="quiet" compact onClick={onClose}>
          <ArrowLeft size={14} aria-hidden /> Back
        </Button>
        <h2 dir="auto">{title}</h2>
        {ended && (
          <>
            <span className="muted" dir="auto" role="status">
              {ended}
            </span>
            <Button variant="secondary" compact onClick={onAgain}>
              Follow again
            </Button>
          </>
        )}
      </div>
      <LogViewer lines={lines} label={title} />
    </div>
  )
}
