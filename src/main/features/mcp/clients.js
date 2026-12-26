// How each AI app is told to start the bridge.
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { CscError } from '../../../shared/errors.js'

export const KINDS = Object.freeze({
  'claude-code': 'Claude Code',
  'claude-desktop': 'Claude Desktop',
  other: 'AI app',
})

/** Why a setup would stop working, or null. */
export function unusable(host) {
  if (host.platform === 'darwin' && host.command.includes('/AppTranslocation/')) {
    return 'Move CSC to the Applications folder and open it from there, then connect an app.'
  }
  if (host.appImage) return 'The AppImage moves every time it starts. Install the .deb to connect an AI app.'
  return null
}

export const serverEntry = (host, token) => ({
  command: host.command,
  args: [host.script],
  env: { ELECTRON_RUN_AS_NODE: '1', CSC_USER_DATA: host.directory, CSC_MCP_TOKEN: token },
})

export function claudeCodeCommand(host, token) {
  const quoted =
    host.platform === 'win32'
      ? (value) => `"${value.replaceAll('"', '\\"')}"`
      : (value) => (/^[\w@%+=:,./-]+$/.test(value) ? value : `'${value.replaceAll("'", `'\\''`)}'`)
  const entry = serverEntry(host, token)
  return [
    'claude mcp add csc --scope user',
    ...Object.entries(entry.env).map(([key, value]) => `-e ${quoted(`${key}=${value}`)}`),
    '--',
    quoted(entry.command),
    ...entry.args.map(quoted),
  ].join(' ')
}

export const otherSettings = (host, token) =>
  JSON.stringify({ mcpServers: { csc: serverEntry(host, token) } }, null, 2)

export const desktopConfigFile = (host) => join(host.appData, 'Claude', 'claude_desktop_config.json')

/** Adds CSC to Claude Desktop's settings. Everything else in the file is kept. */
export async function addToDesktop(host, token) {
  const file = desktopConfigFile(host)
  let text = null
  try {
    text = await readFile(file, 'utf8')
  } catch (error) {
    if (error.code !== 'ENOENT') throw new CscError('PERMISSION_DENIED', `CSC could not read ${file}.`)
  }
  let config = {}
  if (text?.trim()) {
    const broken = () =>
      new CscError('INVALID_INPUT', `${file} is not valid JSON, so CSC did not change it. Fix it, then try again.`)
    try {
      config = JSON.parse(text)
    } catch {
      throw broken()
    }
    const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
    if (!object(config) || (config.mcpServers !== undefined && !object(config.mcpServers))) throw broken()
  }
  await mkdir(dirname(file), { recursive: true })
  if (text !== null) await copyFile(file, `${file}.csc-backup`)
  const next = { ...config, mcpServers: { ...config.mcpServers, csc: serverEntry(host, token) } }
  await writeFile(file, `${JSON.stringify(next, null, 2)}\n`)
  return file
}
