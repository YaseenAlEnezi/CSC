import { useEffect, useState } from 'react'
import { Bot, House, Pencil } from 'lucide-react'
import { ConnectionControl, PromptHost } from '../features/connection/index.jsx'
import Home from '../features/home/index.jsx'
import { ApprovalHost } from '../features/mcp/ApprovalHost.jsx'
import AiAccess from '../features/mcp/index.jsx'
import { ServerList } from '../features/servers/index.jsx'
import { UpdateNotice } from '../features/update/index.jsx'
import { IconButton, Mark } from '../ui/index.js'
import { useConnection } from './connection.jsx'
import { useNavigation } from './navigation.jsx'
import { ScreenBoundary } from './ScreenBoundary.jsx'
import { useServers } from './servers.jsx'
import { TABS } from './registry.js'

export function Shell() {
  const { location, goHome, openAi, openServer } = useNavigation()
  const { servers } = useServers()
  const { statusOf } = useConnection()
  // The server dialog: null, or { server } to edit one, or { server: null } to add one.
  const [editing, setEditing] = useState(null)
  const server = servers.find((item) => item.id === location.serverId) ?? null

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <Mark /> CSC
        </div>
        <button
          type="button"
          className="sidebar-item"
          aria-current={server || location.tab === 'ai' ? undefined : 'page'}
          onClick={goHome}
        >
          <House size={16} aria-hidden /> Home
        </button>
        <button
          type="button"
          className="sidebar-item"
          aria-current={!server && location.tab === 'ai' ? 'page' : undefined}
          onClick={openAi}
        >
          <Bot size={16} aria-hidden /> AI access
        </button>
        <ServerList
          selectedId={server?.id ?? null}
          onSelect={(id) => openServer(id)}
          editing={editing}
          onEdit={setEditing}
        />
        <UpdateNotice />
      </aside>
      <main className="content" data-state={server ? statusOf(server.id).state : undefined}>
        {!server && (
          <ScreenBoundary key={location.tab === 'ai' ? 'ai' : 'home'}>
            {location.tab === 'ai' ? <AiAccess /> : <Home onAdd={() => setEditing({ server: null })} />}
          </ScreenBoundary>
        )}
        {server && (
          <header className="server-header">
            <div className="server-title">
              <h1 dir="auto">{server.name}</h1>
              <p className="server-address-line">
                {server.username}@{server.host}:{server.port}
              </p>
            </div>
            <ConnectionControl server={server}>
              <IconButton icon={Pencil} label="Edit server" onClick={() => setEditing({ server })} />
            </ConnectionControl>
          </header>
        )}
        {server && (
          <nav className="tabs" aria-label="Server sections">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                className="tab"
                data-tip={tab.label}
                aria-current={tab.id === location.tab ? 'page' : undefined}
                onClick={() => openServer(server.id, tab.id)}
              >
                <tab.icon size={15} aria-hidden /> <span>{tab.label}</span>
              </button>
            ))}
          </nav>
        )}
        <Screens servers={servers} location={location} />
      </main>
      <ApprovalHost />
      <PromptHost />
    </div>
  )
}

function Screens({ servers, location }) {
  const key = location.serverId ? `${location.serverId}/${location.tab}` : null
  const tab = TABS.find((item) => item.id === location.tab)
  const [kept, setKept] = useState([])

  useEffect(() => {
    if (key && tab?.keepAlive && !kept.includes(key)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setKept((previous) => [...previous, key])
    }
  }, [key, tab, kept])

  const mounted = key && !kept.includes(key) ? [...kept, key] : kept

  return mounted.map((entry) => {
    const [serverId, tabId] = entry.split('/')
    const server = servers.find((item) => item.id === serverId)
    const feature = TABS.find((item) => item.id === tabId)
    if (!server || !feature) return null
    const active = entry === key
    return (
      <section key={entry} className="screen" hidden={!active}>
        <ScreenBoundary>
          <feature.Component
            server={server}
            params={active ? location.params : null}
            active={active}
          />
        </ScreenBoundary>
      </section>
    )
  })
}
