import { useCallback, useState } from 'react'
import { Container, RefreshCw } from 'lucide-react'
import { call } from '../../app/api.js'
import { useConnection } from '../../app/connection.jsx'
import { Button, ConfirmDialog, EmptyState, ErrorState, StatusBadge, useToast } from '../../ui/index.js'
import { filterRows } from '../../ui/filter.js'
import { byProject } from './groups.js'
import { LogPanel } from './LogPanel.jsx'
import { useResource } from './useResource.js'
import './docker.css'

const TONES = { running: 'success', restarting: 'info', paused: 'info', dead: 'danger' }
const CONFIRM = {
  stop: { title: 'Stop this container?', label: 'Stop' },
  restart: { title: 'Restart this container?', label: 'Restart' },
  remove: {
    title: 'Remove this container?',
    label: 'Remove',
    message: 'The container and the files written inside it are deleted. Named volumes stay.',
  },
}
const SEARCHED = ['name', 'image', 'state', 'ports', 'project', 'service'].map((key) => ({ key }))

function DockerScreen({ server, active }) {
  const { statusOf } = useConnection()
  const connected = statusOf(server.id).state === 'connected'
  const enabled = connected && active
  const toast = useToast()

  const loadList = useCallback(() => call('docker:list', { serverId: server.id }), [server.id])
  const loadStats = useCallback(() => call('docker:stats', { serverId: server.id }), [server.id])
  const list = useResource(loadList, { enabled, every: 5000 })
  // Waits for the list, so that both do not ask for the sudo password.
  const stats = useResource(loadStats, { enabled: enabled && list.data !== null, every: 10000 })

  const [query, setQuery] = useState('')
  const [pending, setPending] = useState(null)
  const [busy, setBusy] = useState(null)
  const [logs, setLogs] = useState(null)

  async function act(action, container) {
    setPending(null)
    setBusy(container.id)
    try {
      await call('docker:action', { serverId: server.id, id: container.id, action })
      toast.success(`${container.name}: ${action} done.`)
    } catch (error) {
      if (error.code !== 'CANCELLED') toast.error(error.message)
    }
    await list.refresh()
    setBusy(null)
  }

  const ask = (action, container) =>
    CONFIRM[action] ? setPending({ action, container }) : act(action, container)

  if (!connected) {
    return <EmptyState icon={Container} title="Docker" message="Connect to the server to see its containers." />
  }
  if (logs) {
    return (
      <LogPanel
        channel="docker:logs"
        payload={{ serverId: server.id, id: logs.id }}
        title={`Logs: ${logs.name}`}
        onClose={() => setLogs(null)}
      />
    )
  }
  if (list.error?.code === 'TOOL_MISSING') {
    return (
      <EmptyState icon={Container} title="Docker" message={list.error.message}>
        <Button variant="secondary" onClick={list.reload}>
          Check again
        </Button>
      </EmptyState>
    )
  }
  if (list.error && !list.data) return <ErrorState message={list.error.message} onRetry={list.reload} />

  const usage = new Map((stats.data ?? []).map((row) => [row.id, row]))
  const groups = byProject(filterRows(list.data ?? [], SEARCHED, query))

  return (
    <>
      <div className="resource-head">
        <h2>Docker</h2>
        <div className="toolbar">
          <input
            type="search"
            className="control"
            dir="auto"
            placeholder="Search containers"
            aria-label="Search containers"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <Button variant="secondary" compact onClick={list.reload}>
            <RefreshCw size={13} aria-hidden /> Refresh
          </Button>
        </div>
      </div>
      {list.error && (
        <p className="danger" role="alert">
          {list.error.message} Press Refresh to try again.
        </p>
      )}
      {stats.error && <p className="muted">CPU and memory are not available: {stats.error.message}</p>}
      {!list.data && <p className="muted">Loading containers…</p>}
      {list.data?.length === 0 && <p className="muted">This server has no containers.</p>}
      {list.data?.length > 0 && groups.length === 0 && <p className="muted">No matches.</p>}
      {groups.length > 0 && (
        <table>
          <thead>
            <tr>
              {['Container', 'State', 'Ports', 'CPU', 'Memory', 'Actions'].map((header) => (
                <th key={header} scope="col">
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          {groups.map((group) => (
            <tbody key={group.project ?? ''}>
              <tr className="group-row">
                <th colSpan={6} scope="colgroup" dir="auto">
                  {group.project ? `Compose: ${group.project}` : 'Without Compose'}
                </th>
              </tr>
              {group.items.map((item) => {
                const running = ['running', 'restarting', 'paused'].includes(item.state)
                const button = (action, label, variant = 'secondary') => (
                  <Button
                    variant={variant}
                    compact
                    disabled={busy !== null}
                    aria-label={`${label} ${item.name}`}
                    onClick={() => ask(action, item)}
                  >
                    {label}
                  </Button>
                )
                return (
                  <tr key={item.id}>
                    <td dir="auto">
                      {item.name}
                      <span className="sub">{item.image}</span>
                    </td>
                    <td>
                      <StatusBadge tone={TONES[item.state]}>{item.state}</StatusBadge>
                      <span className="sub">{item.status}</span>
                    </td>
                    <td>
                      <span className="sub">{item.ports}</span>
                    </td>
                    <td className="number">{(running && usage.get(item.id)?.cpu) || '–'}</td>
                    <td className="number">{(running && usage.get(item.id)?.memory) || '–'}</td>
                    <td>
                      <div className="actions">
                        {running ? (
                          <>
                            {button('stop', 'Stop', 'destructive')}
                            {button('restart', 'Restart')}
                          </>
                        ) : (
                          <>
                            {button('start', 'Start')}
                            {button('remove', 'Remove', 'destructive')}
                          </>
                        )}
                        <Button
                          variant="quiet"
                          compact
                          aria-label={`Logs of ${item.name}`}
                          onClick={() => setLogs(item)}
                        >
                          Logs
                        </Button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          ))}
        </table>
      )}
      <ConfirmDialog
        open={pending !== null}
        title={pending ? CONFIRM[pending.action].title : ''}
        message={pending && CONFIRM[pending.action].message}
        confirmLabel={pending ? CONFIRM[pending.action].label : ''}
        serverName={server.name}
        target={pending?.container.name}
        onConfirm={() => act(pending.action, pending.container)}
        onCancel={() => setPending(null)}
      />
    </>
  )
}

export default { id: 'docker', label: 'Docker', icon: Container, Component: DockerScreen }
