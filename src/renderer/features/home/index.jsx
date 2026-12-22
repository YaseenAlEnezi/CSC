import { Server } from 'lucide-react'
import { useConnection } from '../../app/connection.jsx'
import { useNavigation } from '../../app/navigation.jsx'
import { useServers } from '../../app/servers.jsx'
import { Button, EmptyState, ErrorState, StatusBadge, useToast } from '../../ui/index.js'
import { Warnings } from '../overview/index.jsx'
import { Meter } from '../overview/Meter.jsx'
import { usePoll } from '../overview/usePoll.js'
import './home.css'

export default function Home() {
  const { servers, loading, error, reload } = useServers()

  if (loading) return <p className="screen muted">Loading…</p>
  if (error) return <ErrorState message={error.message} onRetry={reload} />
  if (servers.length === 0) {
    return (
      <EmptyState
        icon={Server}
        title="No servers yet"
        message="Saved servers will appear here, all in one place."
      />
    )
  }
  return (
    <section className="screen">
      <h1>Servers</h1>
      <ul className="cards home-cards">
        {servers.map((server) => (
          <ServerCard key={server.id} server={server} />
        ))}
      </ul>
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

  async function start() {
    try {
      await connect(server.id)
    } catch (failure) {
      if (failure.code !== 'CANCELLED') toast.error(failure.message)
    }
  }

  return (
    <li className="card" aria-label={server.name}>
      <div className="home-title">
        <strong dir="auto">{server.name}</strong>
        <StatusBadge tone={TONES[state]}>{state}</StatusBadge>
      </div>
      <span className="muted" dir="auto">
        {server.host}
      </span>
      {state === 'error' && problem && (
        <p className="muted danger" dir="auto">
          {problem.message}
        </p>
      )}
      {connected && !data && !error && <p className="muted">Reading…</p>}
      {connected && error && <p className="muted danger">{error.message}</p>}
      {connected && data && <Usage data={data} />}
      <div className="row home-actions">
        {(state === 'disconnected' || state === 'error') && (
          <Button compact onClick={start}>
            Connect
          </Button>
        )}
        <Button compact variant="secondary" onClick={() => openServer(server.id)}>
          Open
        </Button>
      </div>
    </li>
  )
}

function Usage({ data }) {
  // The fullest disk is the one that matters at a glance.
  const disk = [...data.disks].sort((a, b) => b.percent - a.percent)[0]
  return (
    <>
      <dl className="home-usage">
        <dt>CPU</dt>
        <dd>
          <Meter label="CPU used" value={data.cpu.percent} />
        </dd>
        <dt>Memory</dt>
        <dd>
          <Meter label="Memory used" value={data.memory.percent} />
        </dd>
        {disk && (
          <>
            <dt dir="auto">Disk {disk.mount}</dt>
            <dd>
              <Meter label="Disk used" value={disk.percent} />
            </dd>
          </>
        )}
      </dl>
      <Warnings data={data} />
    </>
  )
}
