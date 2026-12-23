import { useEffect, useState } from 'react'

export const prefersStill = () => matchMedia('(prefers-reduced-motion:reduce)').matches

/** The latest GitHub release, or null until GitHub answers (and when it does not). */
export function useLatestRelease() {
  const [release, setRelease] = useState(null)
  useEffect(() => {
    const stop = new AbortController()
    fetch('https://api.github.com/repos/YaseenAlEnezi/CSC/releases/latest', { signal: stop.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then(setRelease)
      .catch(() => {})
    return () => stop.abort()
  }, [])
  return release
}

/** Whether the element is on the screen, to stop timers nobody sees. */
export function useOnScreen(ref) {
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const observer = new IntersectionObserver((entries) => setSeen(entries.at(-1).isIntersecting))
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [ref])
  return seen
}
