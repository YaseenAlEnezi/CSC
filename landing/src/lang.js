import { useSyncExternalStore } from 'react'

const KEY = 'cscLang'
const listeners = new Set()

function saved() {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}

// The page's own `lang` holds the choice. Its direction changes before React renders,
// because the cables measure the new layout.
function apply(english) {
  document.documentElement.lang = english ? 'en' : 'ar'
  document.documentElement.dir = english ? 'ltr' : 'rtl'
}
const isEnglish = () => document.documentElement.lang === 'en'

if (typeof document !== 'undefined' && saved() === 'en') apply(true)

function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function toggle() {
  apply(!isEnglish())
  try {
    localStorage.setItem(KEY, document.documentElement.lang)
  } catch {
    // Private windows can refuse. The choice then lasts until the page closes.
  }
  listeners.forEach((listener) => listener())
}

/** `L(arabic, english)` picks the text of the chosen language. The prerendered HTML is Arabic. */
export function useLang() {
  const en = useSyncExternalStore(subscribe, isEnglish, () => false)
  return { en, toggle, L: (arabic, english) => (en ? english : arabic) }
}
