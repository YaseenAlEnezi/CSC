import { useCallback, useEffect, useRef, useState } from 'react'
import { Cog, Play, Power, PowerOff, RefreshCw, RotateCw, ScrollText, Square } from 'lucide-react'
import { call } from '../../app/api.js'
import { keepAnswer, lastAnswer } from '../../app/cache.js'
import { useConnection } from '../../app/connection.jsx'
import { useNavigation } from '../../app/navigation.jsx'
import {
  ConfirmDialog,
  EmptyState,
  ErrorState,
  IconButton,
  Loading,
  Segmented,
  StatusBadge,
  Table,
  useToast,
} from '../../ui/index.js'
import { Offline } from '../connection/index.jsx'
import { FILTERS, actionsFor, capital, confirmation } from './rules.js'

const ICONS = { start: Play, stop: Square, restart: RotateCw, enable: Power, disable: PowerOff }
const TIPS = { enable: 'Start at boot', disable: 'Do not start at boot' }
const TONES = { active: 'success', failed: 'danger', activating: 'info', deactivating: 'info' }

function ServicesScreen({ server }) {
  const { statusOf } = useConnection()
  const connected = statusOf(server.id).state === 'connected'

  if (!connected) {
    return (
      <Offline server={server} icon={Cog} title="Services" message="Connect to the server to see its services." />
    )
  }
  return <ServiceList server={server} />
}

function ServiceList({ server }) {
  const { openServer } = useNavigation()
  const toast = useToast()
  const [data, setData] = useState(() => lastAnswer(server.id, 'services:list'))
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
      keepAnswer(server.id, 'services:list', next)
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
  if (!data) return <Loading label="Loading services…" />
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
          <span className="title">{row.name.replace(/\.service$/, '')}</span>
          <span className="sub" dir="auto">
            {row.description}
          </span>
        </>
      ),
    },
    {
      key: 'active',
      header: 'State',
      searchText: (row) => `${row.active} ${row.sub}`,
      render: (row) => (
        <StatusBadge tone={TONES[row.active]}>
          {row.active === 'active' ? row.sub : row.active}
        </StatusBadge>
      ),
    },
    { key: 'boot', header: 'At boot', render: (row) => <span className="muted">{row.boot ?? '—'}</span> },
    {
      key: 'actions',
      header: '',
      end: true,
      searchText: () => '',
      render: (row) => (
        <div className="actions">
          {actionsFor(row).map((action) => (
            <IconButton
              key={action}
              icon={ICONS[action]}
              label={TIPS[action] ?? capital(action)}
              target={row.name}
              variant={action === 'stop' || action === 'disable' ? 'destructive' : 'quiet'}
              disabled={busy !== null}
              onClick={() => act(action, row.name)}
            />
          ))}
          <IconButton
            icon={ScrollText}
            label="Logs"
            target={row.name}
            onClick={() => openServer(server.id, 'logs', { unit: row.name })}
          />
        </div>
      ),
    },
  ]

  const match = FILTERS.find((item) => item.id === filter).match

  return (
    <>
      {error && (
        <p className="notice danger" role="alert" dir="auto">
          {error}
        </p>
      )}
      <Table
        title="Services"
        columns={columns}
        rows={data.services.filter(match)}
        rowKey={(row) => row.name}
        note={busy && `Working on ${busy}…`}
        searchLabel="Search services"
        emptyMessage={filter === 'all' ? 'No services.' : `No ${filter} services.`}
      >
        <Segmented
          label="Show"
          value={filter}
          onChange={setFilter}
          options={FILTERS.map((item) => ({
            value: item.id,
            label: item.label,
            count: data.services.filter(item.match).length,
          }))}
        />
        <IconButton icon={RefreshCw} label="Refresh" onClick={load} />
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
