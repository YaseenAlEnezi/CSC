import { useCallback, useEffect, useState } from 'react'
import { Copy, Pencil, Play, Plus, Trash2, Zap } from 'lucide-react'
import { call, subscribe } from '../../app/api.js'
import { useConnection } from '../../app/connection.jsx'
import {
  ago,
  Button,
  ConfirmDialog,
  dateTime,
  Dialog,
  EmptyState,
  ErrorState,
  IconButton,
  Loading,
  StatusBadge,
  useToast,
} from '../../ui/index.js'
import { Offline } from '../connection/index.jsx'
import { ActionForm } from './ActionForm.jsx'
import { RunView } from './RunView.jsx'
import { useActionRun } from './useActionRun.js'
import '../docker/docker.css'
import '../projects/projects.css'
import './actions.css'

const TONES = { success: 'success', failed: 'danger', cancelled: undefined }
const SHOWN = 4

function ActionsScreen({ server, active }) {
  const { statusOf } = useConnection()
  const connected = statusOf(server.id).state === 'connected'
  const toast = useToast()
  const [actions, setActions] = useState(null)
  const [error, setError] = useState(null)
  const [dialog, setDialog] = useState(null)

  const reload = useCallback(async () => {
    try {
      setActions(await call('actions:list', { serverId: server.id }))
      setError(null)
    } catch (failure) {
      setError(failure)
    }
  }, [server.id])

  const { run, start, cancel, close: closeRun } = useActionRun(server.id, reload)

  // An AI can run an action too.
  useEffect(
    () =>
      subscribe('actions:event', (event) => {
        if (event.serverId === server.id && event.type === 'end') reload()
      }),
    [server.id, reload],
  )

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (active) reload()
  }, [active, reload])

  const close = () => setDialog(null)
  const attempt = async (work) => {
    try {
      await work()
    } catch (failure) {
      if (failure.code !== 'CANCELLED') toast.error(failure.message)
    }
  }
  const save = async (action) => {
    await call('actions:save', { serverId: server.id, action })
    close()
    await reload()
  }

  if (run) {
    // "Run again" runs the action as it is now.
    const latest = actions?.find((item) => item.id === run.action.id) ?? run.action
    return (
      <RunView
        run={run}
        onCancel={() => attempt(cancel)}
        onBack={closeRun}
        onRetry={() => attempt(() => start(latest))}
      />
    )
  }
  if (error && !actions) return <ErrorState message={error.message} onRetry={reload} />
  if (!actions) return <Loading label="Loading actions…" />

  const create = (
    <Button compact onClick={() => setDialog({ kind: 'edit' })}>
      <Plus size={14} aria-hidden /> New action
    </Button>
  )

  return (
    <>
      {!connected && actions.length === 0 && (
        <Offline server={server} icon={Zap} title="Quick actions" message="Connect to the server to run actions on it." />
      )}
      {connected && actions.length === 0 && (
        <EmptyState
          icon={Zap}
          title="Quick actions"
          message="Save the commands you type again and again, then run them all with one click."
        >
          {create}
        </EmptyState>
      )}
      {actions.length > 0 && (
        <>
          <div className="view-head">
            <h2>Quick actions</h2>
            <span className="spring" />
            {!connected && <span className="muted">Connect to the server to run them.</span>}
            {create}
          </div>
          <ul className="action-cards">
            {actions.map((action) => (
              <li key={action.id} className="panel action-card">
                <div className="action-top">
                  <h3 dir="auto">{action.name}</h3>
                  {action.lastRun && (
                    <span className="action-last" data-tip={dateTime(action.lastRun.at)}>
                      <StatusBadge tone={TONES[action.lastRun.status]}>{action.lastRun.status}</StatusBadge>
                      <span className="muted nowrap">{ago(action.lastRun.at)}</span>
                    </span>
                  )}
                </div>
                <ol dir="ltr">
                  {action.steps.slice(0, SHOWN).map((step, index) => (
                    <li key={index} className="clip">
                      {step}
                    </li>
                  ))}
                </ol>
                {action.steps.length > SHOWN && <p className="muted">+{action.steps.length - SHOWN} more</p>}
                <div className="action-tools">
                  <Button
                    variant="soft"
                    compact
                    aria-label={`Run ${action.name}`}
                    disabled={!connected || action.running}
                    onClick={() => setDialog({ kind: 'run', action })}
                  >
                    <Play size={14} aria-hidden /> Run
                  </Button>
                  <span className="spring" />
                  <IconButton
                    icon={Pencil}
                    label="Edit"
                    target={action.name}
                    onClick={() => setDialog({ kind: 'edit', action })}
                  />
                  <IconButton
                    icon={Copy}
                    label="Duplicate"
                    target={action.name}
                    onClick={() =>
                      setDialog({ kind: 'edit', action: { name: `${action.name} copy`, steps: action.steps } })
                    }
                  />
                  <IconButton
                    icon={Trash2}
                    label="Remove"
                    target={action.name}
                    variant="destructive"
                    disabled={action.running}
                    onClick={() => setDialog({ kind: 'delete', action })}
                  />
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      {dialog?.kind === 'edit' && <ActionForm action={dialog.action} onSave={save} onClose={close} />}
      {dialog?.kind === 'run' && (
        <Dialog
          open
          title={`Run ${dialog.action.name}?`}
          onClose={close}
          actions={
            <>
              <Button variant="secondary" onClick={close}>
                Cancel
              </Button>
              <Button
                autoFocus
                onClick={() => {
                  close()
                  attempt(() => start(dialog.action))
                }}
              >
                Run
              </Button>
            </>
          }
        >
          <p>
            On <strong dir="auto">{server.name}</strong>:
          </p>
          <pre className="action-preview" dir="ltr">
            {dialog.action.steps.join('\n')}
          </pre>
        </Dialog>
      )}
      <ConfirmDialog
        open={dialog?.kind === 'delete'}
        title="Remove this action?"
        message="Nothing on the server is touched."
        confirmLabel="Remove"
        serverName={server.name}
        target={dialog?.action?.name}
        onConfirm={() => {
          const { id } = dialog.action
          close()
          attempt(async () => {
            await call('actions:delete', { serverId: server.id, id })
            await reload()
          })
        }}
        onCancel={close}
      />
    </>
  )
}

// Kept alive, so that a running action is still shown after looking at another screen.
export default { id: 'actions', label: 'Actions', icon: Zap, keepAlive: true, Component: ActionsScreen }
