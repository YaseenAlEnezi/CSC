import { useEffect, useRef, useState } from 'react'
import { NEARLY_FULL, percent } from './format.js'

const meter = (label, value) => ({
  role: 'meter',
  'aria-label': label,
  'aria-valuemin': 0,
  'aria-valuemax': 100,
  'aria-valuenow': Math.round(value),
})

/** A bar for a share of something, with the number beside it. */
export function Meter({ label, value, text = percent(value) }) {
  return (
    <div className="meter">
      <div className="meter-track" {...meter(label, Math.min(100, value))}>
        <div
          className={value >= NEARLY_FULL ? 'meter-fill meter-full' : 'meter-fill'}
          style={{ width: `${Math.min(100, value)}%` }}
        />
      </div>
      <span className="meter-value">{text}</span>
    </div>
  )
}

/** A gauge for a share of something. Without a value it is drawn at rest. */
export function Ring({ name, value }) {
  const known = value !== undefined
  return (
    <div className="ring" data-full={value >= NEARLY_FULL || undefined}>
      <div className="ring-dial" {...(known ? meter(`${name} used`, value) : { 'aria-hidden': true })}>
        <svg viewBox="0 0 64 64" aria-hidden>
          <circle cx="32" cy="32" r="28" pathLength="100" />
          {known && (
            <circle
              className="ring-fill"
              cx="32"
              cy="32"
              r="28"
              pathLength="100"
              style={{ strokeDasharray: `${Math.max(0.5, Math.min(100, value) * 0.75)} 100` }}
            />
          )}
        </svg>
        <span>{known ? Math.round(value) : '–'}</span>
      </div>
      <span className="clip" dir="auto">
        {name}
      </span>
    </div>
  )
}

// The time axis grows with the readings, between these two lengths.
const SHORTEST_MS = 30_000
const LONGEST_MS = 5 * 60_000
const HEIGHT = 84
const TOP = 10

const seconds = (ms) => (ms < 1500 ? 'now' : `${Math.round(ms / 1000)} s ago`)

/**
 * Recent readings as filled lines that move left as time passes. Pointing at the
 * chart shows the values at that moment. `max` fixes the top of the scale; without
 * it the largest value does.
 *
 * @param {{ points: any[], series: { key: string, name: string, tone?: 'out' }[],
 *   format: (value: number) => string, max?: number }} props
 */
export function Trend({ points, series, format, max }) {
  const box = useRef(null)
  const [width, setWidth] = useState(0)
  const [pointer, setPointer] = useState(null)

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(box.current)
    return () => observer.disconnect()
  }, [])

  const last = points.at(-1)?.at ?? 0
  const span = Math.min(LONGEST_MS, Math.max(SHORTEST_MS, last - (points[0]?.at ?? last)))
  const top = max ?? Math.max(1, ...points.flatMap((point) => series.map(({ key }) => point[key])))
  const x = (point) => width - 5 - ((last - point.at) / span) * (width - 5)
  const y = (value) => HEIGHT - 1 - (value / top) * (HEIGHT - 1 - TOP)

  const lineOf = (key) =>
    points
      .map((point, index) => {
        const to = `${x(point).toFixed(1)} ${y(point[key]).toFixed(1)}`
        if (index === 0) return `M${to}`
        const before = points[index - 1]
        const middle = ((x(before) + x(point)) / 2).toFixed(1)
        return `C${middle} ${y(before[key]).toFixed(1)} ${middle} ${y(point[key]).toFixed(1)} ${to}`
      })
      .join('')

  const near =
    pointer === null || !points.length
      ? null
      : points.reduce((best, point) => (Math.abs(x(point) - pointer) < Math.abs(x(best) - pointer) ? point : best))
  const marked = near ?? points.at(-1)

  return (
    <div
      ref={box}
      className="trend"
      onPointerMove={(event) => setPointer(event.clientX - box.current.getBoundingClientRect().left)}
      onPointerLeave={() => setPointer(null)}
    >
      {width > 0 && marked && (
        <svg width={width} height={HEIGHT} aria-hidden>
          {near && <line x1={x(near)} x2={x(near)} y1={0} y2={HEIGHT} />}
          {series.map(({ key, tone }) => {
            const line = lineOf(key)
            return (
              <g key={key} className={tone && `trend-${tone}`}>
                {points.length > 1 && (
                  <>
                    <path className="trend-area" d={`${line}V${HEIGHT}H${x(points[0]).toFixed(1)}Z`} />
                    <path className="trend-line" d={line} />
                  </>
                )}
                <circle cx={x(marked)} cy={y(marked[key])} r="4" />
              </g>
            )
          })}
        </svg>
      )}
      {near && (
        <span className="trend-tip" style={{ left: Math.max(48, Math.min(width - 48, x(near))) }}>
          {series.map(({ key }) => format(near[key])).join(' · ')}
          <small>{seconds(last - near.at)}</small>
        </span>
      )}
    </div>
  )
}
