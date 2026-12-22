import { ArrowLeft } from 'lucide-react'
import { call } from '../../app/api.js'
import { Button } from '../../ui/index.js'
import { LogStream } from '../logs/LogStream.jsx'

/** The followed log of one container or process, with the way back. */
export function LogPanel({ channel, payload, title, onClose }) {
  return (
    <div className="log-panel">
      <div className="toolbar">
        <Button variant="quiet" compact onClick={onClose}>
          <ArrowLeft size={14} aria-hidden /> Back
        </Button>
        <h2 dir="auto">{title}</h2>
      </div>
      <LogStream
        streamKey={`${channel}:${payload.id}`}
        label={title}
        start={(streamId) => call(channel, { ...payload, streamId })}
      />
    </div>
  )
}
