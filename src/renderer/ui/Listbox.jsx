import { useEffect } from 'react'
import { Check } from 'lucide-react'

export const optionId = (listId, index) => `${listId}-${index}`

/** The open list of a Select or a Combobox. Focus stays on the control that owns it. */
export function Listbox({ id, ref, options, active, selected, onHover, onPick }) {
  useEffect(() => {
    document.getElementById(optionId(id, active))?.scrollIntoView({ block: 'nearest' })
  }, [id, active])

  // An array means that several options can be chosen.
  const multiple = Array.isArray(selected)
  const isSelected = (value) => (multiple ? selected.includes(value) : value === selected)
  return (
    <ul
      id={id}
      ref={ref}
      className="listbox"
      role="listbox"
      aria-multiselectable={multiple || undefined}
      popover="manual"
      // Keeps focus on the control while the list is clicked or scrolled.
      onMouseDown={(event) => event.preventDefault()}
    >
      {options.map((option, index) => (
        <li
          key={option.value}
          id={optionId(id, index)}
          role="option"
          aria-selected={isSelected(option.value)}
          data-active={index === active || undefined}
          dir="auto"
          onPointerMove={() => onHover(index)}
          onClick={(event) => {
            // Inside a label, the click would also reach the control.
            event.preventDefault()
            onPick(option.value)
          }}
        >
          <span>{option.label}</span>
          {isSelected(option.value) && <Check size={14} aria-hidden />}
        </li>
      ))}
    </ul>
  )
}
