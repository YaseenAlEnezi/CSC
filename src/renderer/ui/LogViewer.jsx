import { useEffect, useRef, useState } from 'react'
import { Copy } from 'lucide-react'
import { Button } from './Button.jsx'
import { SearchInput } from './SearchInput.jsx'
import { useToast } from './useToast.js'

const ERROR = /\b(error|fatal|panic|crit(ical)?|emerg|alert|exception|failed|failure)\b/i
const WARN = /\bwarn(ing)?\b/i
const levelOf = (line) => (ERROR.test(line) ? 'error' : WARN.test(line) ? 'warn' : undefined)

/**
 * A basic log view: filter, follow and copy. Only the newest `maxLines` are drawn.
 * @param {{ lines: string[], maxLines?: number, label?: string, children?: any }} props `children` starts the toolbar
 */
export function LogViewer({ lines, maxLines = 5000, label = 'Log', children }) {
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
    <div className="log panel">
      <div className="toolbar">
        {children}
        <SearchInput label="Filter" value={query} onChange={setQuery} />
        <span className="spring" />
        <label className="switch-label">
          <input
            className="switch"
            type="checkbox"
            checked={follow}
            onChange={(event) => setFollow(event.target.checked)}
          />
          Follow
        </label>
        <Button variant="secondary" compact onClick={copy}>
          <Copy size={13} aria-hidden /> Copy
        </Button>
      </div>
      <div ref={box} className="log-lines" role="log" aria-label={label} tabIndex={0}>
        {visible.map((line, index) => (
          <div key={index} className={levelOf(line)} dir="auto">
            {line || ' '}
          </div>
        ))}
      </div>
    </div>
  )
}
