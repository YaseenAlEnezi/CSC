// The only channels AI access may call. Passwords, files, terminals, server settings
// and the answers to questions are not among them.
export const ALLOWED = Object.freeze([
  'overview:read',
  'projects:list',
  'projects:discover',
  'projects:save',
  'projects:deploy',
  'projects:cancel',
  'pm2:list',
  'pm2:action',
  'docker:list',
  'docker:action',
  'services:list',
  'services:action',
  'nginx:list',
  'nginx:template',
  'nginx:write',
  'actions:list',
  'actions:run',
  'actions:cancel',
])

export function guarded(ipc) {
  return (channel, payload) => {
    if (!ALLOWED.includes(channel)) throw new Error(`AI access may not call ${channel}`)
    return ipc.call(channel, payload)
  }
}
