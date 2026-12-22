import { useId, useState } from 'react'
import { Field, aria } from './Field.jsx'
import { Listbox, optionId } from './Listbox.jsx'
import { usePopup } from './usePopup.js'

/**
 * A text box with suggestions drawn by the app. Any text may be typed.
 *
 * @param {{ suggestions: string[] } & any} props
 */
export function Combobox({ label, error, suggestions, value, onChange, ...rest }) {
  const id = useId()
  const listId = `${id}-list`
  const [expanded, setExpanded] = useState(false)
  const [active, setActive] = useState(-1)
  // A value that is already a suggestion shows the others too.
  const query = suggestions.includes(value) ? '' : value.trim().toLowerCase()
  const options = suggestions
    .filter((item) => item.toLowerCase().includes(query))
    .slice(0, 100)
    .map((item) => ({ value: item, label: item }))
  const open = expanded && options.length > 0
  const { anchorRef, popupRef } = usePopup(open, () => setExpanded(false))

  const show = () => {
    setExpanded(true)
    setActive(-1)
  }

  function pick(next) {
    setExpanded(false)
    onChange({ target: { value: next } })
  }

  function onKeyDown(event) {
    const { key } = event
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      event.preventDefault()
      if (!open) return show()
      const step = key === 'ArrowDown' ? 1 : -1
      const from = active === -1 && step === -1 ? 0 : active
      setActive((from + step + options.length) % options.length)
    } else if (key === 'Enter' && open && options[active]) {
      event.preventDefault()
      pick(options[active].value)
    } else if (key === 'Escape' && open) {
      event.preventDefault()
      event.stopPropagation()
      setExpanded(false)
    }
  }

  return (
    <Field id={id} label={label} error={error}>
      <input
        ref={anchorRef}
        className="control"
        dir="auto"
        spellCheck={false}
        autoComplete="off"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && options[active] ? optionId(listId, active) : undefined}
        {...aria(id, error)}
        {...rest}
        value={value}
        onChange={(event) => {
          show()
          onChange(event)
        }}
        onClick={show}
        onKeyDown={onKeyDown}
        onBlur={() => setExpanded(false)}
      />
      {open && (
        <Listbox
          id={listId}
          ref={popupRef}
          options={options}
          active={active}
          onHover={setActive}
          onPick={pick}
        />
      )}
    </Field>
  )
}
