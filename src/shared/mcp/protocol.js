// What the bridge and CSC agree on: one JSON message per line over a local socket.
export const VERSION = 1
export const MAX_LINE = 1024 * 1024
/** In the data folder, it says where the socket is. */
export const ADDRESS_FILE = 'mcp-address.json'

export const CLOSED = 'Open CSC and turn on AI access, then try again.'

/** Calls `onLine` for each whole line. `onOverflow` is called for one that is too long. */
export function lineReader(onLine, onOverflow) {
  let held = ''
  return (chunk) => {
    held += chunk
    let at
    while ((at = held.indexOf('\n')) !== -1) {
      const line = held.slice(0, at)
      held = held.slice(at + 1)
      if (line.length > MAX_LINE) return onOverflow()
      if (line) onLine(line)
    }
    if (held.length > MAX_LINE) onOverflow()
  }
}
