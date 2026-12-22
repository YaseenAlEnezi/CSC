import { NEARLY_FULL, percent } from './format.js'

/** A bar for a share of something, with the number beside it. */
export function Meter({ label, value }) {
  return (
    <div className="meter">
      <div
        className="meter-track"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(value)}
      >
        <div
          className={value >= NEARLY_FULL ? 'meter-fill meter-full' : 'meter-fill'}
          style={{ width: `${Math.min(100, value)}%` }}
        />
      </div>
      <span className="meter-value">{percent(value)}</span>
    </div>
  )
}

/**
 * A small trend line. `max` fixes the top of the scale; without it the largest value does.
 *
 * @param {{ values: number[], max?: number }} props
 */
export function Trend({ values, max }) {
  const top = max ?? Math.max(1, ...values)
  const step = 100 / Math.max(1, values.length - 1)
  const points = values
    .map((value, index) => `${(index * step).toFixed(2)},${(29 - (value / top) * 28).toFixed(2)}`)
    .join(' ')
  return (
    <svg className="trend" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden>
      <polyline points={points} />
    </svg>
  )
}
