import { useCallback, useEffect, useState } from 'react'
import { call } from '../../app/api.js'
import { Button, Dialog, ErrorState, Loading, SearchInput, StatusBadge } from '../../ui/index.js'
import { ProjectName } from './ProjectName.jsx'
import { TYPES } from './types.js'

const LABELS = { pm2Name: 'PM2', port: 'port', domain: 'domain' }

const describe = (project) =>
  [
    TYPES[project.type]?.label,
    project.port && `port ${project.port}`,
    project.domain,
    project.pm2Name && `PM2: ${project.pm2Name}`,
  ]
    .filter(Boolean)
    .join(' · ')

/** A saved project is offered again only when there is something to fill in. */
const choosable = (project) => !project.savedId || Object.keys(project.missing).length > 0

/** The projects that are on the server, to tick and add. With `source`, only those found there. */
export function DiscoverDialog({ serverId, source, saved, onClose, onChanged }) {
  const [found, setFound] = useState(null)
  const [error, setError] = useState(null)
  const [chosen, setChosen] = useState(() => new Set())
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(false)
  const [failures, setFailures] = useState([])

  const look = useCallback(async () => {
    setError(null)
    setFound(null)
    setChosen(new Set())
    try {
      setFound(await call('projects:discover', { serverId }))
    } catch (failure) {
      setError(failure.message)
    }
  }, [serverId])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    look()
  }, [look])

  const toggle = (folder) => {
    const next = new Set(chosen)
    if (!next.delete(folder)) next.add(folder)
    setChosen(next)
  }

  async function work(task) {
    setBusy(true)
    const failed = []
    await task(failed)
    await onChanged()
    setBusy(false)
    setFailures(failed)
    if (!failed.length) onClose()
  }

  const add = () =>
    work(async (failed) => {
      for (const project of found.projects.filter((each) => chosen.has(each.folder))) {
        const existing = saved.find((item) => item.id === project.savedId)
        const { name, folder, type, pm2Name, port, domain, branch, build, prisma } = project
        const fields = existing
          ? { ...existing, ...project.missing }
          : { name, folder, type, pm2Name, port, domain, branch, build, prisma }
        try {
          await call('projects:save', { serverId, project: fields })
        } catch (failure) {
          failed.push(`${name}: ${failure.message}`)
        }
      }
    })

  const importFile = () =>
    work(async (failed) => {
      try {
        const result = await call('projects:import', { serverId })
        failed.push(...result.invalid)
      } catch (failure) {
        failed.push(failure.message)
      }
    })

  const wanted = search.trim().toLowerCase()
  const offered = (found?.projects ?? []).filter((project) => !source || project.sources.includes(source))
  const shown = offered.filter((project) =>
    `${project.name} ${project.folder} ${describe(project)}`.toLowerCase().includes(wanted),
  )

  return (
    <Dialog
      open
      className="discover"
      title={source === 'PM2' ? 'Projects from PM2' : 'Projects on this server'}
      onClose={onClose}
      actions={
        <>
          {found?.vpsPilot && !source && (
            <Button variant="quiet" disabled={busy} onClick={importFile}>
              Import from vps-pilot
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button disabled={busy || !chosen.size} onClick={add}>
            {busy ? 'Adding…' : `Add ${chosen.size || ''}`}
          </Button>
        </>
      }
    >
      {!found && !error && <Loading label="Looking on the server…" />}
      {error && <ErrorState message={error} onRetry={look} />}
      {found && (
        <>
          {found.notes.map((note) => (
            <p key={note} className="muted">
              {note}
            </p>
          ))}
          {offered.length === 0 && (
            <p className="muted">
              {source === 'PM2'
                ? 'PM2 has no projects for this user on the server.'
                : 'No projects were found. You can add one by hand.'}
            </p>
          )}
          {source === 'PM2' && found.unplaced.length > 0 && (
            <p className="muted">
              No folder was found for: <bdi dir="ltr">{found.unplaced.join(', ')}</bdi>. Add these by hand.
            </p>
          )}
          {offered.length > 0 && (
            <div className="found-tools">
              <SearchInput label="Search" value={search} onChange={setSearch} />
              <Button
                variant="quiet"
                compact
                onClick={() => setChosen(new Set([...chosen, ...shown.filter(choosable).map((each) => each.folder)]))}
              >
                Select all
              </Button>
            </div>
          )}
          <ul className="found">
            {shown.map((project) => (
              <li key={project.folder}>
                <label>
                  <input
                    type="checkbox"
                    disabled={!choosable(project)}
                    checked={chosen.has(project.folder)}
                    onChange={() => toggle(project.folder)}
                  />
                  <ProjectName project={project} home={found.home}>
                    <span className="sub">
                      {describe(project)} · found in {project.sources.join(', ')}
                    </span>
                    {project.savedId && (
                      <span className="sub">
                        {choosable(project)
                          ? `Already added. Tick to fill in: ${Object.keys(project.missing).map((key) => LABELS[key]).join(', ')}`
                          : 'Already added'}
                      </span>
                    )}
                  </ProjectName>
                  {project.running && (
                    <>
                      <span className="spring" />
                      <StatusBadge tone="success">running</StatusBadge>
                    </>
                  )}
                </label>
              </li>
            ))}
          </ul>
        </>
      )}
      {failures.map((message) => (
        <p key={message} className="danger" role="alert">
          {message}
        </p>
      ))}
    </Dialog>
  )
}
