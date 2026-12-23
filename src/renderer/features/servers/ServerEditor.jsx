import { useEffect, useId, useState } from 'react'
import { Copy, Eye, EyeOff } from 'lucide-react'
import { ENDPOINT_FIELDS, validateServer } from '../../../shared/servers.js'
import { call } from '../../app/api.js'
import { Button, Combobox, ConfirmDialog, Dialog, Input, Select, useToast } from '../../ui/index.js'
import { Field } from '../../ui/Field.jsx'
import { HostKeySettings } from '../connection/index.jsx'

const AUTH_OPTIONS = [
  { value: 'auto', label: 'Automatic (SSH agent, default keys, then ask)' },
  { value: 'key', label: 'Key file' },
  { value: 'password', label: 'Password' },
]

const EMPTY = { name: '', host: '', port: '22', username: '', auth: 'auto', keyPath: '', group: '' }

/** Adds a server (`server` is null) or edits one. Mount it only while it is open. */
export function ServerEditor({ server, groups, onClose, onSaved, onDeleted }) {
  const [form, setForm] = useState(() => ({ ...EMPTY, ...server, port: String(server?.port ?? 22) }))
  const [submitted, setSubmitted] = useState(false)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [password, setPassword] = useState('')
  const [revealed, setRevealed] = useState('') // the saved one, only while it is on screen
  const [visible, setVisible] = useState(false)
  const [removePassword, setRemovePassword] = useState(false)
  const [stored, setStored] = useState({ saved: false, canPersist: true })
  const formId = useId()
  const passwordId = useId()
  const toast = useToast()

  useEffect(() => {
    let current = true
    call('servers:password-info', { serverId: server?.id }).then(
      (info) => current && setStored(info),
      (failure) => current && setError(failure.message),
    )
    return () => {
      current = false
    }
  }, [server?.id])

  // A key file sign-in never uses a password.
  const usesPassword = form.auth !== 'key'
  // A saved password belongs to one address, so a new one does not inherit it.
  const moved =
    server !== null &&
    ENDPOINT_FIELDS.some(
      (field) => String(validateServer(form).value[field] ?? '') !== String(server[field] ?? ''),
    )
  const keepable = stored.saved && !moved
  const removing = keepable && removePassword

  const savedPassword = () => call('servers:reveal-password', { serverId: server.id })

  const toggleVisible = () =>
    run(async () => {
      if (visible) setRevealed('')
      else if (!password && keepable && !removing) setRevealed((await savedPassword()) ?? '')
      setVisible(!visible)
    })

  const copyPassword = () =>
    run(async () => {
      const text = password || (await savedPassword())
      if (!text) return
      await navigator.clipboard.writeText(text)
      toast.success('Password copied.')
    })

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
    run(async () => {
      let secret
      if (removing) secret = null
      else if (usesPassword && password) secret = password
      const { passwordFailed, ...saved } = await call('servers:save', {
        server: { ...value, id: server?.id },
        password: secret,
      })
      if (passwordFailed) toast.error('The server was saved, but its password could not be.')
      await onSaved(saved)
    })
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
          <div className="form-pair">
            <Input label="Name" autoFocus {...bind('name')} />
            <Combobox label="Group (optional)" suggestions={groups} {...bind('group')} />
          </div>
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
          {usesPassword && (
            <div className="server-password">
              <Field id={passwordId} label="Password (optional)">
                <div className="server-secret">
                  <input
                    id={passwordId}
                    className="control"
                    dir="ltr"
                    spellCheck={false}
                    type={visible ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder={keepable && !removing ? '••••••••••••' : ''}
                    disabled={removing}
                    value={removing ? '' : password || (keepable ? revealed : '')}
                    onChange={(event) => {
                      setRevealed('')
                      setPassword(event.target.value)
                    }}
                  />
                  <Button
                    variant="quiet"
                    compact
                    aria-label={visible ? 'Hide password' : 'Show password'}
                    data-tip={visible ? 'Hide password' : 'Show password'}
                    disabled={removing}
                    onClick={toggleVisible}
                  >
                    {visible ? <EyeOff size={15} aria-hidden /> : <Eye size={15} aria-hidden />}
                  </Button>
                  <Button
                    variant="quiet"
                    compact
                    aria-label="Copy password"
                    data-tip="Copy password"
                    disabled={removing || (!password && !keepable)}
                    onClick={copyPassword}
                  >
                    <Copy size={15} aria-hidden />
                  </Button>
                </div>
              </Field>
              {keepable && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setPassword('')
                    setRevealed('')
                    setRemovePassword(!removing)
                  }}
                >
                  {removing ? 'Keep' : 'Remove'}
                </Button>
              )}
            </div>
          )}
          {usesPassword && (
            <p className="muted">
              {stored.canPersist
                ? 'Stored encrypted on this computer. Leave empty to be asked when connecting.'
                : 'This computer cannot store secrets safely, so it is only kept until CSC closes.'}
            </p>
          )}
          {moved && stored.saved && (
            <p className="muted">
              The host, port, username or key file changed, so the saved password will be forgotten.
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
