// The door the bridge comes through: a socket only this user can open, or a named
// pipe with a random name on Windows.
import { randomBytes, randomUUID } from 'node:crypto'
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { connect, createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ADDRESS_FILE, lineReader, VERSION } from '../../../shared/mcp/protocol.js'

// macOS allows 104 bytes in the path of a socket.
const MAX_PATH = 100

const answers = (address) =>
  new Promise((resolve) => {
    const socket = connect(address)
    socket.once('connect', () => {
      socket.destroy()
      resolve(true)
    })
    socket.once('error', () => resolve(false))
  })

/**
 * `handle(message, connection)` answers one request with `{ text, error }`.
 * `connection` is `{ id, closed }`, and `onClose(id)` hears when it ends.
 */
export function createSocket({ directory, platform = process.platform, handle, onClose = () => {} }) {
  const addressFile = join(directory, ADDRESS_FILE)
  const sockets = new Set()
  let server = null
  let address = null
  let made = null

  async function choose() {
    if (platform === 'win32') return `\\\\.\\pipe\\csc-mcp-${randomBytes(16).toString('hex')}`
    const inside = join(directory, 'mcp.sock')
    if (Buffer.byteLength(inside) <= MAX_PATH) return inside
    made = await mkdtemp(join(tmpdir(), 'csc-'))
    return join(made, 'mcp.sock')
  }

  function accept(socket) {
    sockets.add(socket)
    const connection = { id: randomUUID(), closed: false }
    socket.setEncoding('utf8')
    socket.on('error', () => {})
    socket.on('close', () => {
      connection.closed = true
      sockets.delete(socket)
      onClose(connection.id)
    })
    const reply = (id, result) => {
      if (!socket.destroyed) socket.write(`${JSON.stringify({ id, ...result })}\n`)
    }
    socket.on(
      'data',
      lineReader(
        async (line) => {
          let message
          try {
            message = JSON.parse(line)
          } catch {
            return socket.destroy()
          }
          if (message?.version !== VERSION) {
            return reply(message?.id, { error: true, text: 'CSC was updated. Restart this AI app.' })
          }
          try {
            reply(message.id, await handle(message, connection))
          } catch (error) {
            console.error('[mcp]', error)
            reply(message.id, { error: true, text: 'Something went wrong in CSC. See its log.' })
          }
        },
        () => socket.destroy(),
      ),
    )
  }

  return {
    /** Returns `served`, or `elsewhere` when another copy of CSC already answers. */
    async start() {
      if (server) return 'served'
      try {
        const known = JSON.parse(await readFile(addressFile, 'utf8')).address
        if (typeof known === 'string' && (await answers(known))) return 'elsewhere'
      } catch {
        // No address yet, or one that cannot be read.
      }
      address = await choose()
      // Left by a CSC that did not close properly.
      if (platform !== 'win32') await rm(address, { force: true })
      server = createServer(accept)
      await new Promise((resolve, reject) => {
        server.once('error', reject)
        server.listen(address, resolve)
      })
      if (platform !== 'win32') await chmod(address, 0o600)
      await writeFile(addressFile, `${JSON.stringify({ address })}\n`, { mode: 0o600 })
      return 'served'
    },
    async stop() {
      if (!server) return
      const closing = server
      server = null
      sockets.forEach((socket) => socket.destroy())
      await new Promise((resolve) => closing.close(resolve))
      await rm(addressFile, { force: true })
      if (platform !== 'win32') await rm(made ?? address, { recursive: Boolean(made), force: true })
      made = null
    },
    get address() {
      return address
    },
  }
}
