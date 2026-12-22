import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { call } from './api.js'

const ServersContext = createContext(null)

export function ServersProvider({ children }) {
  const [state, setState] = useState({ servers: [], loading: true, error: null })

  const reload = useCallback(async () => {
    try {
      const servers = await call('servers:list')
      setState({ servers, loading: false, error: null })
    } catch (error) {
      setState((previous) => ({ ...previous, loading: false, error }))
    }
  }, [])

  useEffect(() => {
    reload()
  }, [reload])

  const value = useMemo(() => ({ ...state, reload }), [state, reload])
  return <ServersContext value={value}>{children}</ServersContext>
}

export const useServers = () => useContext(ServersContext)
