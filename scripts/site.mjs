// Builds the landing page and puts it on your web server:
//
//   npm run site -- setup root@SERVER [/var/www/csc]   once, on each computer you publish from
//   npm run site                                       build and publish it
//
// `npm run release` also publishes it, once a server is set up. SERVER can be an address, an
// address with a port (root@SERVER:2222) or a name from ~/.ssh/config. It is kept in
// ~/.csc-site.json, never in this repository, which is public.
//
// Only files inside that one folder change. Others already there, such as the ones certbot
// adds, stay.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const landing = join(root, 'landing')
const settingsFile = join(homedir(), '.csc-site.json')
const siteKey = join(homedir(), '.ssh', 'csc_site_ed25519')
const DEFAULT_FOLDER = '/var/www/csc'
const SETUP = 'npm run site -- setup root@SERVER'

const step = (message) => console.log(`\n▸ ${message}`)
function fail(message) {
  console.error(`\n✗ ${message}`)
  process.exit(1)
}

function parseTarget(target = '') {
  const [, host, port] = /^((?:[\w.-]+@)?[\w][\w.-]*)(?::(\d+))?$/.exec(target) ?? []
  if (!host || host.startsWith('-')) fail(`Write the server like this: ${SETUP}`)
  return { host, port }
}

/** Two levels at least, so that a slip can never point at / or /var. */
function parseFolder(folder) {
  if (!/^(\/[\w.-]+){2,}$/.test(folder) || folder.split('/').includes('..')) {
    fail(`Write the folder as a full path without spaces, such as ${DEFAULT_FOLDER}`)
  }
  return folder
}

/** Runs a script on the server without ever asking for a password. */
function remote({ host, port, key }, script, input = '') {
  const result = spawnSync(
    'ssh',
    [
      ...['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=4'],
      ...(key ? ['-i', key, '-o', 'IdentitiesOnly=yes'] : []),
      ...(port ? ['-p', port] : []),
      host,
      script,
    ],
    { input, encoding: 'utf8' },
  )
  // With a status, ssh did run. It then ended before reading everything, and says why itself.
  if (result.error && result.status === null) fail(`ssh could not start: ${result.error.message}`)
  return { ok: result.status === 0, message: (result.stderr || result.stdout).trim() }
}

// Other sites live on the same server, so the folder must already hold this one.
const isOurs = (folder) => `
if ! grep -q '<title>CSC' '${folder}/index.html' 2>/dev/null; then
  echo 'The CSC page is not in ${folder} on the server, so nothing was changed.' >&2; exit 1
fi
if ! [ -w '${folder}' ]; then echo 'This user cannot write to ${folder}.' >&2; exit 1; fi`

/**
 * The new page is unpacked beside the old one, and index.html changes last and at once, so
 * visitors never get half of it. Scripts of older versions stay for a month, for pages that
 * are still open.
 */
const install = (folder) => `set -eu
${isOurs(folder)}
cd '${folder}'
new=.csc-site-new
trap 'rm -rf "$new"' EXIT
rm -rf "$new"; mkdir "$new"
tar -xzmf - --no-same-owner -C "$new"
if ! grep -q '<title>CSC' "$new/index.html" || ! [ -d "$new/assets" ]; then
  echo 'The build is incomplete. The page on the server is still the old one.' >&2; exit 1
fi
chmod -R u+rwX,go+rX,go-w "$new"
mkdir -p assets
mv -f "$new"/assets/* assets/
rmdir "$new/assets"
mv -f "$new/index.html" index.html
for file in "$new"/*; do [ -e "$file" ] || continue; rm -rf "./\${file##*/}"; mv "$file" .; done
find assets -type f -mtime +30 -delete`

function setup(target, folder = DEFAULT_FOLDER) {
  const site = { ...parseTarget(target), folder: parseFolder(folder) }
  step(`Signing in to ${site.host}`)
  if (!remote(site, 'true').ok) {
    // One key for this only, without a passphrase, so that publishing never stops to ask.
    if (!existsSync(siteKey)) {
      mkdirSync(dirname(siteKey), { recursive: true, mode: 0o700 })
      execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', 'csc-site', '-f', siteKey])
    }
    site.key = siteKey
    if (!remote(site, 'true').ok) {
      console.log("Type the server's password. This is the only time.")
      const port = site.port ? ['-p', site.port] : []
      spawnSync('ssh-copy-id', ['-i', `${siteKey}.pub`, ...port, site.host], { stdio: 'inherit' })
      const signedIn = remote(site, 'true')
      if (!signedIn.ok) fail(`Could not sign in to ${site.host}.\n${signedIn.message}`)
    }
  }
  const folderCheck = remote(site, isOurs(site.folder))
  if (!folderCheck.ok) fail(folderCheck.message)
  writeFileSync(settingsFile, `${JSON.stringify(site, null, 2)}\n`, { mode: 0o600 })
  console.log(`Saved in ${settingsFile}.`)
  return site
}

function settings() {
  if (!existsSync(settingsFile)) fail(`No server is set up yet. Run this once: ${SETUP}`)
  try {
    const { host, port, key, folder } = JSON.parse(readFileSync(settingsFile, 'utf8'))
    return { ...parseTarget(port ? `${host}:${port}` : host), key, folder: parseFolder(folder) }
  } catch {
    return fail(`${settingsFile} cannot be read. Run the setup again: ${SETUP}`)
  }
}

function publish(site) {
  step('Building the landing page')
  const npm = (...params) => execFileSync('npm', params, { cwd: landing, stdio: 'inherit', shell: process.platform === 'win32' })
  try {
    npm('ci', '--no-audit', '--no-fund')
    npm('run', 'build')
  } catch {
    fail('The landing page did not build (see above). The server was not touched.')
  }
  step(`Publishing it to ${site.host}`)
  // Without the ._ files and attributes that macOS would add.
  const archive = execFileSync('tar', ['--no-xattrs', '-czf', '-', '-C', join(landing, 'dist'), '.'], {
    env: { ...process.env, COPYFILE_DISABLE: '1' },
    maxBuffer: 256 * 1024 * 1024,
  })
  const result = remote(site, install(site.folder), archive)
  if (!result.ok) fail(`The landing page was not published.\n${result.message}`)
  console.log('\n✓ The landing page is up to date.')
}

const [command, ...rest] = process.argv.slice(2)
if (command === 'setup') publish(setup(...rest))
else if (command === undefined) publish(settings())
else fail(`Unknown command "${command}". Use: npm run site, or ${SETUP}`)
