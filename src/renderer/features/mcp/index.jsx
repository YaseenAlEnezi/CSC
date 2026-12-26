import { useCallback, useEffect, useState } from 'react'
import { Square, Trash2 } from 'lucide-react'
import { call, subscribe } from '../../app/api.js'
import { useServers } from '../../app/servers.jsx'
import {
  Button,
  ConfirmDialog,
  Dialog,
  ErrorState,
  IconButton,
  Loading,
  Segmented,
  StatusBadge,
  Table,
  ago,
  dateTime,
  useToast,
} from '../../ui/index.js'
import './mcp.css'

const LEVELS = [
  { value: 'off', label: 'Off' },
  { value: 'read', label: 'Read' },
  { value: 'act', label: 'Read and act' },
]
const APPS = [
  { kind: 'claude-code', label: 'Claude Code' },
  { kind: 'claude-desktop', label: 'Claude Desktop' },
  { kind: 'other', label: 'Cursor or other' },
]

const STATE_NAMES = { waiting_for_approval: 'waiting', success: 'done' }
const STATE_TONES = { waiting_for_approval: 'info', running: 'info', success: 'success', failed: 'danger' }
const FAILED = ['failed', 'denied', 'expired']

/** What a change printed, read again while it runs. */
function RunOutput({ id, onClose }) {
  const [found, setFound] = useState(null)
  const live = !found || found.state === 'running' || found.state === 'waiting_for_approval'

  useEffect(() => {
    let current = true
    const read = () =>
      call('mcp:run', { id }).then(
        (next) => current && setFound(next),
        () => {},
      )
    read()
    const timer = live ? setInterval(read, 1000) : null
    return () => {
      current = false
      clearInterval(timer)
    }
  }, [id, live])

  return (
    <Dialog open title={found?.title ?? 'Output'} onClose={onClose} actions={<Button onClick={onClose}>Close</Button>}>
      {found?.message && <p dir="auto">{found.message}</p>}
      <pre className="ai-code">{found?.output || 'No output.'}</pre>
    </Dialog>
  )
}

