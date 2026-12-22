import { quote } from './quote.js'

// Non-interactive sessions skip the shell's start-up files, where these are set up.
const PATH_SETUP = [
  'PATH="$PATH:/usr/local/bin:/usr/local/sbin:/usr/sbin:/sbin:/snap/bin"',
  'PATH="$PATH:$HOME/.local/bin:$HOME/.local/share/pnpm:$HOME/.bun/bin"',
  'csc_node=$(ls -d "$HOME"/.nvm/versions/node/*/bin 2>/dev/null | sort -V | tail -n 1)',
  'if [ -n "$csc_node" ]; then PATH="$csc_node:$PATH"; fi',
  'export PATH',
].join('\n')

// The first line of output: it marks where the script's own output starts, and
// gives the process id that stopping it needs.
const hello = (marker) => `echo ${marker} $$`

/** @param {{ script: string, marker: string }} options */
export const plain = ({ script, marker }) =>
  `sh -c ${quote(`${hello(marker)}\n${PATH_SETUP}\n${script}`)}`

/**
 * A script that ends a process group, for servers that ignore SSH signals.
 * OpenSSH does so when the user signs in as root.
 */
export const killGroup = (pid) =>
  `read -r stat < /proc/${Number(pid)}/stat || exit 0\nset -- \${stat##*) }\n` +
  'kill -s TERM -- "-$3" 2>/dev/null; sleep 2; kill -s KILL -- "-$3" 2>/dev/null'

/**
 * A command that runs under sudo. The marker also tells a sudo failure from a
 * failure of the command.
 *
 * Without input, stdin is closed so that an unread password cannot reach the
 * script. With input, the script skips everything up to the marker line we send
 * before the input, which does the same.
 *
 * @param {{ script: string, marker: string, password?: boolean, input?: boolean }} options
 */
export function elevated({ script, marker, password = false, input = false }) {
  const guard = input
    ? `${hello(marker)}\nwhile IFS= read -r csc_line; do [ "$csc_line" = ${marker} ] && break; done`
    : `exec </dev/null; ${hello(marker)}`
  const inner = `${guard}\nunset LC_ALL\n${PATH_SETUP}\n${script}`
  const sudo = password ? "sudo -S -p ''" : 'sudo -n'
  // The outer sh is what makes `LC_ALL=C` work under any login shell.
  return `sh -c ${quote(`LC_ALL=C ${sudo} sh -c ${quote(inner)}`)}`
}
