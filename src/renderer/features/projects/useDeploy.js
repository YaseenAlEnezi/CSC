import { useCallback, useEffect, useRef, useState } from 'react'
import { call, subscribe } from '../../app/api.js'
import { createLineBuffer } from '../logs/lineBuffer.js'

const FLUSH_MS = 150

function apply(state, event) {
  if (event.type === 'project') {
    const project = {
      id: event.projectId,
      name: event.name,
      steps: event.steps.map((step) => ({ ...step, state: 'waiting' })),
    }
    return { ...state, projects: [...state.projects, project] }
  }
  if (event.type === 'step') {
    return {
      ...state,
      projects: state.projects.map((project) =>
        project.id !== event.projectId
          ? project
          : {
              ...project,
              steps: project.steps.map((step) => (step.id === event.step ? { ...step, state: event.state } : step)),
            },
      ),
    }
  }
  return { ...state, status: event.status, failure: event.failure }
}

/** The deploy this screen started: its steps, its output, and how it ended. */
export function useDeploy(serverId, onEnd) {
  const [run, setRun] = useState(null)
  const current = useRef(null)
  const ended = useRef(onEnd)
  useEffect(() => {
    ended.current = onEnd
  })

  useEffect(() => {
    let changed = false
    const off = subscribe('projects:event', (event) => {
      const active = current.current
      if (event.runId !== active?.state.id) return
      if (event.type === 'output') active.buffer.push(event.data, 'stdout')
      else {
        if (event.type === 'end') active.buffer.end()
        active.state = apply(active.state, event)
      }
      changed = true
      if (event.type === 'end') ended.current()
    })
    const timer = setInterval(() => {
      const active = current.current
      if (!changed || !active) return
      changed = false
      setRun({ ...active.state, lines: active.buffer.lines() })
    }, FLUSH_MS)
    return () => {
      off()
      clearInterval(timer)
    }
  }, [])

  /** `target` is `{ projectId }` or `{ groupId }`, and `title` names it. */
  const start = useCallback(
    async (target, title, options = {}) => {
      const id = crypto.randomUUID()
      const state = { id, title, target, status: 'running', failure: null, projects: [] }
      current.current = { state, buffer: createLineBuffer() }
      setRun({ ...state, lines: [] })
      try {
        await call('projects:deploy', { serverId, runId: id, ...target, ...options })
      } catch (error) {
        current.current = null
        setRun(null)
        throw error
      }
    },
    [serverId],
  )

  const cancel = useCallback(() => call('projects:cancel', { runId: current.current?.state.id }), [])
  const close = useCallback(() => {
    current.current = null
    setRun(null)
  }, [])

  return { run, start, cancel, close }
}
