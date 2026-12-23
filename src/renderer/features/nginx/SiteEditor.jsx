import { useEffect, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { call } from '../../app/api.js'
import { Button, ConfirmDialog, ErrorState, IconButton, Input, Segmented, useToast } from '../../ui/index.js'

/**
 * Edits one site, or makes a new site when `site.isNew` is set.
 * Saving tests the configuration on the server and undoes the change if it fails.
 */
export function SiteEditor({ server, site, onClose }) {
  const toast = useToast()
  const [name, setName] = useState(site.name ?? '')
  const [domain, setDomain] = useState(site.domain ?? '')
  const [port, setPort] = useState(site.port ? String(site.port) : '')
  const [kind, setKind] = useState(site.folder ? 'static' : 'proxy')
  const [folder, setFolder] = useState(site.folder ?? '')
  const [spa, setSpa] = useState(Boolean(site.spa))
  const [warning, setWarning] = useState(null)
  const [content, setContent] = useState(null)
  const [hash, setHash] = useState(null)
  const [enable, setEnable] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [error, setError] = useState(null)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (site.isNew) return
    call('nginx:read', { serverId: server.id, name: site.name }).then(
      (file) => {
        setContent(file.content)
        setHash(file.hash)
      },
      (failure) => setLoadError(failure.message),
    )
  }, [server.id, site])

  async function generate(event) {
    event.preventDefault()
    try {
      const made = await call('nginx:template', { serverId: server.id, kind, domain, port: Number(port), folder, spa })
      setContent(made.content)
      setWarning(made.warning)
      setError(null)
    } catch (failure) {
      setError(failure.message)
    }
  }

  // The other kind has another configuration, so the one shown would mislead.
  function choose(next) {
    if (next === kind) return
    setKind(next)
    setContent(null)
    setWarning(null)
    setError(null)
  }

  async function save() {
    setConfirm(false)
    setBusy(true)
    setError(null)
    try {
      const saved = await call('nginx:write', { serverId: server.id, name, content, hash, enable: site.isNew && enable })
      toast.success(`${name}: saved.`)
      if (site.isNew) return onClose()
      setHash(saved.hash)
    } catch (failure) {
      if (failure.code !== 'CANCELLED') setError(failure.message)
    }
    setBusy(false)
  }

  return (
    <div className="log-panel">
      <div className="view-head">
        <IconButton icon={ArrowLeft} label="Back" onClick={onClose} />
        <h2 dir="auto">{site.isNew ? 'New site' : site.name}</h2>
        <span className="spring" />
        {content !== null && site.isNew && (
          <label className="switch-label">
            <input className="switch" type="checkbox" checked={enable} onChange={(event) => setEnable(event.target.checked)} />
            Enable it
          </label>
        )}
        {content !== null && (
          <Button compact disabled={busy || !name} onClick={() => setConfirm(true)}>
            {busy ? 'Testing…' : 'Save and test'}
          </Button>
        )}
      </div>
      {loadError && <ErrorState message={loadError} />}
      {site.isNew && (
        <>
          <div>
            <Segmented
              label="Kind of site"
              value={kind}
              onChange={choose}
              options={[
                { value: 'proxy', label: 'Running app (port)' },
                { value: 'static', label: 'Static files (folder)' },
              ]}
            />
          </div>
          <form className="site-fields" onSubmit={generate}>
            <Input label="Site name" value={name} onChange={(event) => setName(event.target.value)} />
            <Input label="Domain" value={domain} onChange={(event) => setDomain(event.target.value)} />
            {kind === 'proxy' ? (
              <Input label="App port" inputMode="numeric" value={port} onChange={(event) => setPort(event.target.value)} />
            ) : (
              <Input
                label="Folder on the server"
                placeholder="/var/www/site"
                value={folder}
                onChange={(event) => setFolder(event.target.value)}
              />
            )}
            <Button type="submit" variant="secondary">
              {content === null ? 'Create configuration' : 'Create again'}
            </Button>
          </form>
          {kind === 'static' && (
            <label className="switch-label site-option">
              <input className="switch" type="checkbox" checked={spa} onChange={(event) => setSpa(event.target.checked)} />
              Single-page app (React, Vue): every path opens index.html
            </label>
          )}
          {warning && content !== null && (
            <p className="notice warning" role="status">
              {warning}
            </p>
          )}
        </>
      )}
      {content !== null && (
        <textarea
          className="code-editor site-text"
          aria-label="Site configuration"
          dir="ltr"
          spellCheck={false}
          value={content}
          onChange={(event) => setContent(event.target.value)}
        />
      )}
      {error && (
        <pre className="notice danger site-error" role="alert">
          {error}
        </pre>
      )}
      <ConfirmDialog
        open={confirm}
        title="Save this site?"
        message="Nginx tests the configuration first. If the test fails, the file stays as it was."
        confirmLabel="Save"
        variant="primary"
        serverName={server.name}
        target={name}
        onConfirm={save}
        onCancel={() => setConfirm(false)}
      />
    </div>
  )
}
