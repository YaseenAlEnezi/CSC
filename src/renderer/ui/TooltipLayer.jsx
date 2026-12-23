import { useEffect, useRef } from 'react'
import { place } from './usePopup.js'

/** In a wide window the tabs already show the name that their tip would repeat. */
const repeats = (element) => {
  const label = element.querySelector('span')
  return label?.textContent === element.dataset.tip && label.offsetWidth > 1
}

/** Draws the text of any `data-tip` attribute. Mounted once, for the whole app. */
export function TooltipLayer() {
  const ref = useRef(null)

  useEffect(() => {
    const tip = ref.current
    let target = null
    let timer
    const hide = () => {
      clearTimeout(timer)
      target = null
      if (tip.matches(':popover-open')) tip.hidePopover()
    }
    const show = (event) => {
      const next = event.target.closest?.('[data-tip]') ?? null
      if (next === target) return
      hide()
      if (!next) return
      target = next
      timer = setTimeout(() => {
        if (!next.isConnected || repeats(next)) return
        tip.textContent = next.dataset.tip
        tip.showPopover()
        place(next, tip, { center: true })
      }, 400)
    }
    const focus = (event) => event.target.matches(':focus-visible') && show(event)
    const listeners = {
      pointerover: show,
      focusin: focus,
      focusout: hide,
      pointerdown: hide,
      keydown: hide,
      scroll: hide,
    }
    for (const [type, listener] of Object.entries(listeners)) {
      document.addEventListener(type, listener, true)
    }
    document.documentElement.addEventListener('pointerleave', hide)
    return () => {
      hide()
      for (const [type, listener] of Object.entries(listeners)) {
        document.removeEventListener(type, listener, true)
      }
      document.documentElement.removeEventListener('pointerleave', hide)
    }
  }, [])

  return <div ref={ref} className="tooltip" role="tooltip" popover="manual" dir="auto" />
}
