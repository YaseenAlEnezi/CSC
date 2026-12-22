import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowUp,
  Download,
  File,
  FilePen,
  Folder,
  FolderPlus,
  KeyRound,
  Link,
  RefreshCw,
  SquareTerminal,
  TextCursorInput,
  Trash2,
  Upload,
} from 'lucide-react'
import { call, subscribe } from '../../app/api.js'
import { useConnection } from '../../app/connection.jsx'
import { useNavigation } from '../../app/navigation.jsx'
import { Button, ConfirmDialog, EmptyState, ErrorState, Table, useToast } from '../../ui/index.js'
import { FileEditor } from './FileEditor.jsx'
import { breadcrumbs, formatSize, joinPath, parentPath } from './format.js'
import { NameDialog } from './NameDialog.jsx'
import { Transfers } from './Transfers.jsx'
import './files.css'

const ICONS = { folder: Folder, link: Link }

function useTransfers(serverId, onUploaded) {
  const [transfers, setTransfers] = useState([])
  const uploaded = useRef(onUploaded)
  useEffect(() => {
    uploaded.current = onUploaded
  }, [onUploaded])

  useEffect(
    () =>
      subscribe('files:transfer', (update) => {
        if (update.serverId !== serverId) return
        setTransfers((previous) =>
          previous.some((item) => item.id === update.id)
            ? previous.map((item) => (item.id === update.id ? update : item))
            : [...previous, update],
        )
        if (update.direction === 'upload' && update.state !== 'running') uploaded.current()
      }),
    [serverId],
  )

  const dismiss = useCallback((id) => setTransfers((list) => list.filter((item) => item.id !== id)), [])
  return [transfers, dismiss]
}

