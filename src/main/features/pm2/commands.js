export const ACTIONS = Object.freeze(['start', 'stop', 'restart', 'reload'])

const need = 'command -v pm2 >/dev/null 2>&1 || exit 127\n'

// Any pm2 command starts a daemon when there is none, so look for a live one first.
const daemon = [
  'csc_pm2="${PM2_HOME:-$HOME/.pm2}"',
  'if [ ! -S "$csc_pm2/rpc.sock" ] || ! kill -0 "$(cat "$csc_pm2/pm2.pid" 2>/dev/null)" 2>/dev/null; then',
  '  echo csc-no-daemon; exit 0',
  'fi',
  '',
].join('\n')

const guard = need + daemon

/** The server's clock comes first, so that uptimes do not depend on this computer's. */
export const list = `${guard}echo "csc-now $(date +%s)"\npm2 jlist`
export const action = (name, id) => `${guard}pm2 ${name} ${Number(id)}`
export const save = `${guard}pm2 save`
export const check = `${guard}true`
export const logs = (id) => `${guard}exec pm2 logs ${Number(id)} --lines 200 --raw`
