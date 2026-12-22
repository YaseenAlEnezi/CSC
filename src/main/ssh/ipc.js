import { notBuilt } from '../not-built.js'

// T3 owns connections, prompts and streams.
export function register({ ipc }) {
  for (const channel of ['ssh:connect', 'ssh:disconnect', 'prompt:answer', 'stream:stop']) {
    ipc.handle(channel, notBuilt)
  }
}
