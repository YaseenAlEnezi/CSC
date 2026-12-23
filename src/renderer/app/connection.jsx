import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { call, subscribe } from './api.js'
import { forgetAnswers } from './cache.js'

const ConnectionContext = createContext(null)
const DISCONNECTED = { state: 'disconnected', error: null }

export function ConnectionProvider({ children }) {
  const [statuses, setStatuses] = useState({})

  useEffect(
    () =>
      subscribe('ssh:status', ({ serverId, state, error }) => {
        if (state !== 'connected') forgetAnswers(serverId)
        setStatuses((previous) => ({ ...previous, [serverId]: { state, error } }))
      }),
    [],
  )

  const statusOf = useCallback((serverId) => statuses[serverId] ?? DISCONNECTED, [statuses])
  const connect = useCallback((serverId) => call('ssh:connect', { serverId }), [])
  const disconnect = useCallback((serverId) => call('ssh:disconnect', { serverId }), [])

  const value = useMemo(
    () => ({ statusOf, connect, disconnect }),
    [statusOf, connect, disconnect],
  )
  return <ConnectionContext value={value}>{children}</ConnectionContext>
}

export const useConnection = () => useContext(ConnectionContext)
