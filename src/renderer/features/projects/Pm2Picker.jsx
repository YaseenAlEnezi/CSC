import { useEffect, useState } from 'react'
import { call } from '../../app/api.js'
import { Input, StatusBadge } from '../../ui/index.js'

const split = (value) => value.split(',').map((name) => name.trim()).filter(Boolean)

/**
 * The server's PM2 processes, to tick. `value` is their names separated by commas.
 * When the list cannot be read, the names can still be typed.
 */
export function Pm2Picker({ serverId, value, onChange }) {
  const [list, setList] = useState(null)
  const [problem, setProblem] = useState(null)

  useEffect(() => {
    let gone = false
    call('pm2:list', { serverId }).then(
      (result) => {
        if (gone) return
        if (!result.running) setProblem('PM2 is not running for this user on the server.')
        else if (!result.processes.length) setProblem('PM2 has no processes for this user on the server.')
        else setList(result.processes)
      },
      (failure) => !gone && setProblem(failure.message),
    )
    return () => {
      gone = true
    }
  }, [serverId])

  if (problem) {
    return (
      <>
        <p className="muted">{problem}</p>
        <Input
          label="PM2 names, separated by commas (empty to skip the restart)"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      </>
    )
  }

  const chosen = split(value)
  // A cluster has several processes under one name.
  const running = new Map((list ?? []).map((item) => [item.name, item.status]))
  // A saved name that PM2 no longer has stays in the list, so that it can be unticked.
  const names = list ? [...new Set([...running.keys(), ...chosen])] : []
  const toggle = (name) =>
    onChange((chosen.includes(name) ? chosen.filter((each) => each !== name) : [...chosen, name]).join(', '))

  return (
    <fieldset className="check-list">
      <legend>PM2 processes to restart (none to skip)</legend>
      {!list && <p className="muted">Reading PM2…</p>}
      {names.map((name) => (
        <label key={name} className="check-card">
          <input type="checkbox" checked={chosen.includes(name)} onChange={() => toggle(name)} />
          <span dir="auto">{name}</span>
          <StatusBadge tone={running.get(name) === 'online' ? 'success' : 'danger'}>
            {running.get(name) ?? 'not in PM2'}
          </StatusBadge>
        </label>
      ))}
    </fieldset>
  )
}
