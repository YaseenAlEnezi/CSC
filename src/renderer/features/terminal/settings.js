import { useEffect, useSyncExternalStore } from 'react'
import { call } from '../../app/api.js'

// One theme and font size for the terminals of every server.
let current = { theme: 'shellix', fontSize: 13 }
let loaded = false
const listeners = new Set()

function set(next) {
  current = next
  listeners.forEach((listener) => listener())
}

function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function saveSettings(change) {
  set({ ...current, ...change })
  return call('terminal:save-settings', current)
}

export function useTerminalSettings() {
  useEffect(() => {
    if (loaded) return
    loaded = true
    call('terminal:settings').then(set, () => {
      loaded = false
    })
  }, [])
  return useSyncExternalStore(subscribe, () => current)
}
