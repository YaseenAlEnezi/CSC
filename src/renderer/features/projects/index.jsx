import { useCallback, useEffect, useState } from 'react'
import { Rocket } from 'lucide-react'
import { call } from '../../app/api.js'
import { useConnection } from '../../app/connection.jsx'
import { useNavigation } from '../../app/navigation.jsx'
import { Button, ConfirmDialog, Dialog, EmptyState, ErrorState, StatusBadge, Table, useToast } from '../../ui/index.js'
import { DeployView } from './DeployView.jsx'
import { DiscoverDialog } from './DiscoverDialog.jsx'
import { GroupForm } from './GroupForm.jsx'
import { Pm2Select } from './Pm2Select.jsx'
import { ProjectForm } from './ProjectForm.jsx'
import { useDeploy } from './useDeploy.js'
import '../docker/docker.css'
import './projects.css'

const TONES = { success: 'success', failed: 'danger', running: 'info' }
const when = (value) => new Date(value).toLocaleString()

function History({ project, entries, onClose }) {
  return (
    <Dialog
      open
      title={`Deploys of ${project.name}`}
      onClose={onClose}
      actions={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      {entries.length === 0 && <p className="muted">Not deployed from this computer yet.</p>}
      {entries.length > 0 && (
        <table className="history">
          <thead>
            <tr>
              <th scope="col">When</th>
              <th scope="col">Result</th>
              <th scope="col">Commit</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => (
              <tr key={entry.id}>
                <td>{when(entry.startedAt)}</td>
                <td>
                  <StatusBadge tone={TONES[entry.status]}>{entry.status}</StatusBadge>
                  {entry.status === 'failed' && ` at ${entry.step}`}
                </td>
                <td className="number">
                  {entry.before ?? '—'}
                  {entry.after && entry.after !== entry.before && ` → ${entry.after}`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Dialog>
  )
}

function ProjectsScreen({ server, active }) {
  const { statusOf } = useConnection()
  const { openServer } = useNavigation()
  const connected = statusOf(server.id).state === 'connected'
  const toast = useToast()
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [dialog, setDialog] = useState(null)

  const reload = useCallback(async () => {
    try {
      setData(await call('projects:list', { serverId: server.id }))
      setError(null)
    } catch (failure) {
      setError(failure)
    }
  }, [server.id])

  const deploy = useDeploy(server.id, reload)

  // The names PM2 has, with their status. `problem` says why there are none.
  const [pm2, setPm2] = useState({ processes: new Map(), problem: null })
  const readPm2 = useCallback(async () => {
    try {
      const result = await call('pm2:list', { serverId: server.id })
      setPm2({
        processes: new Map(result.processes.map((item) => [item.name, item.status])),
        problem: result.running ? null : 'PM2 is not running for this user on the server.',
      })
    } catch (failure) {
      setPm2({ processes: new Map(), problem: failure.message })
    }
  }, [server.id])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (active && connected) readPm2()
  }, [active, connected, readPm2])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (active) reload()
  }, [active, reload])

  const close = () => setDialog(null)
  const attempt = async (work) => {
    try {
      await work()
    } catch (failure) {
      if (failure.code !== 'CANCELLED') toast.error(failure.message)
    }
  }

  const run = (target, title, options) => attempt(() => deploy.start(target, title, options))

  if (deploy.run) {
    const { target, title } = deploy.run
    return (
      <>
        <DeployView
        run={deploy.run}
        onCancel={() => attempt(deploy.cancel)}
        onBack={deploy.close}
        onRetry={() => run(target, title)}
        onStash={() => setDialog({ kind: 'stash', target, title, projectId: deploy.run.failure.projectId })}
        />
        <ConfirmDialog
          open={dialog?.kind === 'stash'}
          title="Stash the changes and deploy?"
          message="The changes on the server are moved to git stash. Nothing is discarded, and CSC does not bring them back by itself."
          confirmLabel="Stash and deploy"
          serverName={server.name}
          target={dialog?.title}
          onConfirm={() => {
            close()
            run(dialog.target, dialog.title, { stash: dialog.projectId })
          }}
          onCancel={close}
        />
      </>
    )
  }
  if (!connected) {
    return <EmptyState icon={Rocket} title="Projects" message="Connect to the server to see its projects." />
  }
  if (error && !data) return <ErrorState message={error.message} onRetry={reload} />
  if (!data) return <p className="muted">Loading projects…</p>

  const columns = [
    {
      key: 'name',
      header: 'Project',
      render: (project) => (
        <>
          {project.name}
          <span className="sub">
            <bdi dir="ltr">{project.folder}</bdi>
          </span>
        </>
      ),
      searchText: (project) => `${project.name} ${project.folder}`,
    },
    { key: 'port', header: 'Port' },
    { key: 'branch', header: 'Branch' },
    {
      key: 'pm2Name',
      header: 'PM2',
      render: (project) => (
        <Pm2Select
          project={project}
          processes={pm2.processes}
          onChange={(pm2Name) =>
            attempt(async () => {
              await call('projects:save', { serverId: server.id, project: { ...project, pm2Name } })
              await reload()
            })
          }
        />
      ),
    },
    {
      key: 'last',
      header: 'Last deploy',
      searchText: () => '',
      render: (project) => {
        const last = data.history.find((entry) => entry.projectId === project.id)
        if (!last) return <span className="muted">never</span>
        return (
          <>
            <StatusBadge tone={TONES[last.status]}>{last.status}</StatusBadge>
            <span className="sub">{when(last.startedAt)}</span>
          </>
        )
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      searchText: () => '',
      render: (project) => (
        <div className="actions">
          <Button
            compact
            disabled={project.deploying}
            aria-label={`Deploy ${project.name}`}
            onClick={() => setDialog({ kind: 'deploy', target: { projectId: project.id }, title: project.name })}
          >
            Deploy
          </Button>
          <Button variant="secondary" compact onClick={() => setDialog({ kind: 'history', project })}>
            History
          </Button>
          <Button variant="secondary" compact onClick={() => setDialog({ kind: 'edit', project })}>
            Edit
          </Button>
          {project.domain && project.port && (
            <Button
              variant="quiet"
              compact
              onClick={() =>
                openServer(server.id, 'nginx', {
                  site: { name: project.domain.split(' ')[0].replace(/[^A-Za-z0-9.-]/g, '') || 'site', domain: project.domain, port: project.port },
                })
              }
            >
              Nginx site
            </Button>
          )}
          <Button
            variant="destructive"
            compact
            disabled={project.deploying}
            onClick={() => setDialog({ kind: 'delete', project })}
          >
            Remove
          </Button>
        </div>
      ),
    },
  ]

  const names = (ids) => ids.map((id) => data.projects.find((item) => item.id === id)?.name).filter(Boolean)

  return (
    <>
      <div className="resource-head">
        <h2>Projects</h2>
        <div className="toolbar">
          <Button compact onClick={() => setDialog({ kind: 'discover', source: 'PM2' })}>
            Add from PM2
          </Button>
          <Button variant="secondary" compact onClick={() => setDialog({ kind: 'discover' })}>
            Choose from server
          </Button>
          <Button variant="secondary" compact onClick={() => setDialog({ kind: 'edit' })}>
            Add by hand
          </Button>
          <Button variant="secondary" compact disabled={!data.projects.length} onClick={() => setDialog({ kind: 'group' })}>
            New group
          </Button>
        </div>
      </div>
      {pm2.problem && <p className="muted">{pm2.problem}</p>}
      {data.groups.map((group) => (
        <div key={group.id} className="toolbar">
          <strong dir="auto">{group.name}</strong>
          <span className="muted">{names(group.projectIds).join(', then ')}</span>
          <Button
            compact
            disabled={!group.projectIds.length}
            onClick={() => setDialog({ kind: 'deploy', target: { groupId: group.id }, title: group.name })}
          >
            Deploy group
          </Button>
          <Button variant="secondary" compact onClick={() => setDialog({ kind: 'group', group })}>
            Edit group
          </Button>
          <Button variant="destructive" compact onClick={() => setDialog({ kind: 'delete-group', group })}>
            Remove group
          </Button>
        </div>
      ))}
      <Table
        columns={columns}
        rows={data.projects}
        rowKey={(project) => project.id}
        searchLabel="Search projects"
        emptyMessage="No projects yet. Choose them from the server."
      />

      {dialog?.kind === 'discover' && (
        <DiscoverDialog
          serverId={server.id}
          source={dialog.source}
          saved={data.projects}
          onClose={close}
          onChanged={reload}
        />
      )}
      {dialog?.kind === 'edit' && (
        <ProjectForm
          serverId={server.id}
          project={dialog.project}
          canPersist={data.canPersist}
          onClose={close}
          onSave={async (project, password) => {
            await call('projects:save', { serverId: server.id, project, password })
            close()
            await reload()
          }}
        />
      )}
      {dialog?.kind === 'group' && (
        <GroupForm
          group={dialog.group}
          projects={data.projects}
          onClose={close}
          onSave={async (group) => {
            await call('projects:save-group', { serverId: server.id, group })
            close()
            await reload()
          }}
        />
      )}
      {dialog?.kind === 'history' && (
        <History
          project={dialog.project}
          entries={data.history.filter((entry) => entry.projectId === dialog.project.id)}
          onClose={close}
        />
      )}
      <ConfirmDialog
        open={dialog?.kind === 'deploy'}
        title="Deploy now?"
        message="This updates the running app."
        confirmLabel="Deploy"
        serverName={server.name}
        target={dialog?.title}
        onConfirm={() => {
          close()
          run(dialog.target, dialog.title)
        }}
        onCancel={close}
      />
      <ConfirmDialog
        open={dialog?.kind === 'delete' || dialog?.kind === 'delete-group'}
        title={dialog?.kind === 'delete' ? 'Remove this project from CSC?' : 'Remove this group?'}
        message="Nothing on the server is touched."
        confirmLabel="Remove"
        serverName={server.name}
        target={dialog?.project?.name ?? dialog?.group?.name}
        onConfirm={() => {
          const { project, group, kind } = dialog
          close()
          attempt(async () => {
            if (kind === 'delete') await call('projects:delete', { serverId: server.id, id: project.id })
            else await call('projects:delete-group', { serverId: server.id, id: group.id })
            await reload()
          })
        }}
        onCancel={close}
      />
    </>
  )
}

// Kept alive, so that a running deploy is still shown after looking at another screen.
export default { id: 'projects', label: 'Projects', icon: Rocket, keepAlive: true, Component: ProjectsScreen }
