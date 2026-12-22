const UNITS = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB']

/** Powers of 1024, like `free -h` and `df -h`. */
export function bytes(value) {
  let number = value
  let unit = 0
  while (number >= 1024 && unit < UNITS.length - 1) {
    number /= 1024
    unit += 1
  }
  return `${number.toFixed(unit === 0 || number >= 100 ? 0 : 1)} ${UNITS[unit]}`
}

export const percent = (value) => `${Math.round(value)}%`

export function duration(seconds) {
  const days = Math.floor(seconds / 86_400)
  const hours = Math.floor((seconds % 86_400) / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  if (days > 0) return `${days}d ${hours}h`
  if (hours > 0) return `${hours}h ${minutes}m`
  return `${minutes}m`
}

export const NEARLY_FULL = 90

/** What to warn about on a server, as short sentences. */
export function warnings({ memory, disks }) {
  const found = disks
    .filter((disk) => disk.percent >= NEARLY_FULL)
    .map((disk) => `Disk ${disk.mount} is ${percent(disk.percent)} full.`)
  if (memory.percent >= NEARLY_FULL) found.unshift(`Memory is ${percent(memory.percent)} used.`)
  return found
}
