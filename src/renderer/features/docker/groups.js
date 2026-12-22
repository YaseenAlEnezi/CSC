/** Containers by Compose project, in name order, with those outside Compose last. */
export function byProject(containers) {
  const groups = new Map()
  for (const container of [...containers].sort((a, b) => a.name.localeCompare(b.name))) {
    const key = container.project ?? ''
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(container)
  }
  return [...groups]
    .sort(([a], [b]) => (a === '') - (b === '') || a.localeCompare(b))
    .map(([project, items]) => ({ project: project || null, items }))
}
