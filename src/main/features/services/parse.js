import { NO_SYSTEMD, UNIT_FILES } from './commands.js'

const rows = (text) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.split(/\s+/))

/**
 * Joins the loaded units with the installed unit files. Templates and aliases
 * are not services of their own, and `not-found` units are only references.
 *
 * @returns {{ available: boolean, services: { name: string, description: string,
 *   active: string, sub: string, boot: string | null }[] }}
 */
export function parseServices(output) {
  const lines = output.split('\n')
  if (lines[0]?.trim() === NO_SYSTEMD) return { available: false, services: [] }
  const split = lines.indexOf(UNIT_FILES)
  const units = rows(lines.slice(0, split === -1 ? lines.length : split).join('\n'))
  const files = rows(split === -1 ? '' : lines.slice(split + 1).join('\n'))

  const boot = new Map(files.map(([name, state]) => [name, state]))
  const services = new Map()
  for (const [name, load, active, sub, ...words] of units) {
    if (!name.endsWith('.service') || load === 'not-found') continue
    services.set(name, { name, description: words.join(' '), active, sub, boot: boot.get(name) ?? null })
  }
  // Installed but not loaded, which systemd reports only as a file.
  for (const [name, state] of files) {
    if (!name.endsWith('.service') || name.includes('@.') || state === 'alias' || services.has(name)) continue
    services.set(name, { name, description: '', active: 'inactive', sub: 'dead', boot: state })
  }
  return {
    available: true,
    services: [...services.values()].sort((a, b) => a.name.localeCompare(b.name)),
  }
}
