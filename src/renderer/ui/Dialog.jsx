import { useEffect, useId, useRef } from 'react'
import { Button } from './Button.jsx'

/** A modal built on <dialog>, which handles focus and the Escape key. */
export function Dialog({ open, title, onClose, children, actions, className = '' }) {
  const ref = useRef(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = ref.current
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  return (
    <dialog
      ref={ref}
      className={`dialog ${className}`}
      aria-labelledby={titleId}
      onCancel={(event) => {
        // React passes a nested dialog's Escape up to this one.
        if (event.target !== event.currentTarget) return
        event.preventDefault()
        onClose()
      }}
    >
      {open && (
        <>
          <h2 id={titleId}>{title}</h2>
          <div className="dialog-body">{children}</div>
          <div className="dialog-actions">{actions}</div>
        </>
      )}
    </dialog>
  )
}

/**
 * Names the server and the target, as every destructive action must. `variant` is the
 * look of the confirm button, for questions about something that destroys nothing.
 */
export function ConfirmDialog({
  open,
  title,
  serverName,
  target,
  message,
  confirmLabel,
  variant = 'destructive',
  onConfirm,
  onCancel,
}) {
  return (
    <Dialog
      open={open}
      title={title}
      onClose={onCancel}
      actions={
        <>
          <Button variant="secondary" onClick={onCancel} autoFocus>
            Cancel
          </Button>
          <Button variant={variant} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      {message && <p>{message}</p>}
      <dl className="facts">
        <dt>Server</dt>
        <dd dir="auto">{serverName}</dd>
        <dt>Target</dt>
        <dd dir="auto">{target}</dd>
      </dl>
    </Dialog>
  )
}
