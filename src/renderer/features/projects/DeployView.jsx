import { ArrowLeft, Check, LoaderCircle, X } from 'lucide-react'
import { Button, IconButton, LogViewer, StatusBadge } from '../../ui/index.js'

const TONES = { running: 'info', done: 'success', success: 'success', failed: 'danger' }
const ICONS = { done: Check, running: LoaderCircle, failed: X }

/** The steps of one project, joined by a line that fills as they finish. */
function Steps({ project }) {
  return (
    <section className="deploy-steps" aria-label={project.name}>
      <h3 dir="auto">{project.name}</h3>
      <ol>
        {project.steps.map((step) => {
          const Icon = ICONS[step.state]
          return (
            <li key={step.id} data-state={step.state}>
              <span className="deploy-node">{Icon && <Icon size={15} aria-hidden />}</span>
              {step.label} <span className="visually-hidden">{step.state}</span>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

export function DeployView({ run, onCancel, onBack, onRetry, onStash }) {
  const running = run.status === 'running'
  return (
    <div className="log-panel">
      <div className="view-head">
        <IconButton icon={ArrowLeft} label="Back" onClick={onBack} disabled={running} />
        <h2 dir="auto">Deploy: {run.title}</h2>
        <StatusBadge tone={TONES[run.status]}>{run.status}</StatusBadge>
        <span className="spring" />
        {running && (
          <Button variant="destructive" compact onClick={onCancel}>
            Cancel deploy
          </Button>
        )}
      </div>
      {run.projects.length > 0 && (
        <div className="panel deploy-projects">
          {run.projects.map((project) => (
            <Steps key={project.id} project={project} />
          ))}
        </div>
      )}
      {run.failure && run.status === 'failed' && (
        <div className="notice danger" role="alert">
          <span>
            {run.failure.localChanges
              ? 'Files changed on the server block the pull.'
              : `Stopped: ${run.failure.message}`}
          </span>
          <span className="spring" />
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
