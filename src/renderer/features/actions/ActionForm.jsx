import { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react'
import { Button, Dialog, IconButton, Input } from '../../ui/index.js'

/** A new action, or an edit of `action`. Pasting several lines makes one step per line. */
export function ActionForm({ action, onSave, onClose }) {
  const [name, setName] = useState(action?.name ?? '')
  // Each row keeps its own id, so that moving rows keeps the text with its input.
  const nextId = useRef(0)
  const row = (text) => ({ id: (nextId.current += 1), text })
  const [steps, setSteps] = useState(() => (action?.steps ?? ['']).map((text, id) => ({ id: -id, text })))
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)
  const inputs = useRef(new Map())
  const [focus, setFocus] = useState(null)

  useEffect(() => {
    if (focus !== null) inputs.current.get(focus)?.focus()
  }, [focus])

  const change = (index, text) => setSteps(steps.map((step, at) => (at === index ? { ...step, text } : step)))

  function insert(index, texts, replace = 0) {
    const added = texts.map(row)
    setSteps([...steps.slice(0, index), ...added, ...steps.slice(index + replace)])
    setFocus(added.at(-1).id)
  }

  function move(index, by) {
    const next = [...steps]
    ;[next[index], next[index + by]] = [next[index + by], next[index]]
    setSteps(next)
  }

  function paste(event, index) {
    const lines = event.clipboardData.getData('text').split(/\r?\n/).filter((line) => line.trim())
    if (lines.length < 2) return
    event.preventDefault()
    const { value, selectionStart, selectionEnd } = event.target
    lines[0] = value.slice(0, selectionStart) + lines[0]
    lines[lines.length - 1] += value.slice(selectionEnd)
    insert(index, lines.map((line) => line.trim()), 1)
  }

  async function submit(event) {
    event.preventDefault()
    setSaving(true)
    try {
      await onSave({ id: action?.id, name, steps: steps.map((step) => step.text) })
    } catch (failure) {
      setError(failure.message)
      setSaving(false)
    }
  }

  return (
    <Dialog
      open
      className="action-form"
      title={action?.id ? 'Edit action' : 'New quick action'}
      onClose={onClose}
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="action-form" disabled={saving}>
            Save
          </Button>
        </>
      }
    >
      <form id="action-form" onSubmit={submit}>
        <Input
          label="Name"
          value={name}
          placeholder="Update hassa_delivery"
          autoFocus
          onChange={(event) => setName(event.target.value)}
        />
        <fieldset className="step-list">
          <legend>Commands, run from top to bottom. It stops at the first one that fails.</legend>
          {steps.map((step, index) => (
            <div className="step-row" key={step.id}>
              <span className="order">{index + 1}</span>
              <input
                className="control mono"
                dir="ltr"
                spellCheck={false}
                aria-label={`Command ${index + 1}`}
                placeholder={index === 0 ? 'cd my-project' : ''}
                ref={(element) => {
                  if (element) inputs.current.set(step.id, element)
                  else inputs.current.delete(step.id)
                }}
                value={step.text}
                onChange={(event) => change(index, event.target.value)}
                onPaste={(event) => paste(event, index)}
                onKeyDown={(event) => {
                  // Enter goes on to a new command, as in a terminal.
                  if (event.key !== 'Enter') return
                  event.preventDefault()
                  insert(index + 1, [''])
                }}
              />
              <IconButton icon={ArrowUp} label="Move up" disabled={index === 0} onClick={() => move(index, -1)} />
              <IconButton
                icon={ArrowDown}
                label="Move down"
                disabled={index === steps.length - 1}
                onClick={() => move(index, 1)}
              />
              <IconButton
                icon={X}
                label="Remove command"
                variant="destructive"
                disabled={steps.length === 1}
                onClick={() => setSteps(steps.filter((_, at) => at !== index))}
              />
            </div>
          ))}
          <Button variant="secondary" compact onClick={() => insert(steps.length, [''])}>
            <Plus size={14} aria-hidden /> Add command
          </Button>
        </fieldset>
        {error && (
          <p className="danger" role="alert">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  )
}
