import { useId } from 'react'

export function Field({ id, label, error, children }) {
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

export const aria = (id, error) => ({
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
