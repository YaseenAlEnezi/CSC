import { generateKeyPairSync } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { manifest, releaseKey } from '../scripts/sign.mjs'
import { appBundle, cleanUp, installUpdate } from '../src/main/features/update/install.js'
import { isNewer, latestRelease, signedFile } from '../src/main/features/update/release.js'

const base = 'https://github.com/YaseenAlEnezi/CSC/releases/download/v0.2.0/'
let dir, key, publicKey

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'csc-update-'))
  await writeFile(join(dir, 'update-key.js'), "export const UPDATE_PUBLIC_KEY = ''\n")
  key = releaseKey(join(dir, 'key.pem'), join(dir, 'update-key.js'))
  const written = await readFile(join(dir, 'update-key.js'), 'utf8')
  publicKey = JSON.parse(written.slice(written.indexOf('= ') + 2))
  for (const platform of ['mac-arm64', 'mac-x64']) await writeFile(join(dir, `CSC-0.2.0-${platform}.zip`), platform)
})
afterEach(() => rm(dir, { recursive: true, force: true }))

/** Stands in for GitHub: the release, its signed list and the files. */
function github({ list = manifest('0.2.0', key, dir), tag = 'v0.2.0', body = 'mac-arm64' } = {}) {
  const names = ['CSC-0.2.0-mac-arm64.zip', 'CSC-0.2.0-mac-x64.zip', 'update.json']
  return async (url) => {
    if (url.startsWith('https://api.github.com')) {
      return Response.json({ tag_name: tag, assets: names.map((name) => ({ name, browser_download_url: base + name })) })
    }
    return url.endsWith('update.json') ? new Response(list) : new Response(body)
  }
}
const find = async (fetch, trusted = publicKey) =>
  signedFile(fetch, await latestRelease(fetch), 'mac-arm64', trusted)

describe('the release', () => {
  it('compares versions by number', () => {
    expect(isNewer('0.10.0', '0.9.9')).toBe(true)
    expect(isNewer('0.1.1', '0.1.1')).toBe(false)
    expect(isNewer('0.1.0', '0.1.1')).toBe(false)
  })

  it('accepts a list signed with the key in the app', async () => {
    await expect(find(github())).resolves.toMatchObject({ url: `${base}CSC-0.2.0-mac-arm64.zip`, size: 9 })
  })

  it('refuses another key, a changed list and an older list under a new tag', async () => {
    const other = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' })
    await expect(find(github(), other)).rejects.toThrow('signature')
    const changed = manifest('0.2.0', key, dir).replace('mac-arm64.zip', 'mac-evil0.zip')
    await expect(find(github({ list: changed }))).rejects.toThrow('signature')
    await expect(find(github({ tag: 'v0.3.0' }))).rejects.toThrow('another version')
  })

  it('will not sign with a different or missing key once the app has one', () => {
    const file = join(dir, 'update-key.js')
    expect(() => releaseKey(join(dir, 'none.pem'), file)).toThrow('missing')
  })
})

describe('installing', () => {
  const unpack = async (zip, workDir) => {
    await mkdir(join(workDir, 'CSC.app'))
    await writeFile(join(workDir, 'CSC.app', 'version'), 'new')
  }
  async function install(fetch) {
    const bundle = join(dir, 'CSC.app')
    await mkdir(bundle)
    await writeFile(join(bundle, 'version'), 'old')
    const file = await find(github())
    const seen = []
    const done = installUpdate({ fetch, file, bundle, workDir: join(dir, 'work'), unpack, onProgress: (p) => seen.push(p) })
    return { bundle, done, seen }
  }

  it('swaps the app for the downloaded one', async () => {
    const { bundle, done, seen } = await install(github())
    await done
    expect(await readFile(join(bundle, 'version'), 'utf8')).toBe('new')
    expect(await readFile(join(`${bundle}.old`, 'version'), 'utf8')).toBe('old')
    expect(seen.at(-1)).toBe(100)
  })

  it('keeps the old app when the file is not the released one', async () => {
    const { bundle, done } = await install(github({ body: 'mac-evil0' }))
    await expect(done).rejects.toThrow('not the released one')
    expect(await readFile(join(bundle, 'version'), 'utf8')).toBe('old')
    expect((await readdir(dir)).filter((name) => name.startsWith('CSC.app'))).toEqual(['CSC.app'])
  })

  it('removes what an update left behind', async () => {
    const work = join(dir, 'work')
    await mkdir(join(dir, 'CSC.app.old'))
    await mkdir(work)
    await cleanUp(join(dir, 'CSC.app', 'Contents', 'MacOS', 'CSC'), work)
    expect((await readdir(dir)).filter((name) => name === 'work' || name.endsWith('.old'))).toEqual([])
  })

  it('does not replace an app that macOS runs from a temporary copy', async () => {
    await expect(appBundle('/private/var/AppTranslocation/x/d/CSC.app/Contents/MacOS/CSC')).rejects.toThrow('Applications')
  })
})
