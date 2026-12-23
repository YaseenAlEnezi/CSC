import { useCallback, useEffect, useState } from 'react'
import { call, subscribe } from '../../app/api.js'
import { useConnection } from '../../app/connection.jsx'
import { Button, ConfirmDialog, Dialog, EmptyState, Input, StatusBadge, useToast } from '../../ui/index.js'
import './connection.css'

const TONES = { connected: 'success', connecting: 'info', error: 'danger', disconnected: 'neutral' }
const LABELS = { connected: 'Disconnect', connecting: 'Cancel', error: 'Connect', disconnected: 'Connect' }

function useToggle(server) {
  const { statusOf, connect, disconnect } = useConnection()
  const toast = useToast()
  const { state, error } = statusOf(server.id)
  const active = state === 'connected' || state === 'connecting'

  async function toggle() {
    try {
      await (active ? disconnect : connect)(server.id)
    } catch (problem) {
      if (problem.code !== 'CANCELLED') toast.error(problem.message)
    }
  }
  return { state, error, active, toggle }
}

/** What a screen shows while its server is not connected, with the way to connect. */
export function Offline({ server, icon, title, message }) {
  const { state, toggle } = useToggle(server)
  return (
    <EmptyState icon={icon} title={title} message={message}>
      {state !== 'connected' && (
        <Button onClick={toggle} disabled={state === 'connecting'}>
          {state === 'connecting' ? 'Connecting…' : `Connect to ${server.name}`}
        </Button>
      )}
    </EmptyState>
  )
}

/** Connection state and the connect button in a server's header. `children` goes between them. */
export function ConnectionControl({ server, children }) {
  const { state, error, active, toggle } = useToggle(server)

  return (
    <div className="connection">
      <div className="row">
        <StatusBadge tone={TONES[state]}>{state}</StatusBadge>
        {children}
        <Button variant={active ? 'secondary' : 'primary'} onClick={toggle}>
          {LABELS[state]}
        </Button>
      </div>
      {state === 'error' && error && (
        <p className="connection-error danger" dir="auto" role="alert">
          {error.message}
        </p>
      )}
    </div>
  )
}

/** Shows the questions that the connection needs answered, one at a time. */
export function PromptHost() {
  const [queue, setQueue] = useState([])
  const toast = useToast()

  useEffect(
    () =>
      subscribe('prompt:request', (prompt) => {
        setQueue((previous) =>
          prompt.closed ? previous.filter((item) => item.id !== prompt.id) : [...previous, prompt],
        )
      }),
    [],
  )

  const answer = useCallback(
    (payload) => {
      setQueue((previous) => previous.filter((item) => item.id !== payload.id))
      call('prompt:answer', payload).catch((error) => toast.error(error.message))
    },
    [toast],
  )

  const prompt = queue[0]
  return prompt ? <Prompt key={prompt.id} prompt={prompt} onAnswer={answer} /> : null
}

const TITLES = {
  hostkey: 'Trust this server?',
  password: 'Password',
  passphrase: 'Key passphrase',
  keyboard: 'The server asks',
  sudo: 'sudo password',
}

function fieldsOf(prompt) {
  if (prompt.kind === 'hostkey') return []
  if (prompt.kind === 'keyboard') return prompt.prompts
  const label = prompt.kind === 'passphrase' ? 'Passphrase' : 'Password'
  return [{ prompt: label, echo: false }]
}

function Prompt({ prompt, onAnswer }) {
  const fields = fieldsOf(prompt)
  const [values, setValues] = useState(() => fields.map(() => ''))
  // Saved unless the person unticks it.
  const [remember, setRemember] = useState(true)
  const cancel = () => onAnswer({ id: prompt.id, cancelled: true })
  const submit = (event) => {
    event?.preventDefault()
    onAnswer({ id: prompt.id, values, remember })
  }
  const trusting = prompt.kind === 'hostkey'

  return (
    <Dialog
      open
      title={(prompt.kind === 'keyboard' && prompt.title) || TITLES[prompt.kind]}
      onClose={cancel}
      actions={
        <>
          <Button variant="secondary" onClick={cancel} autoFocus={trusting}>
            Cancel
          </Button>
          <Button onClick={submit}>{trusting ? 'Trust and connect' : 'Continue'}</Button>
        </>
      }
    >
      <p className="prompt-target">
        <strong dir="auto">{prompt.serverName}</strong>
        <span className="muted mono">{prompt.target}</span>
      </p>
      {trusting && (
        <>
          <p>
            CSC has not connected to this server before. Check that the fingerprint matches the
            server’s own before you trust it.
          </p>
          <p className="fingerprint">
            {prompt.keyType}
            <br />
            {prompt.fingerprint}
          </p>
        </>
      )}
      {prompt.kind === 'passphrase' && <p className="fingerprint">{prompt.keyPath}</p>}
      {prompt.instructions && <p dir="auto">{prompt.instructions}</p>}
      {prompt.retry && <p className="danger">That was not accepted. Try again.</p>}
      {!trusting && (
        <form onSubmit={submit}>
          {fields.map((field, index) => (
            <Input
              key={index}
              label={field.prompt}
              type={field.echo ? 'text' : 'password'}
              value={values[index]}
              autoFocus={index === 0}
              onChange={(event) => {
                const next = [...values]
                next[index] = event.target.value
                setValues(next)
              }}
            />
          ))}
          {/* Lets Enter submit a form with several fields. */}
          <button type="submit" hidden />
        </form>
      )}
      {prompt.canRemember && (
        <label className="remember">
          <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
          Remember
        </label>
      )}
      {prompt.canRemember && !prompt.canPersist && (
        <p className="muted">
          This computer cannot store secrets safely, so it is only kept until CSC closes.
        </p>
      )}
    </Dialog>
  )
}

/**
 * The saved host key of a server, and the only place to remove it. Meant for the
 * server's settings.
 */
export function HostKeySettings({ server }) {
  const toast = useToast()
  const [saved, setSaved] = useState(null)
  const [confirming, setConfirming] = useState(false)

  useEffect(() => {
    let current = true
    call('ssh:host-key', { serverId: server.id }).then(
      (key) => current && setSaved(key),
      (error) => toast.error(error.message),
    )
    return () => {
      current = false
    }
  }, [server.id, server.host, server.port, toast])

  async function forget() {
    setConfirming(false)
    try {
      await call('ssh:forget-host-key', { serverId: server.id })
      setSaved(null)
    } catch (error) {
      toast.error(error.message)
    }
  }

  if (!saved) return <p className="muted">No host key saved yet.</p>
  return (
    <div>
      <p className="fingerprint">
        {saved.type}
        <br />
        {saved.fingerprint}
      </p>
      <Button variant="destructive" compact onClick={() => setConfirming(true)}>
        Remove saved key
      </Button>
      <ConfirmDialog
        open={confirming}
        title="Remove the saved host key?"
        serverName={server.name}
        target={`${server.host}:${server.port}`}
        message="Do this only if you know why the server’s key changed. CSC will ask you to trust the new one."
        confirmLabel="Remove"
        onConfirm={forget}
        onCancel={() => setConfirming(false)}
      />
    </div>
  )
}
