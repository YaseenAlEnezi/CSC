import { useState } from 'react'
import { Button, Dialog, Input } from '../../ui/index.js'

/** A deploy group: projects deploy in the order they were ticked. */
export function GroupForm({ group, projects, onSave, onClose }) {
  const [name, setName] = useState(group?.name ?? '')
  const [ids, setIds] = useState(group?.projectIds ?? [])
  const [error, setError] = useState(null)

  async function submit(event) {
    event.preventDefault()
    try {
      await onSave({ id: group?.id, name, projectIds: ids })
    } catch (failure) {
      setError(failure.message)
    }
  }

  return (
    <Dialog
      open
      title={group ? 'Edit group' : 'New deploy group'}
      onClose={onClose}
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="group-form">
            Save
          </Button>
        </>
      }
    >
      <form id="group-form" onSubmit={submit}>
        <Input label="Group name" value={name} onChange={(event) => setName(event.target.value)} autoFocus />
        <fieldset className="check-list">
          <legend>Tick the projects in the order they should deploy</legend>
          {projects.map((project) => {
            const order = ids.indexOf(project.id)
            return (
              <label key={project.id} className="check-card">
                <input
                  type="checkbox"
                  checked={order !== -1}
                  onChange={(event) =>
                    setIds(event.target.checked ? [...ids, project.id] : ids.filter((id) => id !== project.id))
                  }
                />
                <span dir="auto">{project.name}</span>
                {order !== -1 && <span className="order">{order + 1}</span>}
              </label>
            )
          })}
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
