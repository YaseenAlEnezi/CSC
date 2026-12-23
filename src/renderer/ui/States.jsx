import { TriangleAlert } from 'lucide-react'
import { Button } from './Button.jsx'

/** Stands in for a list or a panel while it is first read. */
export function Loading({ label }) {
  return (
    <div className="loading" role="status">
      <span className="visually-hidden">{label}</span>
      <i />
      <i />
      <i />
    </div>
  )
}

export function EmptyState({ icon: Icon, title, message, children }) {
  return (
    <div className="state">
      {Icon && (
        <span className="glyph">
          <Icon size={24} aria-hidden />
        </span>
      )}
      <h2>{title}</h2>
      {message && <p className="muted">{message}</p>}
      {children}
    </div>
  )
}

export function ErrorState({ title = 'Something went wrong', message, onRetry }) {
  return (
    <div className="state" role="alert">
      <span className="glyph glyph-danger">
        <TriangleAlert size={24} aria-hidden />
      </span>
      <h2>{title}</h2>
      <p className="muted" dir="auto">
        {message}
      </p>
      {onRetry && (
        <Button variant="secondary" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  )
}
