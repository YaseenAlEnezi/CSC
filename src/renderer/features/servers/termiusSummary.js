const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** The lines shown after an import from Termius. */
export function termiusSummary(result) {
  const lines = [`Added ${count(result.added, 'server')}.`]
  if (result.withPassword) lines.push(`${result.withPassword} with a saved password.`)
  if (result.withKey) lines.push(`${count(result.withKey, 'key')} brought across.`)
  if (result.duplicates) lines.push(`${result.duplicates} already in CSC.`)
  if (result.skipped) lines.push(`Skipped ${count(result.skipped, 'host')} CSC cannot use.`)
  return lines
}
