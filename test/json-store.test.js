import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import * as fs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createJsonStore } from '../src/main/store/json-store.js'

let directory
let file

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'csc-store-'))
  file = join(directory, 'data', 'servers.json')
})
afterEach(async () => {
  vi.restoreAllMocks()
  await rm(directory, { recursive: true, force: true })
})

const open = (options) => createJsonStore({ file, defaultValue: [], isValid: Array.isArray, ...options })
const names = () => readdir(join(directory, 'data'))

describe('json store', () => {
  it('returns the default when there is no file', async () => {
    expect(await open().read()).toEqual([])
  })

  it('keeps data across instances', async () => {
    await open().write(['سيرفر'])
    expect(await open().read()).toEqual(['سيرفر'])
  })

  it.skipIf(process.platform === 'win32')('restricts file and folder modes', async () => {
    await open().write([])
    expect((await stat(file)).mode & 0o777).toBe(0o600)
    expect((await stat(join(directory, 'data'))).mode & 0o777).toBe(0o700)
  })

  it.each(['{ not json', '{"a":1}'])('backs up a corrupt file: %s', async (content) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await open().write([])
    await writeFile(file, content)
    expect(await open().read()).toEqual([])
    const [backup] = await names()
    expect(backup).toMatch(/^servers\.json\.corrupt-/)
    expect(await readFile(join(directory, 'data', backup), 'utf8')).toBe(content)
  })

  it('leaves the old file intact when a write is interrupted', async () => {
    await open().write(['old'])
    const broken = { ...fs, rename: async () => Promise.reject(new Error('power cut')) }
    await expect(open({ fs: broken }).write(['new'])).rejects.toThrow('power cut')
    expect(await open().read()).toEqual(['old'])
    expect(await names()).toEqual(['servers.json'])
  })

  it('ignores a temporary file left by a crash', async () => {
    await open().write(['old'])
    await writeFile(`${file}.dead.tmp`, '["ha')
    expect(await open().read()).toEqual(['old'])
  })

  it('does not treat an unreadable file as empty', async () => {
    const broken = {
      ...fs,
      readFile: async () => Promise.reject(Object.assign(new Error('denied'), { code: 'EACCES' })),
    }
    await expect(open({ fs: broken }).update((list) => list)).rejects.toThrow('denied')
  })

  it('does not lose concurrent updates', async () => {
    const store = open()
    await Promise.all([1, 2, 3, 4, 5].map((n) => store.update((list) => [...list, n])))
    expect(await store.read()).toEqual([1, 2, 3, 4, 5])
  })
})
