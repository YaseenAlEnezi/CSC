import { useLayoutEffect, useRef, useState } from 'react'

const round = (value) => Math.round(value * 10) / 10

/**
 * Draws a cable from the hub to the top of every server's card, and again when the
 * layout changes. Cards are found by their `data-server` attribute.
 *
 * @param {string} ids the servers, as one string that changes when they do
 * @returns {{ mapRef: any, hubRef: any, cables: { id: string, path: string }[] }}
 */
export function useCables(ids) {
  const mapRef = useRef(null)
  const hubRef = useRef(null)
  const [cables, setCables] = useState([])

  useLayoutEffect(() => {
    const map = mapRef.current
    const draw = () => {
      const origin = map.getBoundingClientRect()
      const hub = hubRef.current.getBoundingClientRect()
      const x = round(hub.left + hub.width / 2 - origin.left)
      const y = round(hub.bottom - origin.top)
      const ends = [...map.querySelectorAll('[data-server]')].map((card) => {
        const box = card.getBoundingClientRect()
        return { id: card.dataset.server, x: round(box.left + box.width / 2 - origin.left), y: round(box.top - origin.top) }
      })
      const first = Math.min(...ends.map((end) => end.y))
      const bend = round((first - y) * 0.62)
      // A card in a lower row is reached behind the ones above it.
      setCables(
        ends.map((end) => ({
          id: end.id,
          path: `M${x} ${y}C${x} ${y + bend} ${end.x} ${first - bend} ${end.x} ${first}V${end.y}`,
        })),
      )
    }
    const observer = new ResizeObserver(draw)
    observer.observe(map)
    map.querySelectorAll('[data-server]').forEach((card) => observer.observe(card))
    return () => observer.disconnect()
  }, [ids])

  return { mapRef, hubRef, cables }
}
