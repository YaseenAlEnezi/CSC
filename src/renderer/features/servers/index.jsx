import { Server } from 'lucide-react'
import { useServers } from '../../app/servers.jsx'

/** The sidebar's server list. T2 adds search, groups and editing. */
export function ServerList({ selectedId, onSelect }) {
  const { servers, loading, error } = useServers()
  return (
    <nav className="server-list" aria-label="Servers">
      <h2>Servers</h2>
      {error && <p className="danger">{error.message}</p>}
      {!loading && !error && servers.length === 0 && <p className="muted">None saved.</p>}
      {servers.map((server) => (
        <button
          key={server.id}
          type="button"
          className="sidebar-item"
          aria-current={server.id === selectedId ? 'page' : undefined}
          onClick={() => onSelect(server.id)}
        >
          <Server size={16} aria-hidden /> <span dir="auto">{server.name}</span>
        </button>
      ))}
    </nav>
  )
}
