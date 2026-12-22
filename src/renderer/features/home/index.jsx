import { Server } from 'lucide-react'
import { useNavigation } from '../../app/navigation.jsx'
import { useServers } from '../../app/servers.jsx'
import { Button, EmptyState, ErrorState } from '../../ui/index.js'

export default function Home() {
  const { servers, loading, error, reload } = useServers()
  const { openServer } = useNavigation()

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
      <ul className="cards">
        {servers.map((server) => (
          <li key={server.id} className="card">
            <strong dir="auto">{server.name}</strong>
            <span className="muted">{server.host}</span>
            <Button variant="secondary" onClick={() => openServer(server.id)}>
              Open
            </Button>
          </li>
        ))}
      </ul>
    </section>
  )
}
