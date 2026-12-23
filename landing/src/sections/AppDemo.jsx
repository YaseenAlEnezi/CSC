import { useEffect, useRef, useState } from 'react'
import { Mark } from '../Mark.jsx'
import { prefersStill, useOnScreen } from '../hooks.js'
import { useLang } from '../lang.js'
import { commands, disks, projects as startProjects, servers, tables, tabs } from './demo-data.jsx'

const DEPLOY_MS = 2600

function State({ dot, text }) {
  return (
    <span className="st">
      <i className={`dot ${dot}`} />
      {text}
    </span>
  )
}

function Panel({ title, first, children }) {
  return (
    <div className="box" style={first && { margin: 0 }}>
      <h3>{title}</h3>
      <table>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}

const HeadRow = ({ names }) => <tr>{names.map((name, index) => <th key={index}>{name}</th>)}</tr>

function DataTable({ title, head, rows }) {
  return (
    <Panel title={title} first>
      <HeadRow names={head} />
      {rows.map((row) => (
        <tr key={row[0]}>
          {row.map((cell, index) => <td key={index}>{cell.dot === undefined ? cell : <State {...cell} />}</td>)}
        </tr>
      ))}
    </Panel>
  )
}

/** The next value of a load that wanders around `middle`. */
const wander = (value, middle, random) =>
  Math.max(5, Math.min(95, value + (random - 0.5) * 12 + (middle - value) * 0.12))

/** The past half minute. Always the same for a server, so the prerendered page matches. */
function past(middle) {
  let value = middle
  let seed = middle
  return Array.from({ length: 30 }, () => {
    seed = (seed * 16807) % 2147483647
    value = wander(value, middle, (seed % 1000) / 1000)
    return value
  })
}

function Tile({ name, value, note, points, color }) {
  const line = `M${points.map((point, index) => `${((index * 300) / (points.length - 1)).toFixed(1)} ${(84 - point * 0.8).toFixed(1)}`).join('L')}`
  return (
    <div className="tile">
      <span>{name}</span>
      <b>{value}</b>
      <span>{note}</span>
      <svg viewBox="0 0 300 84" preserveAspectRatio="none" aria-hidden="true">
        <path d={`${line}V84H0Z`} fill={color} opacity=".18" />
        <path d={line} fill="none" stroke={color} strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
      </svg>
    </div>
  )
}

function Overview({ server, seen }) {
  const [cpu, setCpu] = useState(() => past(server.cpu))
  const [memory] = useState(() => past(server.memory).map((value) => server.memory + (value - server.memory) * 0.15))

  useEffect(() => {
    if (!seen || prefersStill()) return undefined
    const timer = setInterval(() => {
      setCpu((points) => [...points.slice(1), wander(points.at(-1), server.cpu, Math.random())])
    }, 1400)
    return () => clearInterval(timer)
  }, [seen, server])

  const network = cpu.map((value) => value * 0.7 + 12)
  return (
    <>
      <div className="tiles">
        <Tile name="CPU" value={`${Math.round(cpu.at(-1))}%`} note="4 cores" points={cpu} color="#8f7ff0" />
        <Tile name="Memory" value={`${Math.round(memory.at(-1))}%`} note={`${(memory.at(-1) * 0.08).toFixed(1)} of 8 GiB`} points={memory} color="#8f7ff0" />
        <Tile name="Network" value={Math.round(network.at(-1) * 9)} note="KiB/s in" points={network} color="#1fa37f" />
      </div>
      <Panel title="Disks">
        {disks.map(({ mount, used, free }) => (
          <tr key={mount}>
            <td className="mono">{mount}</td>
            <td style={{ width: '45%' }}>
              <span className="bar"><i className={used > 90 ? 'hot' : undefined} style={{ width: `${used}%` }} /></span>
            </td>
            <td>{used}%</td>
            <td className="soft">{free}</td>
          </tr>
        ))}
      </Panel>
    </>
  )
}

function Projects({ projects, onDeploy }) {
  return (
    <Panel title="Projects" first>
      <HeadRow names={['Project', 'Port', 'Last deploy', '']} />
      {projects.map(({ name, port, state, when }) => (
        <tr key={name}>
          <td>{name}</td>
          <td className="mono">{port}</td>
          <td>
            {state === 'never' ? 'Never' : <State dot={state === 'running' ? 'off' : ''} text={state} />}{' '}
            <span className="soft">{when}</span>
          </td>
          <td style={{ textAlign: 'right' }}>
            <button type="button" className="mini" disabled={state === 'running'} aria-label={`Deploy ${name}`} onClick={() => onDeploy(name)}>
              Deploy
            </button>
          </td>
        </tr>
      ))}
    </Panel>
  )
}

const PATHS = ['/', '/api/products', '/api/cart', '/login', '/api/orders/218', '/assets/app.js']
let lineId = 0
const logLine = () => ({
  id: ++lineId,
  time: new Date().toTimeString().slice(0, 8),
  path: PATHS[Math.floor(Math.random() * PATHS.length)],
  found: Math.random() > 0.08,
  ms: 3 + Math.floor(Math.random() * 60),
})

function Logs({ seen }) {
  const ref = useRef(null)
  const [lines, setLines] = useState(() => Array.from({ length: 14 }, logLine))

  useEffect(() => {
    if (!seen) return undefined
    const timer = setInterval(() => setLines((old) => [...old.slice(-99), logLine()]), 700)
    return () => clearInterval(timer)
  }, [seen])
  useEffect(() => {
    ref.current.scrollTop = ref.current.scrollHeight
  }, [lines])

  return (
    <div className="log" ref={ref}>
      {lines.map(({ id, time, path, found, ms }) => (
        <div key={id}>
          {time} <em>GET</em> {path} {found ? <em>200</em> : <s>404</s>} {ms}ms
        </div>
      ))}
    </div>
  )
}

function Terminal({ server }) {
  const boxRef = useRef(null)
  const inputRef = useRef(null)
  const [entries, setEntries] = useState([{ id: 0, text: 'pm2 ls', answer: commands['pm2 ls'] }])
  const prompt = <><em>ubuntu@{server.name}</em>:~/shop$</>

  useEffect(() => {
    boxRef.current.scrollTop = boxRef.current.scrollHeight
  }, [entries])

  function enter(event) {
    if (event.key !== 'Enter') return
    const text = event.currentTarget.value.trim().replace(/\s+/g, ' ')
    event.currentTarget.value = ''
    if (text === 'clear') return setEntries([])
    const known = Object.hasOwn(commands, text)
    const answer = known ? commands[text] : text && `${text.split(' ')[0]}: not in this demo, type help`
    setEntries((old) => [...old, { id: (old.at(-1)?.id ?? 0) + 1, text, answer }])
  }

  return (
    // A click anywhere types into the terminal, unless it ends a text selection.
    <div className="log" ref={boxRef} onClick={() => String(getSelection()) || inputRef.current.focus({ preventScroll: true })}>
      {entries.map(({ id, text, answer }) => (
        <div key={id}>
          <div>{prompt} {text}</div>
          {answer && <div>{answer}</div>}
        </div>
      ))}
      <label>
        <span>{prompt}</span>
        <input id="tin" ref={inputRef} onKeyDown={enter} aria-label="Terminal" autoComplete="off" autoCapitalize="off" spellCheck={false} enterKeyHint="go" />
      </label>
    </div>
  )
}

function Demo() {
  const paneRef = useRef(null)
  const tabsRef = useRef(null)
  const seen = useOnScreen(paneRef)
  const [index, setIndex] = useState(0)
  const [tab, setTab] = useState('Overview')
  const [projects, setProjects] = useState(startProjects)
  const timers = useRef(new Set())
  const server = servers[index]

  useEffect(() => {
    const running = timers.current
    return () => running.forEach(clearTimeout)
  }, [])

  function deploy(name) {
    const change = (values) => setProjects((old) => old.map((item) => (item.name === name ? { ...item, ...values } : item)))
    change({ state: 'running', when: '' })
    const timer = setTimeout(() => {
      timers.current.delete(timer)
      change({ state: 'success', when: 'just now' })
    }, DEPLOY_MS)
    timers.current.add(timer)
  }

  function arrow(event) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
    if (!step) return
    event.preventDefault()
    const next = (tabs.indexOf(tab) + step + tabs.length) % tabs.length
    setTab(tabs[next])
    tabsRef.current.children[next].focus()
  }

  return (
    <div className="app" dir="ltr" lang="en">
      <div className="side">
        <div className="lights"><i /><i /><i /></div>
        <span className="brand"><Mark />CSC</span>
        <small>Servers</small>
        {servers.map(({ name }, at) => (
          <button key={name} type="button" aria-pressed={at === index} onClick={() => setIndex(at)}>
            <i className="dot" />
            {name}
          </button>
        ))}
      </div>
      <div className="view">
        <div className="vh">
          <div>
            <b>{server.name}</b>
            <span className="mono">ubuntu@{server.address}:22</span>
          </div>
          <span><i className="dot" />Connected</span>
        </div>
        <div className="tabs" role="tablist" aria-label="CSC" ref={tabsRef} onKeyDown={arrow}>
          {tabs.map((name) => (
            <button key={name} type="button" role="tab" aria-selected={name === tab} tabIndex={name === tab ? 0 : -1} onClick={() => setTab(name)}>
              {name}
            </button>
          ))}
        </div>
        <div className="pane" role="tabpanel" aria-label={tab} tabIndex={0} ref={paneRef}>
          {tab === 'Overview' && <Overview key={server.name} server={server} seen={seen} />}
          {tab === 'Projects' && <Projects projects={projects} onDeploy={deploy} />}
          {tab === 'Logs' && <Logs key={server.name} seen={seen} />}
          {tab === 'Terminal' && <Terminal key={server.name} server={server} />}
          {tables[tab] && <DataTable {...tables[tab]} />}
        </div>
      </div>
    </div>
  )
}

export function AppDemo() {
  const { L } = useLang()
  return (
    <section className="band" id="app">
      <div className="wrap">
        <h2>{L('اضغط وتجوّل بيه', 'Go on, click around')}</h2>
        <p className="lead">
          {L(
            'هاي نسخة مصغّرة من CSC شغالة جوّة الصفحة. افتح التبويبات، سوّي Deploy لمشروع، أو اكتب أمر بالتيرمنال.',
            'This is a small copy of CSC running in the page. Open the tabs, deploy a project, or type a command in the terminal.',
          )}
        </p>
        <Demo />
        <p className="note">{L('السيرفرات والأرقام هنا للتجربة فقط.', 'Sample servers and numbers.')}</p>
      </div>
    </section>
  )
}
