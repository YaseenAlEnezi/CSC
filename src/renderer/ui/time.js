const UNITS = [
  ['year', 31_536_000],
  ['month', 2_592_000],
  ['day', 86_400],
  ['hour', 3600],
  ['minute', 60],
]
const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
const exact = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' })

export const dateTime = (value) => exact.format(new Date(value))

/** How long ago something was, such as "3 hours ago". */
export function ago(value, now = Date.now()) {
  const seconds = (now - new Date(value).getTime()) / 1000
  const [unit, size] = UNITS.find(([, length]) => seconds >= length) ?? []
  return unit ? relative.format(-Math.floor(seconds / size), unit) : 'just now'
}