/** Which AI apps on this computer may use which servers. */
export default function AiAccess() {
  const [state, setState] = useState(null)
  const [error, setError] = useState(null)
  const { servers } = useServers()
  const toast = useToast()
  const [setup, setSetup] = useState(null)
  const [removing, setRemoving] = useState(null)
  const [viewing, setViewing] = useState(null)

  const reload = useCallback(
    () =>
      call('mcp:state').then(
        (next) => {
          setState(next)
          setError(null)
        },
        (problem) => setError(problem),
      ),
    [],
  )

  useEffect(() => {
    reload()
    return subscribe('mcp:changed', reload)
  }, [reload])

  if (!state) {
    return error ? (
      <ErrorState message={error.message} onRetry={reload} />
    ) : (
      <section className="screen">
        <Loading label="Loading…" />
      </section>
    )
  }

  const run = (channel, payload) => call(channel, payload).catch((problem) => toast.error(problem.message))
  const addApp = async (kind) => {
    const added = await run('mcp:add-app', { kind })
    if (added) setSetup(added)
  }

  return (
    <section className="screen">
      <header className="home-head">
        <div>
          <h1>AI access</h1>
          <p className="muted">Let AI apps on this computer see your servers through CSC.</p>
        </div>
        <label className="switch-label">
          <input
            type="checkbox"
            className="switch"
            checked={state.enabled}
            onChange={(event) => run('mcp:set-enabled', { enabled: event.target.checked })}
          />
          {state.enabled ? 'On' : 'Off'}
        </label>
      </header>

      {state.status === 'elsewhere' && (
        <p className="notice">Another copy of CSC is open and serves AI access. Close it to use this one.</p>
      )}
      {state.status === 'failed' && <p className="notice danger">AI access could not start. See the app log.</p>}
      <p className="notice">
        AI apps never get your passwords or keys. Logs and output are cleaned of the secrets CSC knows, but a server can
        print one in a form nobody expects, and what the AI reads goes to the company that runs it.
      </p>

      <Table
        title="Servers"
        searchLabel="Search servers"
        rows={servers}
        rowKey={(server) => server.id}
        emptyMessage="No servers yet."
        columns={[
          {
            key: 'name',
            header: 'Server',
            searchText: (server) => `${server.name} ${server.host}`,
            render: (server) => (
              <>
                <span className="title">{server.name}</span>
                <span className="sub mono">{server.host}</span>
              </>
            ),
          },
          {
            key: 'level',
            header: 'What AI may do',
            end: true,
            render: (server) => (
              <Segmented
                label={`AI access to ${server.name}`}
                options={LEVELS}
                value={state.access[server.id] ?? 'off'}
                onChange={(level) => run('mcp:set-access', { serverId: server.id, level })}
              />
            ),
          },
        ]}
      />

      <section className="panel">
        <div className="panel-head">
          <h2>Connected apps</h2>
          {APPS.map((app) => (
            <Button
              key={app.kind}
              variant="secondary"
              compact
              disabled={Boolean(state.blocked)}
              onClick={() => addApp(app.kind)}
            >
              Add {app.label}
            </Button>
          ))}
        </div>
        {state.blocked && <p className="panel-note danger">{state.blocked}</p>}
        {state.apps.length === 0 ? (
          <p className="muted panel-empty">No app is connected yet.</p>
        ) : (
          <ul className="ai-apps">
            {state.apps.map((app) => (
              <li key={app.id}>
                <span className="title" dir="auto">
                  {app.name}
                </span>
                <span className="muted">added {ago(app.createdAt)}</span>
                <span className="spring" />
                <IconButton
                  icon={Trash2}
                  variant="destructive"
                  label="Remove app"
                  target={app.name}
                  onClick={() => setRemoving(app)}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      {state.runs.length > 0 && (
        <Table
          title="Changes asked for"
          searchLabel="Search changes"
          rows={state.runs}
          rowKey={(row) => row.id}
          note="Since CSC opened."
          columns={[
            { key: 'app', header: 'App' },
            { key: 'server', header: 'Server' },
            { key: 'title', header: 'What' },
            {
              key: 'state',
              header: 'State',
              render: (row) => <StatusBadge tone={STATE_TONES[row.state]}>{STATE_NAMES[row.state] ?? row.state}</StatusBadge>,
            },
            {
              key: 'actions',
              header: '',
              end: true,
              render: (row) => (
                <div className="actions">
                  <Button variant="soft" compact onClick={() => setViewing(row.id)}>
                    Output
                  </Button>
                  {(row.state === 'running' || row.state === 'waiting_for_approval') && (
                    <IconButton
                      icon={Square}
                      variant="destructive"
                      label="Cancel"
                      target={row.title}
                      onClick={() => run('mcp:cancel-run', { id: row.id })}
                    />
                  )}
                </div>
              ),
            },
          ]}
        />
      )}

      <Table
        title="Activity"
        searchLabel="Search activity"
        rows={state.calls.map((entry, index) => ({ ...entry, key: `${entry.time}-${index}` }))}
        rowKey={(entry) => entry.key}
        emptyMessage="Nothing was asked yet."
        columns={[
          { key: 'time', header: 'Time', render: (entry) => <span data-tip={dateTime(entry.time)}>{ago(entry.time)}</span> },
          { key: 'app', header: 'App' },
          { key: 'server', header: 'Server' },
          {
            key: 'tool',
            header: 'Asked for',
            searchText: (entry) => `${entry.tool} ${entry.target}`,
            render: (entry) => (
              <>
                <span className="mono">{entry.tool}</span>
                {entry.target && <span className="sub">{entry.target}</span>}
              </>
            ),
          },
          {
            key: 'result',
            header: 'Result',
            render: (entry) => (
              <span className={FAILED.includes(entry.result) ? 'danger' : 'muted'}>
                {STATE_NAMES[entry.result] ?? entry.result}
              </span>
            ),
          },
        ]}
      />

      {viewing && <RunOutput id={viewing} onClose={() => setViewing(null)} />}
      <Setup setup={setup} onClose={() => setSetup(null)} />
      <ConfirmDialog
        open={Boolean(removing)}
        title="Remove this app?"
        serverName="All servers"
        target={removing?.name ?? ''}
        message="It can no longer ask CSC for anything. Add it again to reconnect it."
        confirmLabel="Remove"
        onConfirm={() => {
          run('mcp:remove-app', { id: removing.id })
          setRemoving(null)
        }}
        onCancel={() => setRemoving(null)}
      />
    </section>
  )
}

const STEPS = {
  'claude-code': 'Run this once in a terminal on this computer, then start Claude Code again.',
  'claude-desktop': 'CSC added itself to Claude Desktop. Quit Claude Desktop completely and open it again.',
  other: 'Add this to the app’s MCP settings (in Cursor: Settings, then MCP), then restart it.',
}

function Setup({ setup, onClose }) {
  const toast = useToast()
  const copy = () =>
    navigator.clipboard.writeText(setup.text).then(
      () => toast.success('Copied.'),
      () => toast.error('Could not copy.'),
    )

  return (
    <Dialog
      open={Boolean(setup)}
      title={`Connect ${setup?.name ?? ''}`}
      onClose={onClose}
      actions={
        <>
          {setup?.text && (
            <Button variant="secondary" onClick={copy}>
              Copy
            </Button>
          )}
          <Button onClick={onClose}>Done</Button>
        </>
      }
    >
      {setup && (
        <>
          <p>{STEPS[setup.kind]}</p>
          {setup.text && (
            <>
              <pre className="ai-code">{setup.text}</pre>
              <p className="muted">It holds this app’s own token, and is shown only now.</p>
            </>
          )}
          {setup.file && <p className="fingerprint">{setup.file}</p>}
        </>
      )}
    </Dialog>
  )
}
