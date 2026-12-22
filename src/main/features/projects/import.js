// Reads the projects of vps-pilot from ~/.vps-pilot.json on the server.
import { CscError } from '../../../shared/errors.js'
import { shellPath } from './commands.js'
import { projectFields } from './validate.js'

export const readConfig = 'f="$HOME/.vps-pilot.json"\nif [ -f "$f" ]; then cat -- "$f"; fi'

/** Which of these folders use Prisma. Prints the index of each that does. */
export const findPrisma = (folders) =>
  folders
    .map((folder, index) => `[ -f ${shellPath(folder)}/prisma/schema.prisma ] && echo ${index}`)
    .concat('true')
    .join('\n')

function parse(text) {
  if (!text.trim()) throw new CscError('INVALID_INPUT', 'There is no ~/.vps-pilot.json for this user on the server.')
  try {
    const config = JSON.parse(text)
    if (Array.isArray(config.projects)) return config
  } catch {
    // The parser's message would quote the file, which can hold a password.
  }
  throw new CscError('INVALID_INPUT', '~/.vps-pilot.json could not be read as a vps-pilot configuration.')
}

/**
 * @returns {{ entries: { oldId: string, fields: object, password: string | null }[],
 *   invalid: string[], groups: [string, string[]][] }}
 */
export function parseConfig(text) {
  const config = parse(text)
  const entries = []
  const invalid = []
  for (const old of config.projects) {
    try {
      const fields = projectFields({
        name: old.name,
        folder: old.path,
        type: ['nextjs', 'vite', 'strapi'].includes(old.type) ? old.type : 'node',
        pm2Name: old.pm2Name,
        port: old.port,
        branch: old.gitBranch,
        build: old.hasBuildStep,
        nginx: old.usesNginx,
        domain: old.usesNginx ? old.serverName : '',
        backup: old.dbBackup
          ? {
              type: old.dbType === 'mysql' ? 'mysql' : 'postgres',
              database: old.dbName,
              user: old.dbUser,
              folder: old.backupDir,
            }
          : null,
      })
      const password = old.dbBackup && typeof old.dbPassword === 'string' && old.dbPassword ? old.dbPassword : null
      entries.push({ oldId: old.id, fields, password })
    } catch (error) {
      if (!(error instanceof CscError)) throw error
      invalid.push(`${String(old?.name ?? 'Unnamed').slice(0, 80)}: ${error.message}`)
    }
  }
  const groups = Object.entries(config.deployGroups ?? {}).filter(([, ids]) => Array.isArray(ids))
  return { entries, invalid, groups }
}
