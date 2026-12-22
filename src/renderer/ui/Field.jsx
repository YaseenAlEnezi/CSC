import { useId } from 'react'

function Field({ id, label, error, children }) {
  return (
    <div className="field">
      {label && <label htmlFor={id}>{label}</label>}
      {children}
      {error && (
        <p id={`${id}-error`} className="danger">
          {error}
        </p>
      )}
    </div>
  )
}

const aria = (id, error) => ({
  id,
  'aria-invalid': error ? true : undefined,
  'aria-describedby': error ? `${id}-error` : undefined,
})

export function Input({ label, error, ...rest }) {
  const id = useId()
  return (
    <Field id={id} label={label} error={error}>
      <input className="control" dir="auto" spellCheck={false} {...aria(id, error)} {...rest} />
    </Field>
  )
}

/** @param {{ options: { value: string, label: string }[] } & any} props */
export function Select({ label, error, options, ...rest }) {
  const id = useId()
  return (
    <Field id={id} label={label} error={error}>
      <select className="control" {...aria(id, error)} {...rest}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </Field>
  )
}
