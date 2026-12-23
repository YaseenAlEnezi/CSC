import { useEffect, useRef, useState } from 'react'
import { useLang } from './lang.js'

/** From the 3D scene, down the margins past every `.band`, to the hub in the footer. */
function route(page, from, to, en) {
  const box = page.getBoundingClientRect()
  const bands = [...page.querySelectorAll('.band')]
  const margin = bands[0].querySelector('.wrap').getBoundingClientRect().left - box.left
  const inset = margin < 40 ? 10 : Math.min(margin / 2, 64)
  const start = from.getBoundingClientRect()
  let x = start.left + start.width / 2 - box.left
  let d = `M${x} -4`
  bands.forEach((band, index) => {
    const y = band.getBoundingClientRect().top - box.top
    const right = (index % 2 === 0) !== en
    const next = right ? box.width - inset : inset
    const above = index ? 84 : 0
    const end = y + (index ? 84 : 110)
    const middle = (y - above + end) / 2
    d += `L${x} ${y - above}C${x} ${middle + 20} ${next} ${middle - 20} ${next} ${end}`
    x = next
  })
  const hub = to.getBoundingClientRect()
  const hubX = hub.left + hub.width / 2 - box.left
  const hubY = hub.top - box.top
  return `${d}L${x} ${hubY - 190}C${x} ${hubY - 60} ${hubX} ${hubY - 150} ${hubX} ${hubY}`
}

/** The cable that runs down the page and lights up as far as the visitor has scrolled. */
export function PageCable({ pageRef, fromRef, toRef }) {
  const { en } = useLang()
  const litRef = useRef(null)
  const [path, setPath] = useState('')

  useEffect(() => {
    let live = true
    const draw = () => live && setPath(route(pageRef.current, fromRef.current, toRef.current, en))
    // It also calls once at the start.
    const observer = new ResizeObserver(draw)
    observer.observe(pageRef.current)
    document.fonts?.ready.then(draw)
    return () => {
      live = false
      observer.disconnect()
    }
  }, [en, pageRef, fromRef, toRef])

  useEffect(() => {
    // Written straight to the page: rendering on every scroll event would be wasteful.
    function light() {
      const box = pageRef.current.getBoundingClientRect()
      const done = (innerHeight * 0.72 - box.top) / (box.height - innerHeight * 0.28 - 20)
      const part = Math.max(0, Math.min(1, done))
      litRef.current.style.strokeDashoffset = 1 - part
      toRef.current.classList.toggle('lit', part > 0.985)
    }
    light()
    addEventListener('scroll', light, { passive: true })
    return () => removeEventListener('scroll', light)
  }, [path, pageRef, toRef])

  return (
    <svg id="run" aria-hidden="true">
      <path d={path} stroke="#3d3852" strokeWidth="14" />
      <path d={path} stroke="#0a0911" strokeWidth="11" />
      <path d={path} stroke="#3a3556" strokeWidth="4" />
      <path d={path} stroke="#7fe0bf" strokeWidth="4" ref={litRef} pathLength="1" strokeDasharray="1 1" style={{ strokeDashoffset: 1 }} />
    </svg>
  )
}
