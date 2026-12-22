// Terminal colour and cursor codes, which a plain text view cannot show.
// eslint-disable-next-line no-control-regex
const ANSI = /\u001b(\[[0-9;?]*[ -/]*[@-~]|\][^\u0007]*\u0007|.)/g

/**
 * Adds a chunk of output to the lines. `partial` keeps the unfinished end of
 * each source, so that stdout and stderr do not join in the middle of a line.
 */
export function addChunk(lines, partial, { data, source }, max = 5000) {
  const parts = ((partial[source] ?? '') + data).split('\n')
  partial[source] = parts.pop()
  for (const part of parts) lines.push(part.replace(/\r$/, '').replace(ANSI, ''))
  if (lines.length > max) lines.splice(0, lines.length - max)
}
