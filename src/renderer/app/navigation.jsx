import { createContext, useCallback, useContext, useMemo, useState } from 'react'

const NavigationContext = createContext(null)
const HOME = { serverId: null, tab: 'overview', params: null }

export function NavigationProvider({ children }) {
  const [location, setLocation] = useState(HOME)

  const goHome = useCallback(() => setLocation(HOME), [])
  const openAi = useCallback(() => setLocation({ ...HOME, tab: 'ai' }), [])
  /** `params` lets one screen open another in a given state, such as a terminal in a folder. */
  const openServer = useCallback((serverId, tab = 'overview', params = null) => {
    setLocation({ serverId, tab, params })
  }, [])

  const value = useMemo(() => ({ location, goHome, openAi, openServer }), [location, goHome, openAi, openServer])
  return <NavigationContext value={value}>{children}</NavigationContext>
}

export const useNavigation = () => useContext(NavigationContext)
