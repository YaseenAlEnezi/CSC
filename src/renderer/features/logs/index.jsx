import { useEffect, useState } from 'react'
import { ScrollText } from 'lucide-react'
import { call } from '../../app/api.js'
import { useConnection } from '../../app/connection.jsx'
import { Button, Combobox, Input, Select } from '../../ui/index.js'
import { Offline } from '../connection/index.jsx'
import { LogStream } from './LogStream.jsx'
import './logs.css'

const SOURCES = [
  { value: 'journal', label: 'System journal' },
  { value: 'service', label: 'One service' },
  { value: 'nginx-access', label: 'Nginx access log' },
  { value: 'nginx-error', label: 'Nginx error log' },
  { value: 'file', label: 'A file' },
]

/** `params.unit` opens the log of that service. */
function LogsScreen({ server, params }) {
  const { statusOf } = useConnection()
  const connected = statusOf(server.id).state === 'connected'
  const initial = params?.unit ? { type: 'service', unit: params.unit } : { type: 'journal' }
  const [type, setType] = useState(initial.type)
  const [unit, setUnit] = useState(initial.unit ?? '')
  const [path, setPath] = useState('')
  const [source, setSource] = useState(initial)
  const [units, setUnits] = useState([])

  // Suggestions only: a name can be typed whether or not this works.
  useEffect(() => {
    if (!connected || type !== 'service') return
    let gone = false
    call('services:list', { serverId: server.id }).then(
      (data) => !gone && setUnits(data.services.map((service) => service.name)),
      () => {},
    )
    return () => {
      gone = true
    }
  }, [connected, type, server.id])

  if (!connected) {
    return (
      <Offline server={server} icon={ScrollText} title="Logs" message="Connect to the server to see its logs." />
    )
  }

  function choose(next) {
    setType(next)
    // The sources that need nothing typed open at once.
    if (next !== 'service' && next !== 'file') setSource({ type: next })
    else setSource(null)
  }

  function open(event) {
    event.preventDefault()
    const name = (type === 'file' ? path : unit).trim()
    if (!name) return
    if (type === 'file') return setSource({ type, path: name })
    setSource({ type, unit: name.endsWith('.service') ? name : `${name}.service` })
  }

  const key = source && `${source.type}:${source.unit ?? source.path ?? ''}`

  return (
    <>
      <h2 className="visually-hidden">Logs</h2>
      <form className="log-source" onSubmit={open}>
        <Select
          aria-label="Source"
          options={SOURCES}
          value={type}
          onChange={(event) => choose(event.target.value)}
        />
        {type === 'service' && (
          <div className="log-source-wide">
            <Combobox
              aria-label="Service"
              suggestions={units}
              placeholder="nginx.service"
              value={unit}
              onChange={(event) => setUnit(event.target.value)}
            />
          </div>
        )}
        {type === 'file' && (
          <div className="log-source-wide">
            <Input
              aria-label="Path"
              placeholder="/var/log/syslog"
              value={path}
              onChange={(event) => setPath(event.target.value)}
            />
          </div>
        )}
        {(type === 'service' || type === 'file') && (
          <Button type="submit" disabled={!(type === 'file' ? path : unit).trim()}>
            Show
          </Button>
        )}
      </form>
      {source && (
        <LogStream
          streamKey={key}
          label={SOURCES.find((item) => item.value === source.type).label}
          start={(streamId) => call('logs:start', { serverId: server.id, source, streamId })}
        />
      )}
    </>
  )
}

export default { id: 'logs', label: 'Logs', icon: ScrollText, Component: LogsScreen }
