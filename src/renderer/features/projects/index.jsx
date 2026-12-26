import { useCallback, useEffect, useState } from 'react'
import { FolderPlus, FolderSearch, Globe, History as HistoryIcon, Layers, Pencil, Plus, Rocket, Trash2 } from 'lucide-react'
import { call, subscribe } from '../../app/api.js'
import { useConnection } from '../../app/connection.jsx'
import { useNavigation } from '../../app/navigation.jsx'
import {
  ago,
  Button,
  ConfirmDialog,
  dateTime,
  Dialog,
  ErrorState,
  IconButton,
  Loading,
  StatusBadge,
  Table,
  useToast,
} from '../../ui/index.js'
import { Offline } from '../connection/index.jsx'
import { DeployView } from './DeployView.jsx'
import { DiscoverDialog } from './DiscoverDialog.jsx'
import { GroupForm } from './GroupForm.jsx'
import { Pm2Select } from './Pm2Select.jsx'
import { ProjectForm } from './ProjectForm.jsx'
import { ProjectName } from './ProjectName.jsx'
import { useDeploy } from './useDeploy.js'
import '../docker/docker.css'
import './projects.css'

const TONES = { success: 'success', failed: 'danger', running: 'info' }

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
                <td>{dateTime(entry.startedAt)}</td>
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

  // A deploy started by an AI shows here too, though its output is under AI access.
  useEffect(
    () =>
      subscribe('projects:event', (event) => {
        if (event.serverId === server.id && (event.type === 'project' || event.type === 'end')) reload()
      }),
    [server.id, reload],
  )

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
    return <Offline server={server} icon={Rocket} title="Projects" message="Connect to the server to see its projects." />
  }
  if (error && !data) return <ErrorState message={error.message} onRetry={reload} />
  if (!data) return <Loading label="Loading projects…" />

  const home = server.username === 'root' ? '/root' : `/home/${server.username}`
  const columns = [
    {
      key: 'name',
      header: 'Project',
      render: (project) => <ProjectName project={project} home={home} />,
      searchText: (project) => `${project.name} ${project.folder}`,
    },
    { key: 'port', header: 'Port', render: (project) => <span className="number">{project.port || '–'}</span> },
    { key: 'branch', header: 'Branch', render: (project) => <span className="mono">{project.branch}</span> },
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
        if (!last) return <span className="muted">Never</span>
        return (
          <>
            <StatusBadge tone={TONES[last.status]}>{last.status}</StatusBadge>
            <span className="sub nowrap" data-tip={dateTime(last.startedAt)}>
              {ago(last.startedAt)}
            </span>
          </>
        )
      },
    },
    {
      key: 'actions',
      header: '',
      end: true,
      searchText: () => '',
      render: (project) => (
        <div className="actions">
          <Button
            variant="soft"
            compact
            disabled={project.deploying}
            aria-label={`Deploy ${project.name}`}
            onClick={() => setDialog({ kind: 'deploy', target: { projectId: project.id }, title: project.name })}
          >
            <Rocket size={14} aria-hidden /> Deploy
          </Button>
          {project.domain && (project.port || project.type === 'static' || project.type === 'vite') && (
            <IconButton
              icon={Globe}
              label="Nginx site"
              target={project.name}
              onClick={() =>
                openServer(server.id, 'nginx', {
                  site: {
                    name: project.domain.split(' ')[0].replace(/[^A-Za-z0-9.-]/g, '') || 'site',
                    domain: project.domain,
                    port: project.port,
                    // Without a port there is no app to pass to: the files are served. Vite builds into dist.
                    ...(!project.port && {
                      folder: project.type === 'vite' ? `${project.folder}/dist` : project.folder,
                      spa: project.type === 'vite',
                    }),
                  },
                })
              }
            />
          )}
          <IconButton
            icon={HistoryIcon}
            label="History"
            target={project.name}
            onClick={() => setDialog({ kind: 'history', project })}
          />
          <IconButton
            icon={Pencil}
            label="Edit"
            target={project.name}
            onClick={() => setDialog({ kind: 'edit', project })}
          />
          <IconButton
            icon={Trash2}
            label="Remove"
            target={project.name}
            variant="destructive"
            disabled={project.deploying}
            onClick={() => setDialog({ kind: 'delete', project })}
          />
        </div>
      ),
    },
  ]

  const names = (ids) => ids.map((id) => data.projects.find((item) => item.id === id)?.name).filter(Boolean)

  return (
    <>
      {data.groups.length > 0 && (
        <div className="groups">
          {data.groups.map((group) => (
            <div key={group.id} className="panel group">
              <div>
                <span className="title" dir="auto">
                  {group.name}
                </span>
                <span className="sub">{names(group.projectIds).join(', then ')}</span>
              </div>
              <Button
                variant="soft"
                compact
                aria-label={`Deploy group ${group.name}`}
                disabled={!group.projectIds.length}
                onClick={() => setDialog({ kind: 'deploy', target: { groupId: group.id }, title: group.name })}
              >
                <Rocket size={14} aria-hidden /> Deploy all
              </Button>
              <IconButton
                icon={Pencil}
                label="Edit group"
                target={group.name}
                onClick={() => setDialog({ kind: 'group', group })}
              />
              <IconButton
                icon={Trash2}
                label="Remove group"
                target={group.name}
                variant="destructive"
                onClick={() => setDialog({ kind: 'delete-group', group })}
              />
            </div>
          ))}
        </div>
      )}
      <Table
        title="Projects"
        columns={columns}
        rows={data.projects}
        rowKey={(project) => project.id}
        searchLabel="Search projects"
        emptyMessage="No projects yet. Add them from PM2, or find them on the server."
        note={pm2.problem}
      >
        <Button compact onClick={() => setDialog({ kind: 'discover', source: 'PM2' })}>
          <Plus size={14} aria-hidden /> Add from PM2
        </Button>
        <Button variant="secondary" compact onClick={() => setDialog({ kind: 'discover' })}>
          <FolderSearch size={14} aria-hidden /> Choose from server
        </Button>
        <IconButton icon={FolderPlus} label="Add by hand" onClick={() => setDialog({ kind: 'edit' })} />
        <IconButton
          icon={Layers}
          label="New group"
          disabled={!data.projects.length}
          onClick={() => setDialog({ kind: 'group' })}
        />
      </Table>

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
        variant="primary"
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
