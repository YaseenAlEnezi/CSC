import { useState } from 'react'
import { Pause, Play, RotateCw } from 'lucide-react'
import { Button, LogViewer, StatusBadge } from '../../ui/index.js'
import { useLogStream } from './useLogStream.js'
import './logs.css'

const BADGES = {
  starting: ['info', 'opening'],
  live: ['success', 'live'],
  ended: ['neutral', 'ended'],
  error: ['danger', 'stopped'],
}

/**
 * A live log with pause and restart, for any screen that has a stream to show:
 *
 *   <LogStream streamKey={name} label="Container log"
 *     start={(streamId) => call('docker:logs', { serverId, name, streamId })} />
 *
 * The stream is stopped when this unmounts.
 *
 * @param {{ start: (streamId: string) => Promise<unknown>, streamKey: string, label?: string }} props
 */
export function LogStream({ start, streamKey, label }) {
  const [run, setRun] = useState(0)
  return (
    <Run key={`${run}:${streamKey}`} start={start} streamKey={streamKey} label={label} onRestart={() => setRun(run + 1)} />
  )
}

function Run({ start, streamKey, label, onRestart }) {
  const { lines, status, message } = useLogStream(start, streamKey)
  // Pausing freezes the view; the stream goes on filling the buffer behind it.
  const [frozen, setFrozen] = useState(null)
  const [tone, text] = BADGES[status]

  return (
    <div className="log-stream">
      <div className="toolbar">
        <StatusBadge tone={tone}>{frozen ? 'paused' : text}</StatusBadge>
        <Button variant="secondary" compact onClick={() => setFrozen(frozen ? null : lines)}>
          {frozen ? <Play size={13} aria-hidden /> : <Pause size={13} aria-hidden />}{' '}
          {frozen ? 'Resume' : 'Pause'}
        </Button>
        <Button variant="secondary" compact onClick={onRestart}>
          <RotateCw size={13} aria-hidden /> Restart
        </Button>
        {message && (
          <span className="danger" role="alert" dir="auto">
            {message}
          </span>
        )}
      </div>
      <LogViewer lines={frozen ?? lines} label={label} />
    </div>
  )
}
