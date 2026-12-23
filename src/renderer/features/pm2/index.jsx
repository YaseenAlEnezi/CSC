import { useCallback, useState } from 'react'
import { Activity, Play, RefreshCw, RotateCw, Save, ScrollText, Square, Zap } from 'lucide-react'
import { call } from '../../app/api.js'
import { useConnection } from '../../app/connection.jsx'
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  IconButton,
  Loading,
  StatusBadge,
  Table,
  useToast,
} from '../../ui/index.js'
import { Offline } from '../connection/index.jsx'
import { LogPanel } from '../docker/LogPanel.jsx'
import { useResource } from '../docker/useResource.js'
import { formatBytes, formatUptime } from './format.js'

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
    return <Offline server={server} icon={Activity} title="PM2" message="Connect to the server to see its processes." />
  }
  if (logs) {
    return (
      <LogPanel
        channel="pm2:logs"
        payload={{ serverId: server.id, id: logs.id }}
        title={logs.name}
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

  const button = (action, label, icon, item, variant = 'quiet') => (
    <IconButton
      icon={icon}
      label={label}
      target={item.name}
      variant={variant}
      disabled={busy}
      onClick={() => ask(action, item)}
    />
  )
  const columns = [
    {
      key: 'name',
      header: 'Process',
      render: (item) => (
        <>
          <span className="title">{item.name}</span>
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
    { key: 'restarts', header: 'Restarts', render: (item) => <span className="number">{item.restarts}</span> },
    { key: 'uptimeMs', header: 'Uptime', render: (item) => <span className="number">{formatUptime(item.uptimeMs)}</span> },
    {
      key: 'actions',
      header: '',
      end: true,
      searchText: () => '',
      render: (item) => (
        <div className="actions">
          {item.status === 'online' || item.status === 'launching' ? (
            <>
              {button('reload', 'Reload', Zap, item)}
              {button('restart', 'Restart', RotateCw, item)}
              {button('stop', 'Stop', Square, item, 'destructive')}
            </>
          ) : (
            button('start', 'Start', Play, item)
          )}
          <IconButton
            icon={ScrollText}
            label="Logs of"
            target={item.name}
            data-tip="Logs"
            onClick={() => setLogs(item)}
          />
        </div>
      ),
    },
  ]

  return (
    <>
      {list.error && (
        <p className="notice danger" role="alert">
          {list.error.message} Press Refresh to try again.
        </p>
      )}
      {!list.data && (
        <>
          <h2>PM2</h2>
          <Loading label="Loading processes…" />
        </>
      )}
      {list.data && (
        <Table
          title="PM2"
          columns={columns}
          rows={list.data.processes}
          rowKey={(item) => String(item.id)}
          searchLabel="Search processes"
          emptyMessage="PM2 has no processes."
        >
          <Button
            variant="secondary"
            compact
            data-tip="Restore these processes after the server restarts"
            disabled={busy}
            onClick={() => ask('save')}
          >
            <Save size={14} aria-hidden /> Save list
          </Button>
          <IconButton icon={RefreshCw} label="Refresh" onClick={list.reload} />
        </Table>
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
