// Builds CSC and publishes a GitHub release from your own computer:
//
//   npm run release              next patch version (0.1.0 -> 0.1.1)
//   npm run release -- minor     0.1.0 -> 0.2.0   (also: major, or an exact version)
//   npm run release -- --dry-run build only; nothing is committed, pushed or published
//   add --skip-test to build without the launch test
//
// Installed Macs update themselves only to releases signed with ~/.csc-release-key.pem, which
// the first release creates. Keep a copy of it somewhere safe.
//
// The landing page is updated last, if `npm run site -- setup` was done (see site.mjs).
//
// If an upload is cut off, run `npm run release` again: it continues the unfinished release
// and uploads only the files that are missing.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { PUBLIC_KEY_FILE, manifest, releaseKey } from './sign.mjs'

const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const skipTest = args.includes('--skip-test')
const bump = args.find((arg) => !arg.startsWith('--')) ?? 'patch'

const windows = process.platform === 'win32'
function run(command, params, options = {}) {
  // npm and npx are .cmd files on Windows, which need a shell.
  const shell = windows && (command === 'npm' || command === 'npx')
  return execFileSync(command, params, { stdio: 'inherit', shell, ...options })
}
const read = (command, params) =>
  run(command, params, { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' }).trim()
const attempt = (command, params) => {
  try {
    return read(command, params)
  } catch {
    return null
  }
}
function fail(message) {
  console.error(`\n✗ ${message}`)
  process.exit(1)
}
const step = (message) => console.log(`\n▸ ${message}`)
const keyFile = join(homedir(), '.csc-release-key.pem')
const version = () => JSON.parse(readFileSync('package.json', 'utf8')).version

// The builds, and the files each one leaves in dist/. The Mac files can only be signed on a Mac.
const builds = [
  { args: ['--mac', 'zip', '--arm64', '--x64'], files: ['mac-arm64.zip', 'mac-x64.zip'] },
  { args: ['--win', 'zip', '--x64'], files: ['win-x64.zip'] },
  { args: ['--linux', 'AppImage', 'deb', '--x64'], files: ['linux-amd64.deb', 'linux-x86_64.AppImage'] },
]
const filesFor = (v) => builds.flatMap((build) => build.files.map((file) => `dist/CSC-${v}-${file}`))

function checks() {
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (major < 22 || (major === 22 && minor < 12)) fail(`Node 22.12 or newer is needed. This is ${process.version}.`)
  if (process.platform !== 'darwin' && !dryRun) fail('Release from a Mac: the Mac app can only be signed there.')
  if (!dryRun) {
    if (attempt('gh', ['--version']) === null) fail('GitHub CLI is missing. Install it with: brew install gh')
    if (attempt('gh', ['auth', 'status']) === null) fail('GitHub CLI is not signed in. Run: gh auth login')
  }
  if (read('git', ['branch', '--show-current']) !== 'main') fail('Switch to main first: git checkout main')
  if (read('git', ['status', '--porcelain'])) {
    fail('You have uncommitted changes. Commit them, or undo them with: git restore <file>')
  }
  run('git', ['fetch', '--quiet', 'origin', 'main'])
  if (read('git', ['rev-parse', 'HEAD']) !== read('git', ['rev-parse', 'origin/main'])) {
    fail('Your main differs from GitHub. Run: git pull (and git push if you have commits of your own).')
  }
}

/** The release for this version: null when there is none. */
function release(v) {
  const json = attempt('gh', ['release', 'view', `v${v}`, '--json', 'isDraft,assets,targetCommitish'])
  return json && JSON.parse(json)
}

function build() {
  rmSync('dist', { recursive: true, force: true })
  run('npm', ['run', 'build'])
  for (const { args: target } of builds) {
    step(`Packaging ${target[0].slice(2)}`)
    run('npx', ['electron-builder', ...target, '--publish', 'never'])
  }
}

function notes(v) {
  const last = attempt('git', ['describe', '--tags', '--abbrev=0', '--match', 'v*'])
  const changes = last ? read('git', ['log', `${last}..HEAD`, '--no-merges', '--pretty=- %s']) : ''
  return `${changes ? `## Changes\n\n${changes}\n\n` : ''}## Install

- **macOS:** unzip (\`arm64\` for Apple Silicon, \`x64\` for Intel), move CSC to Applications, then run once: \`xattr -dr com.apple.quarantine /Applications/CSC.app\`
- **Windows:** unzip and run \`CSC.exe\`. On "Windows protected your PC", press More info, then Run anyway.
- **Ubuntu, Debian:** \`sudo apt install ./CSC-${v}-linux-amd64.deb\`
- **Other Linux:** \`chmod +x CSC-${v}-linux-x86_64.AppImage\` and run it.
`
}

/** The release key, or stops with the reason. */
function key() {
  try {
    return releaseKey(keyFile)
  } catch (error) {
    return fail(error.message)
  }
}

/** Uploads what the draft does not have yet, one file at a time, then publishes it. */
function upload(v) {
  const tag = `v${v}`
  const have = new Map(release(v).assets.map((asset) => [asset.name, asset.size]))
  const files = filesFor(v)
  files.forEach((file, index) => {
    const name = file.slice('dist/'.length)
    const size = statSync(file).size
    const label = `${index + 1}/${files.length} ${name} (${Math.round(size / 1e6)} MB)`
    if (have.get(name) === size) return step(`${label}: already uploaded`)
    step(`Uploading ${label}`)
    run('gh', ['release', 'upload', tag, file, '--clobber'])
  })
  // Last, so that installed copies never see a list whose files are not there yet.
  writeFileSync('dist/update.json', manifest(v, key()))
  step('Uploading update.json')
  run('gh', ['release', 'upload', tag, 'dist/update.json', '--clobber'])
  run('gh', ['release', 'edit', tag, '--draft=false', '--latest'])
  console.log(`\n✓ CSC ${v} is published.`)
  updateSite()
}

/** The landing page goes out with each release. The release is already public, so a problem here only warns. */
function updateSite() {
  if (!existsSync(join(homedir(), '.csc-site.json'))) {
    console.log('\nThe landing page was not updated: no server is set up. Run once: npm run site -- setup root@SERVER')
    return
  }
  try {
    run(process.execPath, ['scripts/site.mjs'])
  } catch {
    console.error(`\nThe app is released, but the landing page was not updated (see above). To try again: npm run site`)
  }
}

checks()

const unfinished = !dryRun && release(version())
if (unfinished && unfinished.isDraft) {
  const v = version()
  if (unfinished.targetCommitish !== read('git', ['rev-parse', 'HEAD'])) {
    fail(`The draft v${v} was built from an older commit. Delete it (gh release delete v${v}) and run again.`)
  }
  step(`Continuing the unfinished release v${v}`)
  if (!filesFor(v).every((file) => statSync(file, { throwIfNoEntry: false }))) {
    run('npm', ['ci'])
    build()
  }
  upload(v)
  process.exit(0)
}

const before = ['package.json', 'package-lock.json', PUBLIC_KEY_FILE].map((file) => [file, readFileSync(file)])
const restore = () => before.forEach(([file, content]) => writeFileSync(file, content))
let committed = false
process.on('exit', () => {
  if (!committed) restore()
})

step('Installing dependencies')
run('npm', ['ci'])
// Before the build, because the public half goes into the app.
if (!dryRun) key()
run('npm', ['version', bump, '--no-git-tag-version'])
const next = version()
if (!dryRun && release(next)) fail(`v${next} already exists on GitHub. Choose another version.`)

try {
  if (!skipTest) {
    step('Checking that the app starts')
    run('npm', ['run', 'test:smoke'])
  }
  step(`Building CSC ${next}`)
  build()
} catch {
  fail('The build failed (see above). Nothing was committed or published.')
}

if (dryRun) {
  console.log(`\n✓ Dry run: the files for ${next} are in dist/. Nothing was published.`)
  process.exit(0)
}

const body = notes(next)
step('Saving the version on main')
run('git', ['commit', '--quiet', '-m', `Release v${next}`, ...before.map(([file]) => file)])
committed = true
run('git', ['push', '--quiet', 'origin', 'main'])
const commit = read('git', ['rev-parse', 'HEAD'])
run('gh', ['release', 'create', `v${next}`, '--draft', '--target', commit, '--title', `CSC ${next}`, '--notes', body])
upload(next)
