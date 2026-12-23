import { ArrowLeft } from 'lucide-react'
import { call } from '../../app/api.js'
import { IconButton } from '../../ui/index.js'
import { LogStream } from '../logs/LogStream.jsx'
import './docker.css'

/** The followed log of one container or process, with the way back. */
export function LogPanel({ channel, payload, title, onClose }) {
  return (
    <div className="log-panel">
      <div className="view-head">
        <IconButton icon={ArrowLeft} label="Back" onClick={onClose} />
        <h2 dir="auto">{title}</h2>
        <span className="muted">log</span>
      </div>
      <LogStream
        streamKey={`${channel}:${payload.id}`}
        label={title}
        start={(streamId) => call(channel, { ...payload, streamId })}
      />
    </div>
  )
}
