const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** The lines shown after an import from the SSH config file. */
export function importSummary(result) {
  const lines = [`Added ${count(result.added, 'server')}.`]
  if (result.duplicates) lines.push(`${result.duplicates} already saved.`)
  if (result.skippedProxy) {
    lines.push(
      `Skipped ${count(result.skippedProxy, 'host')} that need a jump host or proxy command.`,
    )
  }
  if (result.skippedWildcard) {
    lines.push(`Skipped ${count(result.skippedWildcard, 'wildcard pattern')}.`)
  }
  if (result.skippedInvalid) {
    lines.push(`Skipped ${count(result.skippedInvalid, 'host')} with settings CSC cannot use.`)
  }
  if (result.includes) lines.push('Files named by Include lines were not read.')
  return lines
}
