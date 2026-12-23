import { useCallback, useState } from 'react'
import { Container, Play, RefreshCw, RotateCw, ScrollText, Square, Trash2 } from 'lucide-react'
import { call } from '../../app/api.js'
import { useConnection } from '../../app/connection.jsx'
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  IconButton,
  Loading,
  SearchInput,
  StatusBadge,
  useToast,
} from '../../ui/index.js'
import { filterRows } from '../../ui/filter.js'
import { Offline } from '../connection/index.jsx'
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
    return (
      <Offline server={server} icon={Container} title="Docker" message="Connect to the server to see its containers." />
    )
  }
  if (logs) {
    return (
      <LogPanel
        channel="docker:logs"
        payload={{ serverId: server.id, id: logs.id }}
        title={logs.name}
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

  if (!list.data) {
    return (
      <>
        <h2>Docker</h2>
        <Loading label="Loading containers…" />
      </>
    )
  }

  const usage = new Map((stats.data ?? []).map((row) => [row.id, row]))
  const groups = byProject(filterRows(list.data, SEARCHED, query))

  return (
    <>
      {list.error && (
        <p className="notice danger" role="alert">
          {list.error.message} Press Refresh to try again.
        </p>
      )}
      <section className="panel">
        <div className="panel-head">
          <h2>
            Docker <small aria-hidden>{list.data.length}</small>
          </h2>
          <SearchInput label="Search containers" value={query} onChange={setQuery} />
          <IconButton icon={RefreshCw} label="Refresh" onClick={list.reload} />
        </div>
        {stats.error && (
          <p className="muted panel-note">CPU and memory are not available: {stats.error.message}</p>
        )}
        {groups.length === 0 && (
          <p className="muted panel-empty">
            {list.data.length === 0 ? 'This server has no containers.' : 'No matches.'}
          </p>
        )}
        {groups.length > 0 && (
          <div className="panel-scroll">
            <table>
              <thead>
                <tr>
                  {['Container', 'State', 'Ports', 'CPU', 'Memory'].map((header) => (
                    <th key={header} scope="col">
                      {header}
                    </th>
                  ))}
                  <th scope="col">
                    <span className="visually-hidden">Actions</span>
                  </th>
                </tr>
              </thead>
              {groups.map((group) => (
                <tbody key={group.project ?? ''}>
                  <tr className="group-row">
                    <th colSpan={6} scope="colgroup" dir="auto">
                      {group.project ?? 'Without Compose'}
                      {group.project && <span className="count"> Compose project</span>}
                    </th>
                  </tr>
                  {group.items.map((item) => {
                    const running = ['running', 'restarting', 'paused'].includes(item.state)
                    const button = (action, label, icon, variant) => (
                      <IconButton
                        icon={icon}
                        label={label}
                        target={item.name}
                        variant={variant ?? 'quiet'}
                        disabled={busy !== null}
                        onClick={() => ask(action, item)}
                      />
                    )
                    return (
                      <tr key={item.id}>
                        <td dir="auto">
                          <span className="title">{item.name}</span>
                          <span className="sub">{item.image}</span>
                        </td>
                        <td>
                          <StatusBadge tone={TONES[item.state]}>{item.state}</StatusBadge>
                          <span className="sub">{item.status}</span>
                        </td>
                        <td className="mono">{item.ports || '–'}</td>
                        <td className="number">{(running && usage.get(item.id)?.cpu) || '–'}</td>
                        <td className="number">{(running && usage.get(item.id)?.memory) || '–'}</td>
                        <td>
                          <div className="actions">
                            {running ? (
                              <>
                                {button('restart', 'Restart', RotateCw)}
                                {button('stop', 'Stop', Square, 'destructive')}
                              </>
                            ) : (
                              <>
                                {button('start', 'Start', Play)}
                                {button('remove', 'Remove', Trash2, 'destructive')}
                              </>
                            )}
                            <IconButton icon={ScrollText} label="Logs of" target={item.name} data-tip="Logs" onClick={() => setLogs(item)} />
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              ))}
            </table>
          </div>
        )}
      </section>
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
