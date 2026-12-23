import { useState } from 'react'
import { Download, Plus } from 'lucide-react'
import { call } from '../../app/api.js'
import { useConnection } from '../../app/connection.jsx'
import { useNavigation } from '../../app/navigation.jsx'
import { useServers } from '../../app/servers.jsx'
import { Button, Dialog, IconButton, SearchInput, useToast } from '../../ui/index.js'
import { groupServers } from './groups.js'
import { importSummary } from './importSummary.js'
import { ServerEditor } from './ServerEditor.jsx'
import { TermiusImport } from './TermiusImport.jsx'
import './servers.css'

/**
 * The sidebar's server list, with search, groups and import. `editing` is the server
 * dialog that is open, `{ server }`, or null.
 */
export function ServerList({ selectedId, onSelect, editing, onEdit }) {
  const { servers, loading, error, reload } = useServers()
  const { goHome } = useNavigation()
  const { statusOf } = useConnection()
  const toast = useToast()
  const [query, setQuery] = useState('')
  const [summary, setSummary] = useState(null)
  const [importing, setImporting] = useState(false)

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
          <IconButton
            icon={Download}
            label="Import from ~/.ssh/config"
            disabled={importing}
            onClick={importConfig}
          />
          <TermiusImport onImported={reload} />
          <IconButton icon={Plus} label="Add server" onClick={() => onEdit({ server: null })} />
        </div>
        {servers.length > 0 && (
          <SearchInput label="Search servers" value={query} onChange={setQuery} />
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
                  <i className="dot" data-state={statusOf(server.id).state} aria-hidden />
                  <span dir="auto">{server.name}</span>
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
          onClose={() => onEdit(null)}
          onSaved={async (saved) => {
            await reload()
            onEdit(null)
            if (!editing.server) onSelect(saved.id)
          }}
          onDeleted={async () => {
            goHome()
            await reload()
            onEdit(null)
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
