import { useState } from 'react'
import { Download, Pencil, Plus, Server } from 'lucide-react'
import { call } from '../../app/api.js'
import { useNavigation } from '../../app/navigation.jsx'
import { useServers } from '../../app/servers.jsx'
import { Button, Dialog, useToast } from '../../ui/index.js'
import { groupServers } from './groups.js'
import { importSummary } from './importSummary.js'
import { ServerEditor } from './ServerEditor.jsx'
import './servers.css'

/** The sidebar's server list, with search, groups, editing and import. */
export function ServerList({ selectedId, onSelect }) {
  const { servers, loading, error, reload } = useServers()
  const { goHome } = useNavigation()
  const toast = useToast()
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState(null) // null, or { server: Server | null }
  const [summary, setSummary] = useState(null)
  const [importing, setImporting] = useState(false)

  const selected = servers.find((server) => server.id === selectedId) ?? null
  const groups = [...new Set(servers.map((server) => server.group).filter(Boolean))]
  const visible = groupServers(servers, query)

  async function importConfig() {
    setImporting(true)
    try {
      const result = await call('servers:import-ssh-config')
      await reload()
      setSummary(importSummary(result))
    } catch (failure) {
      toast.error(failure.message)
    } finally {
      setImporting(false)
    }
  }

  return (
    <>
      {/* The dialogs stay outside this div, so that its styles do not reach them. */}
      <div className="server-list">
        <div className="server-list-header">
          <h2>Servers</h2>
          <Button
            variant="quiet"
            compact
            aria-label="Add server"
            data-tip="Add server"
            onClick={() => setEditing({ server: null })}
          >
            <Plus size={15} aria-hidden />
          </Button>
          <Button
            variant="quiet"
            compact
            aria-label="Import from SSH config"
            data-tip="Import from ~/.ssh/config"
            disabled={importing}
            onClick={importConfig}
          >
            <Download size={15} aria-hidden />
          </Button>
          <Button
            variant="quiet"
            compact
            aria-label="Edit server"
            data-tip="Edit the open server"
            disabled={!selected}
            onClick={() => setEditing({ server: selected })}
          >
            <Pencil size={15} aria-hidden />
          </Button>
        </div>
        {servers.length > 0 && (
          <input
            type="search"
            className="control server-search"
            dir="auto"
            placeholder="Search servers"
            aria-label="Search servers"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        )}
        {error && <p className="danger">{error.message}</p>}
        {!loading && !error && servers.length === 0 && <p className="muted">None saved.</p>}
        {servers.length > 0 && visible.length === 0 && <p className="muted">No matches.</p>}
        <nav aria-label="Servers">
          {visible.map((group) => (
            <div key={group.name}>
              {group.name && (
                <h3 className="server-group" dir="auto">
                  {group.name}
                </h3>
              )}
              {group.servers.map((server) => (
                <button
                  key={server.id}
                  type="button"
                  className="sidebar-item"
                  data-tip={`${server.username}@${server.host}:${server.port}`}
                  aria-current={server.id === selectedId ? 'page' : undefined}
                  onClick={() => onSelect(server.id)}
                >
                  <Server size={16} aria-hidden /> <span dir="auto">{server.name}</span>
                </button>
              ))}
            </div>
          ))}
        </nav>
      </div>

      {editing && (
        <ServerEditor
          server={editing.server}
          groups={groups}
          onClose={() => setEditing(null)}
          onSaved={async (saved) => {
            await reload()
            setEditing(null)
            if (!editing.server) onSelect(saved.id)
          }}
          onDeleted={async () => {
            goHome()
            await reload()
            setEditing(null)
          }}
        />
      )}
      <Dialog
        open={summary !== null}
        title="Import from SSH config"
        onClose={() => setSummary(null)}
        actions={<Button onClick={() => setSummary(null)}>Close</Button>}
      >
        {summary?.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </Dialog>
    </>
  )
}
