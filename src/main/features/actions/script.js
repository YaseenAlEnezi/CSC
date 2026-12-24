// One script for all the steps, so that `cd` and variables carry on to the next step,
// as they do when the commands are typed in a terminal.
import { quote } from '../../ssh/quote.js'
import { fetched } from '../projects/commands.js'

/** Printed between steps. Output never holds it: the marker is random for each run. */
const reached = (marker, index) => `printf '\\001%s %s\\001' ${marker} ${index}`

/**
 * The first step that fails ends the script with its exit code. A step goes through
 * `eval`, so that an unfinished quote in it cannot swallow the steps after it.
 *
 * @param {string[]} steps
 * @param {string} marker letters, digits and dashes
 */
export function actionScript(steps, marker) {
  const body = [
    // What a terminal would have: the Node that nvm uses by default.
    '[ -s "$HOME/.nvm/nvm.sh" ] && . "$HOME/.nvm/nvm.sh" >/dev/null 2>&1',
    fetched('pnpm'),
    fetched('yarn'),
    'cd "$HOME" || exit 1',
    ...steps.flatMap((step, index) => [
      reached(marker, index),
      `printf '%s\\n' ${quote(`$ ${step}`)}`,
      `eval ${quote(step)} || exit`,
    ]),
    reached(marker, steps.length),
  ].join('\n')

  // Nothing can be typed, so a command that asks a question fails instead of waiting.
  return `exec 2>&1 </dev/null
export GIT_TERMINAL_PROMPT=0
if command -v bash >/dev/null 2>&1; then exec bash -c ${quote(body)}; fi
exec sh -c ${quote(body)}`
}

/**
 * Splits the output into text and the markers between steps, also when a marker
 * arrives in pieces.
 */
export function markerReader(marker, { onText, onStep }) {
  const start = `\x01${marker} `
  let held = ''
  const text = (value) => {
    if (value) onText(value)
  }

  return {
    push(data) {
      held += data
      for (;;) {
        const at = held.indexOf('\x01')
        if (at === -1) break
        text(held.slice(0, at))
        held = held.slice(at)
        const end = held.indexOf('\x01', 1)
        if (held.startsWith(start) && end !== -1) {
          onStep(Number(held.slice(start.length, end)))
          held = held.slice(end + 1)
          continue
        }
        const unfinished =
          end === -1 && (start.startsWith(held) || (held.startsWith(start) && /^\d*$/.test(held.slice(start.length))))
        if (unfinished) return
        // A \x01 that a command printed itself.
        text('\x01')
        held = held.slice(1)
      }
      text(held)
      held = ''
    },
    end() {
      text(held)
      held = ''
    },
  }
}
