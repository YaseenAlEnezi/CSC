import { X } from 'lucide-react'
import { call } from '../../app/api.js'
import { Button } from '../../ui/index.js'
import { formatSize } from './format.js'

const percent = ({ done, size, state }) =>
  state === 'done' || size === 0 ? 100 : Math.min(100, Math.floor((done / size) * 100))

const STATES = { done: 'Done', cancelled: 'Cancelled' }

export function Transfers({ transfers, onDismiss }) {
  if (transfers.length === 0) return null
  return (
    <ul className="files-transfers" aria-label="Transfers">
      {transfers.map((transfer) => (
        <li key={transfer.id}>
          <span className="files-transfer-name" dir="auto">
            {transfer.direction === 'upload' ? '↑' : '↓'} {transfer.name}
          </span>
          <progress max="100" value={percent(transfer)} aria-label={`${transfer.name} progress`} />
          <span className={transfer.state === 'error' ? 'danger' : 'muted'} dir="auto">
            {transfer.state === 'running'
              ? `${formatSize(transfer.done)} of ${formatSize(transfer.size)}`
              : (transfer.error ?? STATES[transfer.state])}
          </span>
          {transfer.state === 'running' ? (
            <Button variant="quiet" compact onClick={() => call('files:cancel', { id: transfer.id })}>
              Cancel
            </Button>
          ) : (
            <Button variant="quiet" compact aria-label="Dismiss" onClick={() => onDismiss(transfer.id)}>
              <X size={13} aria-hidden />
            </Button>
          )}
        </li>
      ))}
    </ul>
  )
}
