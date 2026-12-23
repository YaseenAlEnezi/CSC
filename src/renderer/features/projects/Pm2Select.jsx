import { useId, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { Listbox, optionId } from '../../ui/Listbox.jsx'
import { usePopup } from '../../ui/usePopup.js'

const split = (value) => value.split(',').map((name) => name.trim()).filter(Boolean)

/**
 * The PM2 processes of one project, chosen in the list of projects. `processes`
 * maps each name PM2 has to its status. `onChange` saves the names and resolves
 * when the project has been read again.
 */
export function Pm2Select({ project, processes, onChange }) {
  const listId = useId()
  const [active, setActive] = useState(null)
  // What was just ticked, shown until the saved project says the same.
  const [pending, setPending] = useState(null)
  const open = active !== null
  const { anchorRef, popupRef } = usePopup(open, () => setActive(null))
  const chosen = split(pending ?? project.pm2Name)
  // A saved name that PM2 no longer has stays in the list, so that it can be unticked.
  const options = [...new Set([...processes.keys(), ...chosen])].map((name) => ({
    value: name,
    label: processes.has(name) ? `${name} (${processes.get(name)})` : `${name} (not in PM2)`,
  }))

  async function pick(name) {
    const next = (chosen.includes(name) ? chosen.filter((each) => each !== name) : [...chosen, name]).join(', ')
    setPending(next)
    await onChange(next)
    setPending((latest) => (latest === next ? null : latest))
  }

  function onKeyDown(event) {
    const { key } = event
    if (key === 'Tab') return setActive(null)
    if (key === 'Escape') return open && setActive(null)
    if (key === 'Enter' || key === ' ') {
      event.preventDefault()
      return open ? pick(options[active].value) : setActive(0)
    }
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      event.preventDefault()
      const step = key === 'ArrowDown' ? 1 : -1
      setActive(open ? Math.max(0, Math.min(options.length - 1, active + step)) : 0)
    }
  }

  return (
    <>
      <button
        type="button"
        ref={anchorRef}
        className="control select pm2-select"
        role="combobox"
        aria-label={`PM2 processes of ${project.name}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? optionId(listId, active) : undefined}
        disabled={project.deploying || !options.length}
        onClick={() => setActive(open ? null : 0)}
        onKeyDown={onKeyDown}
        onBlur={() => setActive(null)}
      >
        <span dir="auto">{chosen.join(', ') || 'Choose…'}</span>
        <ChevronDown size={14} aria-hidden />
      </button>
      {open && (
        <Listbox
          id={listId}
          ref={popupRef}
          options={options}
          active={active}
          selected={chosen}
          onHover={setActive}
          onPick={pick}
        />
      )}
    </>
  )
}
