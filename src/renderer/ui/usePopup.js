import { useEffect, useLayoutEffect, useRef } from 'react'

const GAP = 4

/** Puts `popup` below `anchor`, or above it when there is more room there. */
export function place(anchor, popup, { matchWidth = false, center = false } = {}) {
  const box = anchor.getBoundingClientRect()
  popup.style.minWidth = matchWidth ? `${box.width}px` : ''
  popup.style.maxHeight = ''
  const below = window.innerHeight - box.bottom - GAP * 2
  const above = box.top - GAP * 2
  const up = popup.offsetHeight > below && above > below
  popup.style.maxHeight = `${Math.min(280, up ? above : below)}px`
  const left = center ? box.left + (box.width - popup.offsetWidth) / 2 : box.left
  popup.style.left = `${Math.max(GAP, Math.min(left, window.innerWidth - popup.offsetWidth - GAP))}px`
  popup.style.top = `${up ? box.top - popup.offsetHeight - GAP : box.bottom + GAP}px`
}

/**
 * Shows a popover next to its anchor while `open`. It goes to the top layer, so
 * dialogs and scrolling areas do not clip it. It must be rendered inside the
 * dialog that holds the anchor, or the dialog makes it inert.
 */
export function usePopup(open, onClose) {
  const anchorRef = useRef(null)
  const popupRef = useRef(null)
  const close = useRef(onClose)

  useEffect(() => {
    close.current = onClose
  })

  // Runs on each render: filtering changes the size of the popup.
  useLayoutEffect(() => {
    const popup = popupRef.current
    if (!open || !popup) return
    if (!popup.matches(':popover-open')) popup.showPopover()
    place(anchorRef.current, popup, { matchWidth: true })
  })

  useEffect(() => {
    if (!open) return
    const outside = (event) => {
      const anchor = anchorRef.current
      const parts = [anchor, popupRef.current, ...(anchor?.labels ?? [])]
      if (!parts.some((part) => part?.contains(event.target))) close.current()
    }
    const move = (event) => {
      if (popupRef.current && !popupRef.current.contains(event.target)) {
        place(anchorRef.current, popupRef.current, { matchWidth: true })
      }
    }
    const away = () => close.current()
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('scroll', move, true)
    window.addEventListener('resize', away)
    window.addEventListener('blur', away)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('scroll', move, true)
      window.removeEventListener('resize', away)
      window.removeEventListener('blur', away)
    }
  }, [open])

  return { anchorRef, popupRef }
}
