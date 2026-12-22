import { useConnection } from '../../app/connection.jsx'
import { Button, StatusBadge, useToast } from '../../ui/index.js'

const TONES = { connected: 'success', connecting: 'info', error: 'danger', disconnected: 'neutral' }

/** Connection state and the connect button in a server's header. */
export function ConnectionControl({ server }) {
  const { statusOf, connect, disconnect } = useConnection()
  const toast = useToast()
  const { state } = statusOf(server.id)
  const connected = state === 'connected'

  async function toggle() {
    try {
      await (connected ? disconnect : connect)(server.id)
    } catch (error) {
      toast.error(error.message)
    }
  }

  return (
    <div className="row">
      <StatusBadge tone={TONES[state]}>{state}</StatusBadge>
      <Button
        variant={connected ? 'secondary' : 'primary'}
        disabled={state === 'connecting'}
        onClick={toggle}
      >
        {connected ? 'Disconnect' : 'Connect'}
      </Button>
    </div>
  )
}

/** T3 shows host key, password and sudo prompts here. */
export function PromptHost() {
  return null
}
