import { useCallback, useEffect, useState } from 'react'
import { Globe, Pencil, Plus, Power, PowerOff, RefreshCw } from 'lucide-react'
import { call } from '../../app/api.js'
import { keepAnswer, lastAnswer } from '../../app/cache.js'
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
import { SiteEditor } from './SiteEditor.jsx'
import '../docker/docker.css'
import './nginx.css'

/** `params.site` opens the editor for a new site, filled in from a project. */
function NginxScreen({ server, params, active }) {
  const { statusOf } = useConnection()
  const connected = statusOf(server.id).state === 'connected'
  const toast = useToast()
  const [sites, setSites] = useState(() => lastAnswer(server.id, 'nginx:list'))
  const [error, setError] = useState(null)
  const [editing, setEditing] = useState(() => (params?.site ? { ...params.site, isNew: true } : null))
  const [pending, setPending] = useState(null)
  const [busy, setBusy] = useState(false)

  const reload = useCallback(async () => {
    try {
      const next = await call('nginx:list', { serverId: server.id })
      keepAnswer(server.id, 'nginx:list', next)
      setSites(next)
      setError(null)
    } catch (failure) {
      setError(failure)
    }
  }, [server.id])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (connected && active && !editing) reload()
  }, [connected, active, editing, reload])

  async function toggle(site) {
    setPending(null)
    setBusy(true)
    try {
      await call(site.enabled ? 'nginx:disable' : 'nginx:enable', { serverId: server.id, name: site.name })
      toast.success(`${site.name}: ${site.enabled ? 'disabled' : 'enabled'}.`)
    } catch (failure) {
      if (failure.code !== 'CANCELLED') toast.error(failure.message)
    }
    await reload()
    setBusy(false)
  }

  if (!connected) {
    return <Offline server={server} icon={Globe} title="Nginx" message="Connect to the server to see its sites." />
  }
  if (editing) return <SiteEditor server={server} site={editing} onClose={() => setEditing(null)} />
  if (error?.code === 'TOOL_MISSING') {
    return (
      <EmptyState icon={Globe} title="Nginx" message={error.message}>
        <Button variant="secondary" onClick={reload}>
          Check again
        </Button>
      </EmptyState>
    )
  }
  if (error && !sites) return <ErrorState message={error.message} onRetry={reload} />

  const columns = [
    { key: 'name', header: 'Site', render: (site) => <span className="title">{site.name}</span> },
    {
      key: 'enabled',
      header: 'State',
      searchText: (site) => (site.enabled ? 'enabled' : 'disabled'),
      render: (site) => (
        <StatusBadge tone={site.enabled ? 'success' : 'neutral'}>{site.enabled ? 'enabled' : 'disabled'}</StatusBadge>
      ),
    },
    {
      key: 'actions',
      header: '',
      end: true,
      searchText: () => '',
      render: (site) =>
        site.editable && (
          <div className="actions">
            <IconButton icon={Pencil} label="Edit" target={site.name} onClick={() => setEditing({ name: site.name })} />
            <IconButton
              icon={site.enabled ? PowerOff : Power}
              label={site.enabled ? 'Disable' : 'Enable'}
              target={site.name}
              variant={site.enabled ? 'destructive' : 'quiet'}
              disabled={busy}
              onClick={() => (site.enabled ? setPending(site) : toggle(site))}
            />
          </div>
        ),
    },
  ]

  return (
    <>
      {error && (
        <p className="notice danger" role="alert">
          {error.message}
        </p>
      )}
      {!sites && (
        <>
          <h2>Nginx</h2>
          <Loading label="Loading sites…" />
        </>
      )}
      {sites && (
        <Table
          title="Nginx"
          columns={columns}
          rows={sites}
          rowKey={(site) => site.name}
          searchLabel="Search sites"
          emptyMessage="There are no sites in sites-available."
        >
          <Button compact onClick={() => setEditing({ isNew: true })}>
            <Plus size={14} aria-hidden /> New proxy site
          </Button>
          <IconButton icon={RefreshCw} label="Refresh" onClick={reload} />
        </Table>
      )}
      <ConfirmDialog
        open={pending !== null}
        title="Disable this site?"
        message="Nginx stops serving it. The file is kept."
        confirmLabel="Disable"
        serverName={server.name}
        target={pending?.name}
        onConfirm={() => toggle(pending)}
        onCancel={() => setPending(null)}
      />
    </>
  )
}

export default { id: 'nginx', label: 'Nginx', icon: Globe, Component: NginxScreen }