function FilesScreen({ server, params, active }) {
  const { statusOf } = useConnection()
  const { openServer } = useNavigation()
  const toast = useToast()
  const connected = statusOf(server.id).state === 'connected'

  const [folder, setFolder] = useState({ path: '', entries: [], loading: false, error: null })
  const [typed, setTyped] = useState('')
  const [hidden, setHidden] = useState(false)
  // The dialog that is open: { kind, entry?, ... }.
  const [dialog, setDialog] = useState(null)
  const [file, setFile] = useState(null)
  const latest = useRef(0)
  const current = useRef('')

  const open = useCallback(
    async (path) => {
      const turn = (latest.current += 1)
      setFolder((previous) => ({ ...previous, loading: true, error: null }))
      try {
        const data = await call('files:list', { serverId: server.id, path })
        if (turn !== latest.current) return
        current.current = data.path
        setFolder({ ...data, loading: false, error: null })
        setTyped(data.path)
      } catch (error) {
        if (turn !== latest.current) return
        setFolder((previous) => ({ ...previous, loading: false, error }))
      }
    },
    [server.id],
  )
  const reload = useCallback(() => open(current.current), [open])

  // Another screen may ask for a folder. Otherwise list again on returning to the tab.
  useEffect(() => {
    if (connected && active) open(params?.path ?? current.current)
  }, [connected, active, params, open])

  const [transfers, dismiss] = useTransfers(server.id, reload)

  /** Runs an operation and shows its error. */
  async function run(channel, payload) {
    try {
      return await call(channel, { serverId: server.id, ...payload })
    } catch (error) {
      if (error.code !== 'CANCELLED') toast.error(error.message)
      return null
    }
  }

  const pathOf = (entry) => joinPath(folder.path, entry.name)

  async function edit(entry) {
    const data = await run('files:read', { path: pathOf(entry) })
    if (data) setFile(data)
  }

  async function upload() {
    const chosen = await run('files:pick-upload', { directory: folder.path })
    if (!chosen) return
    const taken = chosen.files.filter((item) => item.exists).map((item) => item.name)
    if (taken.length > 0) setDialog({ kind: 'overwrite', token: chosen.token, names: taken })
    else await run('files:upload', { token: chosen.token })
  }

  async function remove(entry) {
    setDialog(null)
    await run('files:delete', { path: pathOf(entry) })
    reload()
  }

  /** For the name and permission dialogs, which show errors themselves. */
  const change = (channel, payload) => async (value) => {
    await call(channel, { serverId: server.id, ...payload(value) })
    reload()
  }

  const columns = [
    {
      key: 'name',
      header: 'Name',
      render: (entry) => {
        const Icon = ICONS[entry.type] ?? File
        return (
          <button
            type="button"
            className="files-name"
            onClick={() => (entry.folder ? open(pathOf(entry)) : edit(entry))}
          >
            <Icon size={15} aria-hidden className={entry.folder ? 'files-folder' : undefined} />
            {/* Left to right, so that an Arabic name keeps its extension at the end. */}
            <span dir="ltr">{entry.name}</span>
          </button>
        )
      },
    },
    { key: 'size', header: 'Size', render: (entry) => (entry.folder ? '' : formatSize(entry.size)) },
    { key: 'modified', header: 'Modified', render: (entry) => new Date(entry.modified).toLocaleString() },
    { key: 'owner', header: 'Owner', render: (entry) => `${entry.owner}:${entry.group}` },
    { key: 'mode', header: 'Mode' },
    {
      key: 'actions',
      header: 'Actions',
      searchText: () => '',
      render: (entry) => (
        <div className="files-actions">
          {!entry.folder && (
            <>
              <Action icon={FilePen} label="Edit" entry={entry} onClick={() => edit(entry)} />
              <Action
                icon={Download}
                label="Download"
                entry={entry}
                onClick={() => run('files:download', { path: pathOf(entry) })}
              />
            </>
          )}
          <Action icon={TextCursorInput} label="Rename" entry={entry} onClick={() => setDialog({ kind: 'rename', entry })} />
          {/* Changing a link's permissions would change its target. */}
          {entry.type !== 'link' && (
            <Action icon={KeyRound} label="Permissions" entry={entry} onClick={() => setDialog({ kind: 'chmod', entry })} />
          )}
          <Action icon={Trash2} label="Delete" entry={entry} onClick={() => setDialog({ kind: 'delete', entry })} />
        </div>
      ),
    },
  ]

  const editor = file && (
    <FileEditor server={server} file={file} onClose={() => setFile(null)} onSaved={reload} />
  )

  if (!connected) {
    return (
      <>
        <EmptyState icon={Folder} title="Files" message="Connect to the server to browse its files." />
        <Transfers transfers={transfers} onDismiss={dismiss} />
        {editor}
      </>
    )
  }

  const rows = hidden ? folder.entries : folder.entries.filter((entry) => !entry.name.startsWith('.'))
  const close = () => setDialog(null)

  return (
    <>
      <div className="toolbar">
        <Button
          variant="secondary"
          compact
          aria-label="Parent folder"
          disabled={!folder.path || folder.path === '/'}
          onClick={() => open(parentPath(folder.path))}
        >
          <ArrowUp size={14} aria-hidden />
        </Button>
        <form
          className="files-path-form"
          onSubmit={(event) => {
            event.preventDefault()
            open(typed)
          }}
        >
          <input
            className="control"
            dir="auto"
            aria-label="Path"
            spellCheck={false}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
          />
        </form>
        <Button variant="secondary" compact aria-label="Refresh" onClick={reload}>
          <RefreshCw size={14} aria-hidden />
        </Button>
        <Button variant="secondary" compact disabled={!folder.path} onClick={upload}>
          <Upload size={14} aria-hidden /> Upload
        </Button>
        <Button variant="secondary" compact disabled={!folder.path} onClick={() => setDialog({ kind: 'mkdir' })}>
          <FolderPlus size={14} aria-hidden /> New folder
        </Button>
        <Button
          variant="secondary"
          compact
          disabled={!folder.path}
          onClick={() => openServer(server.id, 'terminal', { cwd: folder.path })}
        >
          <SquareTerminal size={14} aria-hidden /> Terminal here
        </Button>
      </div>

      <div className="files-crumbs">
        <nav aria-label="Folders">
          {folder.path &&
            breadcrumbs(folder.path).map((crumb) => (
              <button key={crumb.path} type="button" dir="auto" onClick={() => open(crumb.path)}>
                {crumb.label}
              </button>
            ))}
        </nav>
        <label className="files-hidden">
          <input type="checkbox" checked={hidden} onChange={(event) => setHidden(event.target.checked)} />
          Show hidden files
        </label>
      </div>

      <Transfers transfers={transfers} onDismiss={dismiss} />

      {folder.error ? (
        <ErrorState
          title="Could not open the folder"
          message={folder.error.message}
          onRetry={() => open(typed)}
        />
      ) : (
        <Table
          columns={columns}
          rows={rows}
          rowKey={(entry) => entry.name}
          searchLabel="Search this folder"
          emptyMessage={folder.loading ? 'Loading…' : 'This folder is empty.'}
        />
      )}

      {dialog?.kind === 'mkdir' && (
        <NameDialog
          title="New folder"
          label="Name"
          confirmLabel="Create"
          message={folder.path}
          onSubmit={change('files:mkdir', (name) => ({ directory: folder.path, name }))}
          onClose={close}
        />
      )}
      {dialog?.kind === 'rename' && (
        <NameDialog
          title="Rename"
          label="New name"
          initial={dialog.entry.name}
          confirmLabel="Rename"
          message={pathOf(dialog.entry)}
          onSubmit={change('files:rename', (name) => ({ path: pathOf(dialog.entry), name }))}
          onClose={close}
        />
      )}
      {dialog?.kind === 'chmod' && (
        <NameDialog
          title="Permissions"
          label="Mode, such as 644 or 755"
          initial={dialog.entry.mode}
          confirmLabel="Apply"
          message={`${server.name}: ${pathOf(dialog.entry)}`}
          onSubmit={change('files:chmod', (mode) => ({ path: pathOf(dialog.entry), mode }))}
          onClose={close}
        />
      )}
      <ConfirmDialog
        open={dialog?.kind === 'delete'}
        title={dialog?.entry?.type === 'folder' ? 'Delete the folder and everything in it?' : 'Delete?'}
        serverName={server.name}
        target={dialog?.entry ? pathOf(dialog.entry) : ''}
        message="This cannot be undone."
        confirmLabel="Delete"
        onConfirm={() => remove(dialog.entry)}
        onCancel={close}
      />
      <ConfirmDialog
        open={dialog?.kind === 'overwrite'}
        title="Replace files on the server?"
        serverName={server.name}
        target={dialog?.names?.join(', ') ?? ''}
        message={`These already exist in ${folder.path}.`}
        confirmLabel="Replace"
        onConfirm={() => {
          close()
          run('files:upload', { token: dialog.token })
        }}
        onCancel={close}
      />
      {editor}
    </>
  )
}

function Action({ icon: Icon, label, entry, onClick }) {
  return (
    <Button variant="quiet" compact data-tip={label} aria-label={`${label} ${entry.name}`} onClick={onClick}>
      <Icon size={14} aria-hidden />
    </Button>
  )
}

export default { id: 'files', label: 'Files', icon: Folder, keepAlive: true, Component: FilesScreen }
