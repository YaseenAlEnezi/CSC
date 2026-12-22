import { useCallback, useEffect, useRef, useState } from 'react'
import { Cog } from 'lucide-react'
import { call } from '../../app/api.js'
import { useConnection } from '../../app/connection.jsx'
import { useNavigation } from '../../app/navigation.jsx'
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  StatusBadge,
  Table,
  useToast,
} from '../../ui/index.js'
import { FILTERS, actionsFor, capital, confirmation } from './rules.js'
import './services.css'

const TONES = { active: 'success', failed: 'danger', activating: 'info', deactivating: 'info' }

function ServicesScreen({ server }) {
  const { statusOf } = useConnection()
  const connected = statusOf(server.id).state === 'connected'

  if (!connected) {
    return (
      <EmptyState icon={Cog} title="Services" message="Connect to the server to see its services." />
    )
  }
  return <ServiceList server={server} />
}

function ServiceList({ server }) {
  const { openServer } = useNavigation()
  const toast = useToast()
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [filter, setFilter] = useState('all')
  const [busy, setBusy] = useState(null)
  const [asking, setAsking] = useState(null)
  const request = useRef(0)

  // Only the newest answer counts.
  const load = useCallback(async () => {
    const mine = ++request.current
    try {
      const next = await call('services:list', { serverId: server.id })
      if (mine !== request.current) return
      setData(next)
      setError(null)
    } catch (problem) {
      if (mine === request.current) setError(problem.message)
    }
  }, [server.id])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
  }, [load])

  async function run(action, name) {
    setAsking(null)
    setBusy(name)
    try {
      await call('services:action', { serverId: server.id, action, name })
      toast.success(`${capital(action)}: ${name} done.`)
    } catch (problem) {
      if (problem.code !== 'CANCELLED') toast.error(problem.message)
    }
    // A failed action can change the state too.
    await load()
    setBusy(null)
  }

  const act = (action, name) => {
    const question = confirmation(action, name)
    if (question) setAsking({ action, name, ...question })
    else run(action, name)
  }

  if (error && !data) return <ErrorState message={error} onRetry={load} />
  if (!data) return <p className="muted">Loading services…</p>
  if (!data.available) {
    return (
      <EmptyState
        icon={Cog}
        title="Services"
        message="This server does not run systemd, so there are no services to manage here."
      />
    )
  }

  const columns = [
    {
      key: 'name',
      header: 'Service',
      searchText: (row) => `${row.name} ${row.description}`,
      render: (row) => (
        <>
          <div className="services-name">{row.name}</div>
          <div className="muted" dir="auto">
            {row.description}
          </div>
        </>
      ),
    },
    {
      key: 'active',
      header: 'State',
      searchText: (row) => `${row.active} ${row.sub}`,
      render: (row) => (
        <StatusBadge tone={TONES[row.active]}>
          {row.active} ({row.sub})
        </StatusBadge>
      ),
    },
    { key: 'boot', header: 'At boot', render: (row) => row.boot ?? '—' },
    {
      key: 'actions',
      header: 'Actions',
      searchText: () => '',
      render: (row) => (
        <div className="services-actions">
          {actionsFor(row).map((action) => (
            <Button
              key={action}
              compact
              variant={action === 'stop' || action === 'disable' ? 'destructive' : 'secondary'}
              disabled={busy !== null}
              onClick={() => act(action, row.name)}
            >
              {capital(action)}
            </Button>
          ))}
          <Button
            compact
            variant="quiet"
            onClick={() => openServer(server.id, 'logs', { unit: row.name })}
          >
            Logs
          </Button>
        </div>
      ),
    },
  ]

  const match = FILTERS.find((item) => item.id === filter).match

  return (
    <>
      {error && (
        <p className="danger" role="alert" dir="auto">
          {error}
        </p>
      )}
      <Table
        columns={columns}
        rows={data.services.filter(match)}
        rowKey={(row) => row.name}
        searchLabel="Search services"
        emptyMessage={filter === 'all' ? 'No services.' : `No ${filter} services.`}
      >
        {FILTERS.map((item) => (
          <Button
            key={item.id}
            compact
            variant={filter === item.id ? 'primary' : 'secondary'}
            aria-pressed={filter === item.id}
            onClick={() => setFilter(item.id)}
          >
            {item.label} ({data.services.filter(item.match).length})
          </Button>
        ))}
        <Button compact variant="secondary" onClick={load}>
          Refresh
        </Button>
        {busy && <span className="muted">Working on {busy}…</span>}
      </Table>
      <ConfirmDialog
        open={asking !== null}
        title={asking?.title}
        message={asking?.message}
        serverName={server.name}
        target={asking?.name}
        confirmLabel={asking ? capital(asking.action) : ''}
        onConfirm={() => run(asking.action, asking.name)}
        onCancel={() => setAsking(null)}
      />
    </>
  )
}

export default { id: 'services', label: 'Services', icon: Cog, Component: ServicesScreen }
