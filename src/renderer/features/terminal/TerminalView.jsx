import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
// Arabic with letters as wide as a terminal cell, so that words neither drift nor spread.
import '@fontsource/cascadia-mono/arabic-400.css'
import '@fontsource/cascadia-mono/arabic-700.css'
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { call, subscribe } from '../../app/api.js'
import { useConnection } from '../../app/connection.jsx'
import { Button, Dialog, useToast } from '../../ui/index.js'
import { cleanPaste, clipboardKey, lineCount, needsConfirm, rtlRanges } from './paste.js'
import { themeById } from './themes.js'

const isMac = navigator.platform.startsWith('Mac')

/**
 * One terminal tab. It stays mounted while other tabs and screens are shown.
 *
 * @param {{ serverId: string, cwd?: string, visible: boolean,
 *   settings: { theme: string, fontSize: number }, onTitle: (title: string) => void }} props
 */
export function TerminalView({ serverId, cwd, visible, settings, onTitle }) {
  const host = useRef(null)
  const api = useRef(null)
  const toast = useToast()
  const { statusOf, connect } = useConnection()
  const [ended, setEnded] = useState(null)
  const [pasting, setPasting] = useState(null)
  const [link, setLink] = useState(null)

  const report = useEffectEvent((error) => toast.error(error.message))
  const rename = useEffectEvent((title) => onTitle(title))

  useEffect(() => {
    const openLink = (url) => call('terminal:open-link', { url }).catch(report)
    const term = new Terminal({
      // Needed for the character joiner below.
      allowProposedApi: true,
      cursorBlink: true,
      scrollback: 10_000,
      fontFamily: "'IBM Plex Mono', 'Cascadia Mono', ui-monospace, monospace",
      // Links written by programs can hide their address, so it is shown first.
      linkHandler: { activate: (_event, url) => setLink(url) },
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.loadAddon(new WebLinksAddon((_event, url) => openLink(url)))
    term.open(host.current)
    // Arabic letters join only when a word is drawn as one piece of text.
    term.registerCharacterJoiner(rtlRanges)

    let terminalId = null
    const send = (channel, payload) => {
      if (terminalId) call(channel, { serverId, terminalId, ...payload }).catch(report)
    }

    /** Starts a shell in this terminal, below what is already there. */
    async function start(folder) {
      if (terminalId) return
      const id = crypto.randomUUID()
      terminalId = id
      setEnded(null)
      try {
        await call('terminal:open', {
          serverId,
          terminalId: id,
          cols: term.cols,
          rows: term.rows,
          cwd: folder,
        })
        // A resize made while the shell was opening was dropped.
        send('terminal:resize', { cols: term.cols, rows: term.rows })
      } catch (error) {
        if (terminalId !== id) return
        terminalId = null
        setEnded(error.message)
      }
    }

    const paste = (text) => {
      const clean = cleanPaste(text)
      if (!clean || !terminalId) return
      if (needsConfirm(clean)) setPasting(clean)
      else term.paste(clean)
    }

    term.attachCustomKeyEventHandler((event) => {
      const action = clipboardKey(event, isMac)
      if (!action) return true
      event.preventDefault()
      if (event.type !== 'keydown') return false
      if (action === 'copy') {
        if (term.hasSelection()) call('terminal:copy', { text: term.getSelection() }).catch(report)
      } else {
        call('terminal:paste').then(paste, report)
      }
      return false
    })
    // Cmd+V, Shift+Insert and middle click arrive here, and must be asked about too.
    const onPaste = (event) => {
      event.preventDefault()
      event.stopPropagation()
      paste(event.clipboardData.getData('text/plain'))
    }
    const element = host.current
    element.addEventListener('paste', onPaste, true)

    term.onData((data) => send('terminal:write', { data }))
    term.onBinary((data) => send('terminal:write', { data, binary: true }))
    term.onResize(({ cols, rows }) => send('terminal:resize', { cols, rows }))
    term.onTitleChange((title) => rename(title))

    const offData = subscribe('terminal:data', (message) => {
      if (message.terminalId !== terminalId) return
      const { data } = message
      // Told once drawn, so that the server is held back when drawing is slow.
      term.write(data, () => send('terminal:ack', { chars: data.length }))
    })
    const offExit = subscribe('terminal:exit', (message) => {
      if (message.terminalId !== terminalId) return
      terminalId = null
      setEnded(
        message.lost
          ? 'The connection was lost.'
          : `The session ended${message.code > 0 ? ` with code ${message.code}` : ''}.`,
      )
    })

    // A hidden terminal has no size, and keeps the one it had.
    const resize = () => {
      if (element.clientWidth && element.clientHeight) fit.fit()
    }
    const observer = new ResizeObserver(resize)
    observer.observe(element)
    resize()

    api.current = { term, start, resize, paste: (text) => term.paste(text) }
    // Cells are measured again once the fonts have loaded, as they decide the size.
    let disposed = false
    Promise.all([
      document.fonts.load("13px 'IBM Plex Mono'"),
      document.fonts.load("13px 'Cascadia Mono'", 'م'),
    ]).finally(() => {
      if (disposed) return
      term.options.fontFamily = `${term.options.fontFamily}, monospace`
      resize()
      start(cwd)
    })

    return () => {
      disposed = true
      send('terminal:close')
      terminalId = null
      offData()
      offExit()
      observer.disconnect()
      element.removeEventListener('paste', onPaste, true)
      api.current = null
      term.dispose()
    }
  }, [serverId, cwd])

  useEffect(() => {
    const { term, resize } = api.current
    term.options.theme = themeById(settings.theme).colors
    term.options.fontSize = settings.fontSize
    resize()
  }, [settings])

  // Also after a change of theme or size, so that typing goes on in the terminal.
  useEffect(() => {
    if (visible) api.current.term.focus()
  }, [visible, settings])

  async function reconnect() {
    try {
      if (statusOf(serverId).state !== 'connected') await connect(serverId)
      api.current?.term.write('\r\n')
      await api.current?.start(cwd)
      api.current?.term.focus()
    } catch (error) {
      if (error.code !== 'CANCELLED') toast.error(error.message)
    }
  }

  const answerPaste = (accepted) => {
    if (accepted) api.current.paste(pasting)
    setPasting(null)
    // The dialog gives focus back after it closes.
    setTimeout(() => api.current?.term.focus())
  }

  return (
    <div className="terminal-view" hidden={!visible}>
      <div
        className="terminal-surface"
        style={{ background: themeById(settings.theme).colors.background }}
      >
        <div className="terminal-host" ref={host} />
      </div>
      {ended && (
        <div className="terminal-ended" role="status">
          <span dir="auto">{ended}</span>
          <Button compact onClick={reconnect}>
            Reconnect
          </Button>
        </div>
      )}
      <Dialog
        open={pasting !== null}
        title={`Paste ${lineCount(pasting ?? '')} lines?`}
        onClose={() => answerPaste(false)}
        actions={
          <>
            <Button variant="secondary" onClick={() => answerPaste(false)}>
              Cancel
            </Button>
            <Button onClick={() => answerPaste(true)} autoFocus>
              Paste
            </Button>
          </>
        }
      >
        <p className="muted">Each line may run as a command as soon as it is pasted.</p>
        <pre className="terminal-preview" dir="auto">
          {pasting?.slice(0, 2000)}
        </pre>
      </Dialog>
      <Dialog
        open={link !== null}
        title="Open this link?"
        onClose={() => setLink(null)}
        actions={
          <>
            <Button variant="secondary" onClick={() => setLink(null)} autoFocus>
              Cancel
            </Button>
            <Button
              onClick={() => {
                call('terminal:open-link', { url: link }).catch((error) => toast.error(error.message))
                setLink(null)
              }}
            >
              Open
            </Button>
          </>
        }
      >
        <p className="fingerprint">{link}</p>
      </Dialog>
    </div>
  )
}
