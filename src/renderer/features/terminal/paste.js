/** Ends a bracketed paste early, so that the rest would run as typed input. */
// eslint-disable-next-line no-control-regex
const PASTE_MARKS = /\x1b\[20[01]~/g

export function cleanPaste(text) {
  let clean = text
  // Removing one mark can join the pieces of another.
  while (clean !== (clean = clean.replace(PASTE_MARKS, '')));
  return clean
}

/** How many lines a paste has. A final line break counts, since it runs the line. */
export const lineCount = (text) => text.split(/\r\n|\r|\n/).length

export const needsConfirm = (text) => /[\r\n]/.test(text)

/** Which clipboard key was pressed, away from macOS, where the menu handles Cmd. */
export function clipboardKey(event, isMac) {
  if (isMac || !event.ctrlKey || !event.shiftKey || event.altKey || event.metaKey) return null
  if (event.code === 'KeyC') return 'copy'
  if (event.code === 'KeyV') return 'paste'
  return null
}

// Runs of Arabic words, with the spaces and punctuation between them.
const ARABIC = '\\u0590-\\u08ff\\ufb1d-\\ufdff\\ufe70-\\ufefc'
const RUN = new RegExp(`[${ARABIC}](?:[ .,:\\-_0-9\\u060c]*[${ARABIC}])*`, 'g')

/** Ranges of right-to-left text in a line, for xterm to draw each in one piece. */
export function rtlRanges(text) {
  return Array.from(text.matchAll(RUN), (match) => [match.index, match.index + match[0].length])
}
