import { ArrowLeft, Check, LoaderCircle, X } from 'lucide-react'
import { Button, IconButton, LogViewer, StatusBadge } from '../../ui/index.js'

const TONES = { running: 'info', success: 'success', failed: 'danger' }
const ICONS = { done: Check, running: LoaderCircle, failed: X }

function stateOf(run, index) {
  if (index < run.step) return 'done'
  if (index > run.step) return 'waiting'
  return run.status === 'running' ? 'running' : 'failed'
}

export function RunView({ run, onCancel, onBack, onRetry }) {
  const running = run.status === 'running'
  return (
    <div className="log-panel">
      <div className="view-head">
        <IconButton icon={ArrowLeft} label="Back" onClick={onBack} disabled={running} />
        <h2 dir="auto">{run.action.name}</h2>
        <StatusBadge tone={TONES[run.status]}>{run.status}</StatusBadge>
        <span className="spring" />
        {running ? (
          <Button variant="destructive" compact onClick={onCancel}>
            Stop
          </Button>
        ) : (
          <Button variant="secondary" compact onClick={onRetry}>
            Run again
          </Button>
        )}
      </div>
      {run.message && (
        <div className="notice danger" role="alert">
          {run.message}
        </div>
      )}
      <ol className="panel run-steps">
        {run.action.steps.map((step, index) => {
          const state = stateOf(run, index)
          const Icon = ICONS[state]
          return (
            <li key={index} data-state={state}>
              <span className="run-node">{Icon ? <Icon size={12} aria-hidden /> : index + 1}</span>
              <code dir="ltr">{step}</code>
              <span className="visually-hidden">{state}</span>
            </li>
          )
        })}
      </ol>
      <LogViewer lines={run.lines} label="Action output" />
    </div>
  )
}
