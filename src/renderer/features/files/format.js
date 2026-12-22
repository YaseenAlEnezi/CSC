export function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`
}

export const joinPath = (directory, name) => `${directory === '/' ? '' : directory}/${name}`

export const parentPath = (path) => path.slice(0, path.lastIndexOf('/')) || '/'

/** Each folder on the way to `path`, starting at the root. */
export function breadcrumbs(path) {
  const crumbs = [{ label: '/', path: '/' }]
  for (const name of path.split('/').filter(Boolean)) {
    crumbs.push({ label: name, path: joinPath(crumbs.at(-1).path, name) })
  }
  return crumbs
}
