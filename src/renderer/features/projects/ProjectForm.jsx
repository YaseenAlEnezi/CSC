import { useState } from 'react'
import { Button, Dialog, Input, Select } from '../../ui/index.js'
import { Pm2Picker } from './Pm2Picker.jsx'
import { TYPES } from './types.js'

const TYPE_OPTIONS = Object.entries(TYPES).map(([value, { label }]) => ({ value, label }))
const DATABASES = [
  { value: '', label: 'No backup' },
  { value: 'postgres', label: 'PostgreSQL' },
  { value: 'mysql', label: 'MySQL' },
]
const NEW = {
  name: '',
  folder: '',
  type: 'node',
  pm2Name: '',
  port: '',
  branch: 'main',
  build: false,
  prisma: false,
  nginx: false,
  domain: '',
  backup: null,
}

function Check({ label, ...rest }) {
  return (
    <label>
      {label} <input className="switch" type="checkbox" {...rest} />
    </label>
  )
}

/** Adds or edits one project. `onSave(project, password)` throws to keep the dialog open. */
export function ProjectForm({ serverId, project, canPersist, onSave, onClose }) {
  const [value, setValue] = useState(() => ({ ...NEW, ...project, port: project?.port ?? '' }))
  const [password, setPassword] = useState('')
  const [error, setError] = useState(null)

  const set = (key) => (event) => {
    const { target } = event
    setValue({ ...value, [key]: target.type === 'checkbox' ? target.checked : target.value })
  }
  const backup = value.backup
  const setBackup = (key) => (event) => setValue({ ...value, backup: { ...backup, [key]: event.target.value } })

  async function submit(event) {
    event.preventDefault()
    try {
      await onSave(value, password)
    } catch (failure) {
      setError(failure.message)
    }
  }

  return (
    <Dialog
      open
      title={project ? 'Edit project' : 'Add project'}
      onClose={onClose}
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="project-form">
            Save
          </Button>
        </>
      }
    >
      <form id="project-form" onSubmit={submit}>
        <div className="form-pair">
          <Input label="Name" value={value.name} onChange={set('name')} autoFocus />
          <Select label="Type" options={TYPE_OPTIONS} value={value.type} onChange={set('type')} />
        </div>
        <Input label="Folder on the server" placeholder="/var/www/app" value={value.folder} onChange={set('folder')} />
        <div className="form-pair">
          <Input label="Git branch" value={value.branch} onChange={set('branch')} />
          <Input label="Port" inputMode="numeric" value={value.port} onChange={set('port')} />
        </div>
        <Pm2Picker serverId={serverId} value={value.pm2Name} onChange={(pm2Name) => setValue((now) => ({ ...now, pm2Name }))} />
        <div className="switches">
          <Check label="Run the build script" checked={value.build} onChange={set('build')} />
          <Check label="Prisma: generate and migrate deploy" checked={value.prisma} onChange={set('prisma')} />
          <Check label="Reload Nginx after deploying" checked={value.nginx} onChange={set('nginx')} />
        </div>
        <Input label="Domain (for a new Nginx site)" value={value.domain} onChange={set('domain')} />
        <Select
          label="Database backup before deploying"
          options={DATABASES}
          value={backup?.type ?? ''}
          onChange={(event) => {
            const type = event.target.value
            setValue({ ...value, backup: type ? { database: '', user: '', host: '', folder: '', ...backup, type } : null })
          }}
        />
        {backup && (
          <>
            <div className="form-pair">
              <Input label="Database name" value={backup.database} onChange={setBackup('database')} />
              <Input label="Database user" value={backup.user} onChange={setBackup('user')} />
              <Input label="Database host (optional)" value={backup.host} onChange={setBackup('host')} />
              <Input label="Backup folder" placeholder="~/csc-backups" value={backup.folder} onChange={setBackup('folder')} />
            </div>
            <Input
              label="Database password"
              type="password"
              autoComplete="off"
              placeholder={project?.hasPassword ? 'Saved. Leave empty to keep it.' : ''}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            {!canPersist && (
              <p className="muted">
                This computer cannot store passwords safely, so it is kept only until CSC closes.
              </p>
            )}
          </>
        )}
        {error && (
          <p className="danger" role="alert">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  )
}
