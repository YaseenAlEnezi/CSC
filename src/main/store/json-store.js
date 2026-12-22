import { randomUUID } from 'node:crypto'
import * as nodeFs from 'node:fs/promises'
import { dirname } from 'node:path'

/**
 * One JSON file with safe writes: temporary file, then rename. A file that cannot
 * be parsed is copied aside before anything replaces it.
 *
 * @template T
 * @param {{ file: string, defaultValue: T, isValid?: (value: unknown) => boolean, fs?: typeof nodeFs }} options
 */
export function createJsonStore({ file, defaultValue, isValid = () => true, fs = nodeFs }) {
  let queue = Promise.resolve()
  // Operations run one at a time, so that two updates cannot overwrite each other.
  const enqueue = (task) => {
    const result = queue.then(task)
    queue = result.catch(() => {})
    return result
  }

  async function load() {
    let text
    try {
      text = await fs.readFile(file, 'utf8')
    } catch (error) {
      if (error.code === 'ENOENT') return structuredClone(defaultValue)
      // Unreadable is not the same as empty. Never write over it.
      throw error
    }
    try {
      const value = JSON.parse(text)
      if (isValid(value)) return value
    } catch {
      // Handled below.
    }
    const backup = `${file}.corrupt-${Date.now()}-${randomUUID().slice(0, 8)}`
    await fs.rename(file, backup)
    console.warn(`[store] ${file} could not be read and was moved to ${backup}`)
    return structuredClone(defaultValue)
  }

  async function save(value) {
    if (!isValid(value)) throw new TypeError(`Refusing to save an invalid value to ${file}`)
    await fs.mkdir(dirname(file), { recursive: true, mode: 0o700 })
    const temporary = `${file}.${randomUUID()}.tmp`
    try {
      const handle = await fs.open(temporary, 'wx', 0o600)
      try {
        await handle.writeFile(`${JSON.stringify(value, null, 2)}\n`)
        await handle.sync()
      } finally {
        await handle.close()
      }
      await renameWithRetry(temporary, file)
    } catch (error) {
      await fs.rm(temporary, { force: true })
      throw error
    }
    return value
  }

  // Windows can refuse a rename for a moment while another program reads the file.
  async function renameWithRetry(from, to, attempts = 5) {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await fs.rename(from, to)
      } catch (error) {
        if (attempt >= attempts || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code)) throw error
        await new Promise((resolve) => setTimeout(resolve, attempt * 20))
      }
    }
  }

  return {
    read: () => enqueue(load),
    write: (value) => enqueue(() => save(value)),
    /** @param {(value: T) => T} change */
    update: (change) => enqueue(async () => save(await change(await load()))),
  }
}
