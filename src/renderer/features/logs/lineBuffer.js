export const MAX_LINES = 5000
const MAX_LINE_LENGTH = 8000
// Colour and cursor codes, which a log view cannot draw.
// eslint-disable-next-line no-control-regex
const ANSI = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\))/g

const clean = (line) => line.replace(ANSI, '').replace(/\r$/, '')

/**
 * Turns chunks of text into lines and keeps the newest `maxLines`. Each source
 * has its own unfinished line, so that stderr cannot split a line of stdout.
 */
export function createLineBuffer(maxLines = MAX_LINES) {
  let lines = []
  const partial = new Map()
  const trim = () => {
    if (lines.length > maxLines) lines = lines.slice(-maxLines)
  }

  return {
    push(text, source = 'stdout') {
      const parts = ((partial.get(source) ?? '') + text).split('\n')
      let rest = parts.pop()
      for (const part of parts) lines.push(clean(part).slice(0, MAX_LINE_LENGTH))
      // Output with no line breaks must not grow without end.
      while (rest.length > MAX_LINE_LENGTH) {
        lines.push(clean(rest.slice(0, MAX_LINE_LENGTH)))
        rest = rest.slice(MAX_LINE_LENGTH)
      }
      partial.set(source, rest)
      trim()
    },
    /** Completes the unfinished lines, when nothing more will come. */
    end() {
      for (const rest of partial.values()) if (rest) lines.push(clean(rest))
      partial.clear()
      trim()
    },
    lines: () => lines.slice(),
  }
}
