import { useId, useState } from 'react'
import { validateServer } from '../../../shared/servers.js'
import { call } from '../../app/api.js'
import { Button, ConfirmDialog, Dialog, Input, Select } from '../../ui/index.js'
import { HostKeySettings } from '../connection/index.jsx'

const AUTH_OPTIONS = [
  { value: 'auto', label: 'Automatic (SSH agent, default keys, then ask)' },
  { value: 'key', label: 'Key file' },
  { value: 'password', label: 'Password (asked when connecting)' },
]

const EMPTY = { name: '', host: '', port: '22', username: '', auth: 'auto', keyPath: '', group: '' }

/** Adds a server (`server` is null) or edits one. Mount it only while it is open. */
export function ServerEditor({ server, groups, onClose, onSaved, onDeleted }) {
  const [form, setForm] = useState(() => ({ ...EMPTY, ...server, port: String(server?.port ?? 22) }))
  const [submitted, setSubmitted] = useState(false)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const formId = useId()
  const groupsId = useId()

  // Errors appear after the first attempt to save, then follow what is typed.
  const errors = submitted ? validateServer(form).errors : {}
  const bind = (field) => ({
    value: form[field] ?? '',
    error: errors[field],
    onChange: (event) => setForm((previous) => ({ ...previous, [field]: event.target.value })),
  })

  async function run(task) {
    setBusy(true)
    setError(null)
    try {
      await task()
    } catch (failure) {
      setError(failure.message)
    } finally {
      setBusy(false)
    }
  }

  function submit(event) {
    event.preventDefault()
    setSubmitted(true)
    const { value, errors: found } = validateServer(form)
    if (Object.keys(found).length > 0) return
    run(async () => onSaved(await call('servers:save', { server: { ...value, id: server?.id } })))
  }

  const chooseKey = () =>
    run(async () => {
      const path = await call('servers:choose-key-file')
      if (path) setForm((previous) => ({ ...previous, keyPath: path }))
    })

  const remove = () => {
    setConfirming(false)
    run(async () => {
      await call('servers:delete', { serverId: server.id })
      await onDeleted()
    })
  }

  return (
    <>
      <Dialog
        open
        title={server ? 'Edit server' : 'Add server'}
        onClose={onClose}
        actions={
          <>
            {server && (
              <Button
                variant="destructive"
                className="server-delete"
                disabled={busy}
                onClick={() => setConfirming(true)}
              >
                Delete
              </Button>
            )}
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" form={formId} disabled={busy}>
              Save
            </Button>
          </>
        }
      >
        <form id={formId} onSubmit={submit} noValidate>
          <Input label="Name" autoFocus {...bind('name')} />
          <div className="server-address">
            <Input label="Host or IP address" {...bind('host')} />
            <Input label="Port" inputMode="numeric" {...bind('port')} />
          </div>
          <Input label="Username" {...bind('username')} />
          <Select label="Sign in" options={AUTH_OPTIONS} {...bind('auth')} />
          {form.auth !== 'password' && (
            <div className="server-key">
              <Input
                label={form.auth === 'key' ? 'Key file' : 'Key file (optional)'}
                {...bind('keyPath')}
              />
              <Button variant="secondary" disabled={busy} onClick={chooseKey}>
                Browse
              </Button>
            </div>
          )}
          <Input label="Group (optional)" list={groupsId} {...bind('group')} />
          <datalist id={groupsId}>
            {groups.map((group) => (
              <option key={group} value={group} />
            ))}
          </datalist>
          {server && (
            <p className="muted">
              Changing the host, port, username or key file forgets the saved password.
            </p>
          )}
          {error && (
            <p className="danger" role="alert">
              {error}
            </p>
          )}
        </form>
        {server && (
          <section className="server-host-key">
            <h3>Host key</h3>
            <HostKeySettings server={server} />
          </section>
        )}
      </Dialog>
      {server && (
        <ConfirmDialog
          open={confirming}
          title="Delete server?"
          serverName={server.name}
          target={`${server.username}@${server.host}:${server.port}`}
          message="Removes it from CSC, with its saved password. Nothing changes on the server."
          confirmLabel="Delete server"
          onConfirm={remove}
          onCancel={() => setConfirming(false)}
        />
      )}
    </>
  )
}
