import { useState } from 'react'
import { Pause, Play, RotateCw } from 'lucide-react'
import { IconButton, LogViewer, StatusBadge } from '../../ui/index.js'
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
      {message && (
        <p className="notice danger" role="alert" dir="auto">
          {message}
        </p>
      )}
      <LogViewer lines={frozen ?? lines} label={label}>
        <StatusBadge tone={frozen ? 'neutral' : tone}>{frozen ? 'paused' : text}</StatusBadge>
        <IconButton
          icon={frozen ? Play : Pause}
          label={frozen ? 'Resume' : 'Pause'}
          onClick={() => setFrozen(frozen ? null : lines)}
        />
        <IconButton icon={RotateCw} label="Restart" onClick={onRestart} />
      </LogViewer>
    </div>
  )
}
