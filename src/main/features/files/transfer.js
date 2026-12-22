import { randomUUID } from 'node:crypto'
import { open, rename, rm, stat } from 'node:fs/promises'
import { basename, posix } from 'node:path'
import { CscError } from '../../../shared/errors.js'
import { typeOf } from './parse.js'
import { fileName, remotePath } from './paths.js'
import { lstat, op, partName, replace } from './sftp.js'

const CHUNK = 32 * 1024
// Requests in flight. One at a time would be slow on a distant server.
const PARALLEL = 32
const PROGRESS_MS = 150

const cancelled = () => new CscError('CANCELLED', 'Cancelled.')
const shrank = () => new CscError('COMMAND_FAILED', 'The file changed while it was being copied.')

/** Runs `copy(offset, length)` over a file of `size` bytes, several chunks at a time. */
async function inChunks(size, signal, onBytes, copy) {
  let next = 0
  let failure = null
  const worker = async () => {
    while (!failure && next < size) {
      const at = next
      const length = Math.min(CHUNK, size - at)
      next += CHUNK
      try {
        if (signal.aborted) throw cancelled()
        await copy(at, length)
        onBytes(length)
      } catch (error) {
        failure ??= error
      }
    }
  }
  // All workers are waited for, so that nothing writes after the handles close.
  await Promise.all(Array.from({ length: PARALLEL }, worker))
  if (failure) throw failure
  if (signal.aborted) throw cancelled()
}

/** Fills a buffer from a remote handle. The server may answer with less than asked. */
async function readChunk(session, handle, path, at, length) {
  const buffer = Buffer.alloc(length)
  for (let got = 0; got < length; ) {
    const read = await new Promise((resolve, reject) => {
      session.read(handle, buffer, got, length - got, at + got, (error, bytes) => {
        if (!error) resolve(bytes)
        // 1 is the SFTP end-of-file status.
        else reject(error.code === 1 ? shrank() : new CscError('COMMAND_FAILED', `Could not read ${path}.`))
      })
    })
    if (read === 0) throw shrank()
    got += read
  }
  return buffer
}

/**
 * Both directions write to a temporary file first, and rename it when it is complete,
 * so that a failed or cancelled transfer leaves nothing under the final name.
 *
 * @param {{ ssh: any, emit: (channel: string, payload: unknown) => void,
 *   pickFiles: () => Promise<string[]>, pickTarget: (name: string) => Promise<string | null> }} options
 */
export function createTransfers({ ssh, emit, pickFiles, pickTarget }) {
  const running = new Map()
  // Chosen local files wait here, so that the renderer never names a local path.
  const picked = new Map()

  function begin({ serverId, name, direction, size }, work) {
    const id = randomUUID()
    const abort = new AbortController()
    let done = 0
    let last = 0
    const report = (state, error = null) =>
      emit('files:transfer', { id, serverId, name, direction, size, done, state, error })
    report('running')
    const finished = work(abort.signal, (bytes) => {
      done += bytes
      if (Date.now() - last < PROGRESS_MS) return
      last = Date.now()
      report('running')
    })
      .then(
        () => report('done'),
        (error) => {
          if (error.code === 'CANCELLED') return report('cancelled')
          const known = error instanceof CscError ? error.message : 'The transfer failed.'
          if (!(error instanceof CscError)) console.error('[files] transfer:', error)
          report('error', known)
        },
      )
      .finally(() => running.delete(id))
    running.set(id, { abort, finished })
  }

  /** Opens the system's file chooser and reports which names are already taken. */
  async function pickUpload({ serverId, directory }) {
    const folder = remotePath(directory)
    const session = await ssh.sftp(serverId)
    const files = []
    for (const local of await pickFiles()) {
      const info = await stat(local)
      if (!info.isFile()) throw new CscError('INVALID_INPUT', 'Only files can be uploaded, not folders.')
      const name = fileName(basename(local))
      const existing = await lstat(session, posix.join(folder, name))
      if (existing && typeOf(existing.mode) === 'folder') {
        throw new CscError('INVALID_INPUT', `${name} is a folder on the server.`)
      }
      files.push({ local, name, size: info.size, exists: existing !== null })
    }
    if (files.length === 0) return null
    const token = randomUUID()
    picked.clear()
    picked.set(token, { serverId, folder, files })
    return { token, files: files.map(({ name, size, exists }) => ({ name, size, exists })) }
  }

  async function sendFile(session, file, target, signal, onBytes) {
    const temp = partName(posix.dirname(target))
    const local = await open(file.local, 'r')
    try {
      const existing = await lstat(session, target)
      // Replacing a link changes the file it leads to, and leaves the link.
      const destination =
        existing && typeOf(existing.mode) === 'link' ? await op(session, 'realpath', target, target) : target
      const before = existing ? await op(session, 'stat', destination, destination) : null
      const handle = await op(session, 'open', target, temp, 'wx')
      try {
        await inChunks(file.size, signal, onBytes, async (at, length) => {
          const buffer = Buffer.alloc(length)
          const { bytesRead } = await local.read(buffer, 0, length, at)
          if (bytesRead !== length) throw shrank()
          await op(session, 'write', target, handle, buffer, 0, length, at)
        })
      } finally {
        await op(session, 'close', target, handle)
      }
      if (before) await op(session, 'chmod', target, temp, before.mode & 0o7777)
      await replace(session, temp, destination)
    } catch (error) {
      await op(session, 'unlink', temp, temp).catch(() => {})
      throw error
    } finally {
      await local.close()
    }
  }

  async function upload({ serverId, token }) {
    const batch = picked.get(token)
    if (!batch || batch.serverId !== serverId) {
      throw new CscError('INVALID_INPUT', 'Choose the files again.')
    }
    picked.delete(token)
    const session = await ssh.sftp(serverId)
    for (const file of batch.files) {
      const target = posix.join(batch.folder, file.name)
      begin({ serverId, name: file.name, direction: 'upload', size: file.size }, (signal, onBytes) =>
        sendFile(session, file, target, signal, onBytes),
      )
    }
  }

  async function receiveFile(session, source, size, local, signal, onBytes) {
    const temp = `${local}.${randomUUID().slice(0, 8)}.part`
    const handle = await op(session, 'open', source, source, 'r')
    let file = null
    try {
      file = await open(temp, 'wx')
      await inChunks(size, signal, onBytes, async (at, length) => {
        await file.write(await readChunk(session, handle, source, at, length), 0, length, at)
      })
      await file.close()
      file = null
      await rename(temp, local)
    } catch (error) {
      await file?.close()
      await rm(temp, { force: true })
      throw error
    } finally {
      await op(session, 'close', source, handle).catch(() => {})
    }
  }

  async function download({ serverId, path }) {
    const source = remotePath(path)
    const session = await ssh.sftp(serverId)
    const attrs = await op(session, 'stat', source, source)
    if (typeOf(attrs.mode) !== 'file') throw new CscError('INVALID_INPUT', 'Only files can be downloaded.')
    const name = posix.basename(source)
    // The system's save dialog asks before an existing file is replaced.
    const local = await pickTarget(name)
    if (!local) return
    begin({ serverId, name, direction: 'download', size: attrs.size }, (signal, onBytes) =>
      receiveFile(session, source, attrs.size, local, signal, onBytes),
    )
  }

  return {
    pickUpload,
    upload,
    download,
    cancel: ({ id }) => running.get(id)?.abort.abort(),
    /** Resolves when nothing is being copied. Used by tests. */
    idle: () => Promise.all([...running.values()].map((transfer) => transfer.finished)),
  }
}
