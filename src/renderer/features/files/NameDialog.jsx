import { useState } from 'react'
import { Button, Dialog, Input } from '../../ui/index.js'

/** Asks for one value, such as a name. `onSubmit` throws to keep the dialog open. */
export function NameDialog({ title, label, initial = '', confirmLabel, message, onSubmit, onClose }) {
  const [value, setValue] = useState(initial)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  async function submit(event) {
    event?.preventDefault()
    if (!value || busy) return
    setBusy(true)
    try {
      await onSubmit(value)
      onClose()
    } catch (problem) {
      setError(problem.message)
      setBusy(false)
    }
  }

  return (
    <Dialog
      open
      title={title}
      onClose={onClose}
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!value || busy}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      {message && (
        <p className="muted files-path" dir="auto">
          {message}
        </p>
      )}
      <form onSubmit={submit}>
        <Input
          label={label}
          value={value}
          error={error}
          autoFocus
          onChange={(event) => setValue(event.target.value)}
        />
      </form>
    </Dialog>
  )
}
