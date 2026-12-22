import { useEffect, useRef, useState } from 'react'
import { Minus, Plus, SquareTerminal, X } from 'lucide-react'
import { useConnection } from '../../app/connection.jsx'
import { Button, EmptyState, useToast } from '../../ui/index.js'
import { saveSettings, useTerminalSettings } from './settings.js'
import { TerminalView } from './TerminalView.jsx'
import { THEMES, themeById } from './themes.js'
import './terminal.css'

/**
 * Other screens open a terminal in a folder with
 * `openServer(server.id, 'terminal', { cwd })`.
 */
function TerminalScreen({ server, params, active }) {
  const { statusOf, connect } = useConnection()
  const toast = useToast()
  const settings = useTerminalSettings()
  const connected = statusOf(server.id).state === 'connected'
  const [{ tabs, selected }, setState] = useState({ tabs: [], selected: null })
  const count = useRef(0)
  const handled = useRef(null)
  const started = useRef(false)

  function add(cwd) {
    count.current += 1
    const tab = { id: count.current, cwd, title: '' }
    setState((state) => ({ tabs: [...state.tabs, tab], selected: tab.id }))
  }

  function close(id) {
    setState((state) => {
      const at = state.tabs.findIndex((tab) => tab.id === id)
      const rest = state.tabs.filter((tab) => tab.id !== id)
      const next = state.selected === id ? rest[Math.min(at, rest.length - 1)]?.id : state.selected
      return { tabs: rest, selected: next ?? null }
    })
  }

  const rename = (id, title) =>
    setState((state) => ({
      ...state,
      tabs: state.tabs.map((tab) => (tab.id === id ? { ...tab, title } : tab)),
    }))

  // The first visit opens a terminal, and so does each request for a folder.
  useEffect(() => {
    if (!active || !connected) return
    const asked = params?.cwd && handled.current !== params
    if (asked) handled.current = params
    if (asked || !started.current) {
      started.current = true
      add(asked ? params.cwd : undefined)
    }
  }, [active, connected, params])

  const change = (next) => saveSettings(next).catch((error) => toast.error(error.message))

  if (!tabs.length) {
    return (
      <EmptyState
        icon={SquareTerminal}
        title="Terminal"
        message={connected ? 'No terminal is open.' : 'Connect to the server to open a terminal.'}
      >
        <Button
          onClick={() => {
            if (connected) return add()
            connect(server.id).catch((error) => {
              if (error.code !== 'CANCELLED') toast.error(error.message)
            })
          }}
        >
          {connected ? 'New terminal' : 'Open a terminal'}
        </Button>
      </EmptyState>
    )
  }

  return (
    <div className="terminals">
      <div className="terminal-bar">
        <h2 className="visually-hidden">Terminal</h2>
        <div className="terminal-tabs" role="tablist" aria-label="Terminals">
          {tabs.map((tab) => (
            <div key={tab.id} className="terminal-tab" data-selected={tab.id === selected || undefined}>
              <button
                type="button"
                role="tab"
                aria-selected={tab.id === selected}
                onClick={() => setState((state) => ({ ...state, selected: tab.id }))}
              >
                <span dir="auto">{tab.title || `Terminal ${tab.id}`}</span>
              </button>
              <button type="button" aria-label={`Close terminal ${tab.id}`} onClick={() => close(tab.id)}>
                <X size={13} aria-hidden />
              </button>
            </div>
          ))}
        </div>
        <Button variant="quiet" compact onClick={() => add()} disabled={!connected} aria-label="New terminal">
          <Plus size={15} aria-hidden />
        </Button>
        <div className="terminal-settings">
          <select
            className="control"
            aria-label="Terminal theme"
            value={themeById(settings.theme).id}
            onChange={(event) => change({ theme: event.target.value })}
          >
            {THEMES.map((theme) => (
              <option key={theme.id} value={theme.id}>
                {theme.name}
              </option>
            ))}
          </select>
          <Button
            variant="quiet"
            compact
            aria-label="Smaller text"
            disabled={settings.fontSize <= 9}
            onClick={() => change({ fontSize: settings.fontSize - 1 })}
          >
            <Minus size={14} aria-hidden />
          </Button>
          <span className="muted">{settings.fontSize}</span>
          <Button
            variant="quiet"
            compact
            aria-label="Larger text"
            disabled={settings.fontSize >= 28}
            onClick={() => change({ fontSize: settings.fontSize + 1 })}
          >
            <Plus size={14} aria-hidden />
          </Button>
        </div>
      </div>
      {tabs.map((tab) => (
        <TerminalView
          key={tab.id}
          serverId={server.id}
          cwd={tab.cwd}
          visible={active && tab.id === selected}
          settings={settings}
          onTitle={(title) => rename(tab.id, title)}
        />
      ))}
    </div>
  )
}

export default { id: 'terminal', label: 'Terminal', icon: SquareTerminal, keepAlive: true, Component: TerminalScreen }
