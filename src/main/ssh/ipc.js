import { CscError } from '../../shared/errors.js'

function serverId(payload) {
  if (typeof payload?.serverId !== 'string' || !payload.serverId) {
    throw new CscError('INVALID_INPUT', 'No server was chosen.')
  }
  return payload.serverId
}

// Connections, prompts and streams.
export function register({ ipc, ssh }) {
  ipc.handle('ssh:connect', (payload) => ssh.connect(serverId(payload)))
  ipc.handle('ssh:disconnect', (payload) => ssh.disconnect(serverId(payload)))
  ipc.handle('ssh:host-key', (payload) => ssh.hostKey(serverId(payload)))
  ipc.handle('ssh:forget-host-key', (payload) => ssh.forgetHostKey(serverId(payload)))
  ipc.handle('prompt:answer', (payload) => ssh.answerPrompt(payload))
  ipc.handle('stream:stop', (payload) => ssh.stopStream(payload?.streamId))
}
