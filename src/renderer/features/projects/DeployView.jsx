import { ArrowLeft } from 'lucide-react'
import { Button, LogViewer, StatusBadge } from '../../ui/index.js'

const TONES = { running: 'info', done: 'success', success: 'success', failed: 'danger' }

export function DeployView({ run, onCancel, onBack, onRetry, onStash }) {
  const running = run.status === 'running'
  return (
    <div className="log-panel">
      <div className="toolbar">
        <Button variant="quiet" compact onClick={onBack} disabled={running}>
          <ArrowLeft size={14} aria-hidden /> Back
        </Button>
        <h2 dir="auto">Deploy: {run.title}</h2>
        <StatusBadge tone={TONES[run.status]}>{run.status}</StatusBadge>
        {running && (
          <Button variant="destructive" compact onClick={onCancel}>
            Cancel deploy
          </Button>
        )}
      </div>
      {run.projects.map((project) => (
        <div key={project.id} className="deploy-steps">
          <strong dir="auto">{project.name}</strong>
          <ol>
            {project.steps.map((step) => (
              <li key={step.id}>
                {step.label} <StatusBadge tone={TONES[step.state]}>{step.state}</StatusBadge>
              </li>
            ))}
          </ol>
        </div>
      ))}
      {run.failure && run.status === 'failed' && (
        <div className="toolbar" role="alert">
          <span className="danger">
            {run.failure.localChanges
              ? 'Files changed on the server block the pull.'
              : `Stopped: ${run.failure.message}`}
          </span>
          {run.failure.localChanges && (
            <Button compact onClick={onStash}>
              Stash and retry
            </Button>
          )}
          <Button variant="secondary" compact onClick={onRetry}>
            Deploy again
          </Button>
        </div>
      )}
      <LogViewer lines={run.lines} label="Deploy output" />
    </div>
  )
}
