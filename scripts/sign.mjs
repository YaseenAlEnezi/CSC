// The signed list of files that installed copies of CSC check before they update.
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

export const PUBLIC_KEY_FILE = 'src/shared/update-key.js'

/**
 * The private key at `keyFile`, made on the first release, with its public half written into
 * the app. Refuses a key that installed copies would not accept.
 */
export function releaseKey(keyFile, publicKeyFile = PUBLIC_KEY_FILE) {
  const source = readFileSync(publicKeyFile, 'utf8')
  const inApp = /UPDATE_PUBLIC_KEY = (['"`])([\s\S]*?)\1/.exec(source)?.[2].replaceAll('\\n', '\n')
  if (inApp === undefined) throw new Error(`${publicKeyFile} has no UPDATE_PUBLIC_KEY.`)
  if (!existsSync(keyFile)) {
    if (inApp) {
      throw new Error(
        `The release key is missing. Copy it to ${keyFile} from the computer that released before.`,
      )
    }
    const { privateKey } = generateKeyPairSync('ed25519')
    writeFileSync(keyFile, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600, flag: 'wx' })
  }
  const key = createPrivateKey(readFileSync(keyFile))
  const publicKey = createPublicKey(key).export({ type: 'spki', format: 'pem' })
  if (inApp && inApp !== publicKey) {
    throw new Error(`${keyFile} is not the key this app trusts, so installed copies would refuse the update.`)
  }
  if (!inApp) {
    writeFileSync(publicKeyFile, source.replace(/UPDATE_PUBLIC_KEY = .*/, `UPDATE_PUBLIC_KEY = ${JSON.stringify(publicKey)}`))
  }
  return key
}

/** The text of `update.json` for the Mac zips of one version. */
export function manifest(version, key, directory = 'dist') {
  const files = {}
  for (const platform of ['mac-arm64', 'mac-x64']) {
    const name = `CSC-${version}-${platform}.zip`
    const content = readFileSync(`${directory}/${name}`)
    files[platform] = { name, size: content.length, sha256: createHash('sha256').update(content).digest('hex') }
  }
  const payload = JSON.stringify({ version, files })
  return JSON.stringify({ payload, signature: sign(null, Buffer.from(payload), key).toString('base64') })
}
