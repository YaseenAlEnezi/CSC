import { ArrowRight, Plug, Plus, Server } from 'lucide-react'
import { useConnection } from '../../app/connection.jsx'
import { useNavigation } from '../../app/navigation.jsx'
import { useServers } from '../../app/servers.jsx'
import { Button, EmptyState, ErrorState, Loading, Mark, StatusBadge, useToast } from '../../ui/index.js'
import { Warnings } from '../overview/index.jsx'
import { Ring } from '../overview/Meter.jsx'
import { usePoll } from '../overview/usePoll.js'
import { Flow, useCables } from './cables.jsx'
import './home.css'

/** Every server, plugged into this computer. A connected one has a live cable. */
export default function Home({ onAdd }) {
  const { servers, loading, error, reload } = useServers()

  if (loading) {
    return (
      <section className="screen">
        <Loading label="Loading…" />
      </section>
    )
  }
  if (error) return <ErrorState message={error.message} onRetry={reload} />
  if (servers.length === 0) {
    return (
      <EmptyState
        icon={Server}
        title="No servers yet"
        message="Add your first server and it will be plugged in here, ready to open."
      >
        <Button onClick={onAdd}>
          <Plus size={15} aria-hidden /> Add server
        </Button>
      </EmptyState>
    )
  }
  return <Servers servers={servers} onAdd={onAdd} />
}

function Servers({ servers, onAdd }) {
  const { statusOf } = useConnection()
  const { mapRef, hubRef, cables } = useCables(servers.map((server) => server.id).join())
  const live = servers.filter((server) => statusOf(server.id).state === 'connected').length
  // Live cables are drawn last, over the others.
  const drawn = cables
    .map((cable) => ({ ...cable, state: statusOf(cable.id).state }))
    .sort((a, b) => (a.state === 'connected') - (b.state === 'connected'))

  return (
    <section className="screen home">
      <header className="home-head">
        <div>
          <h1>Servers</h1>
          <p className="muted">
            {live} of {servers.length} connected
          </p>
        </div>
        <Button variant="secondary" compact onClick={onAdd}>
          <Plus size={14} aria-hidden /> Add server
        </Button>
      </header>
      <div className="home-map" ref={mapRef}>
        <svg className="cables" aria-hidden>
          {drawn.map((cable) => (
            <g key={cable.id} data-state={cable.state}>
              <path d={cable.path} />
            </g>
          ))}
        </svg>
        {drawn.map((cable) => cable.state === 'connected' && <Flow key={cable.id} path={cable.path} />)}
        <div className="hub" ref={hubRef} data-live={live > 0 || undefined}>
          <Mark size={46} />
        </div>
        <ul className="home-cards">
          {servers.map((server) => (
            <ServerCard key={server.id} server={server} />
          ))}
        </ul>
      </div>
    </section>
  )
}

const TONES = { connected: 'success', connecting: 'info', error: 'danger', disconnected: 'neutral' }

function ServerCard({ server }) {
  const { openServer } = useNavigation()
  const { statusOf, connect } = useConnection()
  const toast = useToast()
  const { state, error: problem } = statusOf(server.id)
  const connected = state === 'connected'
  const { data, error } = usePoll('home:read', server.id, connected)
  const failed = (state === 'error' && problem) || (connected && error)

  async function start() {
    try {
      await connect(server.id)
    } catch (failure) {
      if (failure.code !== 'CANCELLED') toast.error(failure.message)
    }
  }

  return (
    <li className="server-card" aria-label={server.name} data-server={server.id} data-state={state}>
      <div className="server-card-title">
        <strong dir="auto">{server.name}</strong>
        <StatusBadge tone={TONES[state]}>{state}</StatusBadge>
      </div>
      <span className="muted mono">{server.host}</span>
      <Usage data={connected ? data : null} />
      {connected && data && <Warnings data={data} />}
      {failed && (
        <p className="danger" dir="auto">
          {failed.message}
        </p>
      )}
      <div className="server-card-actions">
        {(state === 'disconnected' || state === 'error') && (
          <Button compact variant="soft" onClick={start}>
            <Plug size={14} aria-hidden /> Connect
          </Button>
        )}
        <Button compact variant="secondary" onClick={() => openServer(server.id)}>
          Open <ArrowRight size={14} aria-hidden />
        </Button>
      </div>
    </li>
  )
}

function Usage({ data }) {
  // The fullest disk is the one that matters at a glance.
  const disk = data && [...data.disks].sort((a, b) => b.percent - a.percent)[0]
  return (
    <div className="server-card-usage">
      <Ring name="CPU" value={data?.cpu.percent ?? undefined} />
      <Ring name="Memory" value={data?.memory.percent} />
      <Ring name="Disk" value={disk?.percent} />
    </div>
  )
}
