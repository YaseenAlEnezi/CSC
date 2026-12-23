// A deploy: named steps run one after another, and the first failure ends it.
import { randomUUID } from 'node:crypto'
import { CscError } from '../../../shared/errors.js'
import * as commands from './commands.js'
import { explain } from './explain.js'

const TAIL = 4000

export function stepsOf(project) {
  // A static site and a Compose project have no packages to install on the server itself.
  const node = project.type !== 'static' && project.type !== 'docker'
  return [
    ['check', 'Check the server'],
    project.backup && ['backup', 'Database backup'],
    ['pull', 'Git pull'],
    node && ['install', 'Install packages'],
    project.type === 'docker' && ['compose', 'Docker Compose up'],
    node && project.prisma && ['prisma', 'Prisma generate and migrate'],
    node && project.build && ['build', 'Build'],
    project.pm2Name && ['restart', 'PM2 restart'],
    project.nginx && ['nginx', 'Nginx test and reload'],
  ]
    .filter(Boolean)
    .map(([id, label]) => ({ id, label }))
}

export function createDeployer({ ssh, projects, secrets, emit }) {
  /** Projects being deployed, as `serverId/projectId`. */
  const busy = new Set()
  const runs = new Map()

  /** Runs one script and shows its output. Resolves with the last of it. */
  function step(run, script, { sudo = false } = {}) {
    return new Promise((resolve, reject) => {
      if (run.cancelled) return reject(new CscError('CANCELLED', 'Cancelled.'))
      let tail = ''
      run.handle = ssh.stream(run.serverId, script, {
        sudo,
        onData(data) {
          tail = (tail + data).slice(-TAIL)
          run.send({ type: 'output', data })
        },
        onEnd({ code, error }) {
          run.handle = null
          if (run.cancelled) reject(new CscError('CANCELLED', 'Cancelled.'))
          else if (error) reject(error)
          else if (code !== 0) reject(Object.assign(new CscError('COMMAND_FAILED', `Exit code ${code}.`), { tail }))
          else resolve(tail)
        },
      })
    })
  }

  async function read(run, script) {
    const { code, stdout } = await ssh.exec(run.serverId, script)
    if (code !== 0) {
      throw new CscError('COMMAND_FAILED', stdout.trim().slice(0, 300) || 'The project folder could not be read.')
    }
    return stdout.trim()
  }

  async function packages(run, project) {
    const [tool, root] = (await read(run, commands.manager(project))).split('\n')
    return { tool, root }
  }

  async function backup(run, project) {
    const password = await secrets.getSecret(run.serverId, `db:${project.id}`)
    if (password === null) return step(run, commands.dump(project, null))
    const made = await ssh.exec(run.serverId, commands.writePrivate, {
      input: commands.credentials(project.backup, password),
    })
    if (made.code !== 0) throw new CscError('COMMAND_FAILED', 'Could not make a private file for the password.')
    try {
      await step(run, commands.dump(project, made.stdout))
    } finally {
      // The script removes it too. This covers a script that never started.
      await ssh.exec(run.serverId, commands.remove(made.stdout)).catch(() => {})
    }
  }

  /** Runs a step, and once more in another way when its output shows that this helps. */
  async function retrying(run, script, problem, note, other) {
    try {
      await step(run, script)
    } catch (error) {
      if (!problem.test(error.tail ?? '')) throw error
      run.send({ type: 'output', data: `\n${note}\n` })
      await step(run, other)
    }
  }

  const actions = {
    check: (run, project) => step(run, commands.check(project)),
    backup,
    async pull(run, project, entry, options) {
      entry.before = await read(run, commands.commit(project))
      // The id of the one project whose changes the person agreed to stash.
      if (options.stash === project.id) await step(run, commands.stash(project))
      try {
        await step(run, commands.pull(project))
      } catch (error) {
        if (commands.LOCAL_CHANGES.test(error.tail ?? '')) error.localChanges = true
        throw error
      }
      entry.after = await read(run, commands.commit(project))
    },
    async install(run, project) {
      const found = await packages(run, project)
      const script = commands.install(project, found)
      if (found.tool !== 'npm') return step(run, script)
      await retrying(
        run,
        script,
        /ERESOLVE/,
        'The packages disagree about versions. Installing again with --legacy-peer-deps.',
        commands.install(project, found, ' --legacy-peer-deps'),
      )
    },
    prisma: async (run, project) => step(run, commands.prisma(project, await packages(run, project))),
    async build(run, project) {
      const found = await packages(run, project)
      await retrying(
        run,
        commands.build(project, found),
        /heap out of memory/,
        'Node ran out of memory. Building again with more.',
        commands.build(project, found, { moreMemory: true }),
      )
    },
    compose: (run, project) => step(run, commands.compose(project)),
    restart: (run, project) => step(run, commands.restart(project)),
    nginx: (run) => step(run, commands.reloadNginx, { sudo: true }),
  }

  /** Returns whether the project deployed. */
  async function one(run, project, options) {
    const entry = {
      id: randomUUID(),
      serverId: run.serverId,
      projectId: project.id,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      status: 'running',
      step: null,
      before: null,
      after: null,
    }
    const steps = stepsOf(project)
    run.send({ type: 'project', projectId: project.id, name: project.name, steps })
    await projects.record(entry)

    let failure = null
    for (const { id } of steps) {
      entry.step = id
      run.send({ type: 'step', projectId: project.id, step: id, state: 'running' })
      try {
        await actions[id](run, project, entry, options)
      } catch (error) {
        failure = error
        const cause = error.code === 'COMMAND_FAILED' && explain(error.tail ?? '')
        if (cause) failure = Object.assign(new CscError(error.code, cause), { localChanges: error.localChanges })
      }
      run.send({ type: 'step', projectId: project.id, step: id, state: failure ? 'failed' : 'done' })
      if (failure) break
    }

    entry.finishedAt = new Date().toISOString()
    entry.status = !failure ? 'success' : failure.code === 'CANCELLED' ? 'cancelled' : 'failed'
    if (!failure) entry.step = null
    await projects.record(entry)
    if (failure) {
      if (!(failure instanceof CscError)) console.error('[deploy]', failure)
      run.failure = {
        projectId: project.id,
        step: entry.step,
        message: failure instanceof CscError ? failure.message : 'Something went wrong. See the app log.',
        localChanges: Boolean(failure.localChanges),
      }
    }
    return !failure
  }

  async function finish(run, list, keys, options) {
    let ok = true
    try {
      for (const project of list) {
        ok = await one(run, project, options)
        if (!ok) break
      }
    } catch (error) {
      console.error('[deploy]', error)
      ok = false
      run.failure ??= { message: 'The deploy could not be recorded. See the app log.' }
    } finally {
      keys.forEach((key) => busy.delete(key))
      runs.delete(run.id)
      run.send({ type: 'end', status: ok ? 'success' : run.cancelled ? 'cancelled' : 'failed', failure: run.failure })
    }
  }

  return {
    /** Starts in the background. Progress arrives as `projects:event`. */
    start(serverId, runId, list, options = {}) {
      if (typeof runId !== 'string' || !/^[\w-]{1,64}$/.test(runId) || runs.has(runId)) {
        throw new CscError('INVALID_INPUT', 'Bad deploy id.')
      }
      const keys = list.map((project) => `${serverId}/${project.id}`)
      const taken = list.find((_, index) => busy.has(keys[index]))
      if (taken) throw new CscError('COMMAND_FAILED', `${taken.name} is already being deployed.`)
      keys.forEach((key) => busy.add(key))
      const run = {
        id: runId,
        serverId,
        cancelled: false,
        handle: null,
        failure: null,
        send: (event) => emit('projects:event', { runId, serverId, ...event }),
      }
      runs.set(runId, run)
      run.done = finish(run, list, keys, options)
    },
    cancel(runId) {
      const run = runs.get(runId)
      if (!run) return
      run.cancelled = true
      run.handle?.stop()
    },
    isBusy: (serverId, projectId) => busy.has(`${serverId}/${projectId}`),
    wait: (runId) => runs.get(runId)?.done,
  }
}
