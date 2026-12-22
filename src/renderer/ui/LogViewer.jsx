import { useEffect, useRef, useState } from 'react'
import { Button } from './Button.jsx'
import { useToast } from './useToast.js'

/**
 * A basic log view: filter, follow and copy. Only the newest `maxLines` are drawn.
 * @param {{ lines: string[], maxLines?: number, label?: string }} props
 */
export function LogViewer({ lines, maxLines = 5000, label = 'Log' }) {
  const [query, setQuery] = useState('')
  const [follow, setFollow] = useState(true)
  const box = useRef(null)
  const toast = useToast()

  const needle = query.toLowerCase()
  const recent = lines.slice(-maxLines)
  const visible = needle ? recent.filter((line) => line.toLowerCase().includes(needle)) : recent

  useEffect(() => {
    if (follow) box.current.scrollTop = box.current.scrollHeight
  }, [follow, lines, query])

  async function copy() {
    try {
      await navigator.clipboard.writeText(visible.join('\n'))
      toast.success('Copied.')
    } catch {
      toast.error('Could not copy to the clipboard.')
    }
  }

  return (
    <div className="log">
      <div className="toolbar">
        <input
          type="search"
          className="control"
          dir="auto"
          placeholder="Filter"
          aria-label="Filter log"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <label className="row">
          <input
            type="checkbox"
            checked={follow}
            onChange={(event) => setFollow(event.target.checked)}
          />
          Follow
        </label>
        <Button variant="secondary" compact onClick={copy}>
          Copy
        </Button>
      </div>
      <div ref={box} className="log-lines" role="log" aria-label={label} tabIndex={0}>
        {visible.map((line, index) => (
          <div key={index} dir="auto">
            {line || ' '}
          </div>
        ))}
      </div>
    </div>
  )
}
