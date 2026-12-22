import { useId, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { Field, aria } from './Field.jsx'
import { Listbox, optionId } from './Listbox.jsx'
import { usePopup } from './usePopup.js'

/**
 * A dropdown drawn by the app. `onChange` receives `{ target: { value } }`, as
 * a form control's handler does.
 *
 * @param {{ options: { value: string, label: string }[] } & any} props
 */
export function Select({ label, error, options, value, onChange, disabled, ...rest }) {
  const id = useId()
  const listId = `${id}-list`
  const [active, setActive] = useState(null)
  const typed = useRef({ text: '', at: 0 })
  const open = active !== null
  const { anchorRef, popupRef } = usePopup(open, () => setActive(null))
  const current = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  )

  function pick(next) {
    setActive(null)
    if (next !== value) onChange({ target: { value: next } })
  }

  /** The option that the letters typed in the last moment start. */
  function search(letter) {
    const now = Date.now()
    const text = (now - typed.current.at > 600 ? '' : typed.current.text) + letter.toLowerCase()
    typed.current = { text, at: now }
    const from = (open ? active : current) + (text.length === 1 ? 1 : 0)
    for (let step = 0; step < options.length; step += 1) {
      const index = (from + step) % options.length
      if (options[index].label.toLowerCase().startsWith(text)) return index
    }
    return -1
  }

  function onKeyDown(event) {
    const { key } = event
    const last = options.length - 1
    if (key === 'Tab') return setActive(null)
    if (key === 'Escape') {
      if (!open) return
      // Without this, Escape would close the dialog around the list too.
      event.preventDefault()
      event.stopPropagation()
      return setActive(null)
    }
    if (key === 'Enter' || (key === ' ' && Date.now() - typed.current.at > 600)) {
      event.preventDefault()
      return open ? pick(options[active].value) : setActive(current)
    }
    const moves = {
      ArrowDown: open ? Math.min(last, active + 1) : current,
      ArrowUp: open ? Math.max(0, active - 1) : current,
      Home: 0,
      End: last,
    }
    if (key in moves) {
      event.preventDefault()
      return setActive(moves[key])
    }
    if (key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault()
      const found = search(key)
      if (found !== -1) setActive(found)
    }
  }

  return (
    <Field id={id} label={label} error={error}>
      <button
        type="button"
        ref={anchorRef}
        className="control select"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? optionId(listId, active) : undefined}
        disabled={disabled}
        {...aria(id, error)}
        {...rest}
        onClick={() => setActive(open ? null : current)}
        onKeyDown={onKeyDown}
        onBlur={() => setActive(null)}
      >
        <span dir="auto">{options[current]?.label}</span>
        <ChevronDown size={14} aria-hidden />
      </button>
      {open && (
        <Listbox
          id={listId}
          ref={popupRef}
          options={options}
          active={active}
          selected={value}
          onHover={setActive}
          onPick={pick}
        />
      )}
    </Field>
  )
}
