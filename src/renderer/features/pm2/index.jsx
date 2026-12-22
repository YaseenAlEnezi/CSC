import { useCallback, useState } from 'react'
import { Activity, RefreshCw } from 'lucide-react'
import { call } from '../../app/api.js'
import { useConnection } from '../../app/connection.jsx'
import { Button, ConfirmDialog, EmptyState, ErrorState, StatusBadge, Table, useToast } from '../../ui/index.js'
import { LogPanel } from '../docker/LogPanel.jsx'
import { useResource } from '../docker/useResource.js'
import { formatBytes, formatUptime } from './format.js'
import '../docker/docker.css'

const TONES = { online: 'success', launching: 'info', stopping: 'info', errored: 'danger' }
const CONFIRM = {
  stop: { title: 'Stop this process?', label: 'Stop' },
  restart: { title: 'Restart this process?', label: 'Restart' },
  save: {
    title: 'Save the process list?',
    label: 'Save',
    message: 'This replaces the saved list, which PM2 restores after the server restarts.',
  },
}

function PM2Screen({ server, active }) {
  const { statusOf } = useConnection()
  const connected = statusOf(server.id).state === 'connected'
  const toast = useToast()
  const load = useCallback(() => call('pm2:list', { serverId: server.id }), [server.id])
  const list = useResource(load, { enabled: connected && active, every: 5000 })

  const [pending, setPending] = useState(null)
  const [busy, setBusy] = useState(false)
  const [logs, setLogs] = useState(null)

  async function act(action, item) {
    setPending(null)
    setBusy(true)
    try {
      if (action === 'save') await call('pm2:save', { serverId: server.id })
      else await call('pm2:action', { serverId: server.id, id: item.id, action })
      toast.success(action === 'save' ? 'Process list saved.' : `${item.name}: ${action} done.`)
    } catch (error) {
      if (error.code !== 'CANCELLED') toast.error(error.message)
    }
    await list.refresh()
    setBusy(false)
  }

  const ask = (action, item) => (CONFIRM[action] ? setPending({ action, item }) : act(action, item))
  const retry = (
    <Button variant="secondary" onClick={list.reload}>
      Check again
    </Button>
  )

  if (!connected) {
    return <EmptyState icon={Activity} title="PM2" message="Connect to the server to see its processes." />
  }
  if (logs) {
    return (
      <LogPanel
        channel="pm2:logs"
        payload={{ serverId: server.id, id: logs.id }}
        title={`Logs: ${logs.name}`}
        onClose={() => setLogs(null)}
      />
    )
  }
  if (list.error?.code === 'TOOL_MISSING') {
    return (
      <EmptyState icon={Activity} title="PM2" message={list.error.message}>
        {retry}
      </EmptyState>
    )
  }
  if (list.error && !list.data) return <ErrorState message={list.error.message} onRetry={list.reload} />
  if (list.data && !list.data.running) {
    return (
      <EmptyState
        icon={Activity}
        title="PM2"
        message={`PM2 is not running for ${server.username}. CSC does not start it just by looking.`}
      >
        {retry}
      </EmptyState>
    )
  }

  const button = (action, label, item, variant = 'secondary') => (
    <Button
      variant={variant}
      compact
      disabled={busy}
      aria-label={`${label} ${item.name}`}
      onClick={() => ask(action, item)}
    >
      {label}
    </Button>
  )
  const columns = [
    {
      key: 'name',
      header: 'Process',
      render: (item) => (
        <>
          {item.name}
          <span className="sub">
            #{item.id} · {item.mode}
            {item.namespace !== 'default' && ` · ${item.namespace}`}
          </span>
        </>
      ),
    },
    {
      key: 'status',
      header: 'State',
      render: (item) => <StatusBadge tone={TONES[item.status]}>{item.status}</StatusBadge>,
    },
    { key: 'cpu', header: 'CPU', render: (item) => <span className="number">{item.cpu}%</span> },
    {
      key: 'memory',
      header: 'Memory',
      render: (item) => <span className="number">{formatBytes(item.memory)}</span>,
    },
    { key: 'restarts', header: 'Restarts' },
    { key: 'uptimeMs', header: 'Uptime', render: (item) => formatUptime(item.uptimeMs) },
    {
      key: 'actions',
      header: 'Actions',
      searchText: () => '',
      render: (item) => (
        <div className="actions">
          {item.status === 'online' || item.status === 'launching' ? (
            <>
              {button('stop', 'Stop', item, 'destructive')}
              {button('restart', 'Restart', item)}
              {button('reload', 'Reload', item)}
            </>
          ) : (
            button('start', 'Start', item)
          )}
          <Button variant="quiet" compact aria-label={`Logs of ${item.name}`} onClick={() => setLogs(item)}>
            Logs
          </Button>
        </div>
      ),
    },
  ]

  return (
    <>
      <div className="resource-head">
        <h2>PM2</h2>
        <div className="toolbar">
          <Button variant="secondary" compact disabled={busy || !list.data} onClick={() => ask('save')}>
            Save list
          </Button>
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
      {!list.data && <p className="muted">Loading processes…</p>}
      {list.data && (
        <Table
          columns={columns}
          rows={list.data.processes}
          rowKey={(item) => String(item.id)}
          searchLabel="Search processes"
          emptyMessage="PM2 has no processes."
        />
      )}
      <ConfirmDialog
        open={pending !== null}
        title={pending ? CONFIRM[pending.action].title : ''}
        message={pending && CONFIRM[pending.action].message}
        confirmLabel={pending ? CONFIRM[pending.action].label : ''}
        serverName={server.name}
        target={pending?.item?.name ?? 'The saved PM2 process list'}
        onConfirm={() => act(pending.action, pending.item)}
        onCancel={() => setPending(null)}
      />
    </>
  )
}

export default { id: 'pm2', label: 'PM2', icon: Activity, Component: PM2Screen }
