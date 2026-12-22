import { useCallback, useState } from 'react'
import { Gauge, TriangleAlert } from 'lucide-react'
import { useConnection } from '../../app/connection.jsx'
import { Button, EmptyState, ErrorState, Table } from '../../ui/index.js'
import { bytes, duration, percent, warnings } from './format.js'
import { historyOf, remember } from './history.js'
import { Meter, Trend } from './Meter.jsx'
import { usePoll } from './usePoll.js'
import './overview.css'

function OverviewScreen({ server, active }) {
  const { statusOf } = useConnection()
  const connected = statusOf(server.id).state === 'connected'
  const onData = useCallback((data) => remember(server.id, data), [server.id])
  const { data, error } = usePoll('overview:read', server.id, active && connected, onData)

  return (
    <div className="overview">
      <h2>Overview</h2>
      {!connected && (
        <EmptyState
          icon={Gauge}
          title="Not connected"
          message="Connect to see CPU, memory, disks and processes."
        />
      )}
      {connected && !data && !error && <p className="muted">Reading the server…</p>}
      {connected && !data && error && <ErrorState message={error.message} />}
      {connected && data && (
        <>
          {error && (
            <p className="danger" role="alert">
              The last refresh failed: {error.message}
            </p>
          )}
          <Readings data={data} history={historyOf(server.id)} />
        </>
      )}
    </div>
  )
}

function Stat({ title, value, detail, children }) {
  return (
    <div className="card">
      <span className="muted">{title}</span>
      <strong className="stat-value">{value}</strong>
      <span className="muted">{detail}</span>
      {children}
    </div>
  )
}

export function Warnings({ data }) {
  return warnings(data).map((text) => (
    <p key={text} className="warning" dir="auto">
      <TriangleAlert size={14} aria-hidden /> {text}
    </p>
  ))
}

function Readings({ data, history }) {
  const { system, cpu, memory, network, load, uptime } = data
  const series = (key) => history.map((point) => point[key])

  return (
    <>
      <p className="muted" dir="auto">
        {[system.os, system.kernel, system.architecture, system.hostname].join(' · ')}
        {system.cpuModel && ` · ${system.cpuModel}`}
      </p>
      <Warnings data={data} />
      <div className="cards">
        <Stat
          title="CPU"
          value={percent(cpu.percent)}
          detail={`${cpu.cores} ${cpu.cores === 1 ? 'core' : 'cores'}`}
        >
          <Trend values={series('cpu')} max={100} />
        </Stat>
        <Stat
          title="Memory"
          value={percent(memory.percent)}
          detail={`${bytes(memory.used)} of ${bytes(memory.total)}${
            memory.swapTotal ? ` · swap ${bytes(memory.swapUsed)}` : ''
          }`}
        >
          <Trend values={series('memory')} max={100} />
        </Stat>
        <Stat
          title="Network in"
          value={`${bytes(network.received)}/s`}
          detail={`out ${bytes(network.sent)}/s`}
        >
          <Trend values={series('received')} />
        </Stat>
        <Stat
          title="Load (1, 5, 15 min)"
          value={load.map((value) => value.toFixed(2)).join('  ')}
          detail={`up ${duration(uptime)}`}
        />
      </div>
      <Disks disks={data.disks} />
      <Processes processes={data.processes} />
      <Ports ports={data.ports} />
    </>
  )
}

function Disks({ disks }) {
  return (
    <section>
      <h2>Disks</h2>
      <Table
        searchLabel="Search disks"
        rows={disks}
        rowKey={(disk) => disk.mount}
        columns={[
          { key: 'mount', header: 'Mounted on' },
          { key: 'type', header: 'Type' },
          { key: 'used', header: 'Used', render: (disk) => bytes(disk.used) },
          { key: 'available', header: 'Free', render: (disk) => bytes(disk.available) },
          { key: 'total', header: 'Size', render: (disk) => bytes(disk.total) },
          {
            key: 'percent',
            header: 'Full',
            render: (disk) => <Meter label={`${disk.mount} used`} value={disk.percent} />,
          },
        ]}
      />
    </section>
  )
}

const SORTS = [
  { key: 'cpu', label: 'By CPU' },
  { key: 'memory', label: 'By memory' },
]
const SHOWN = 10

function Processes({ processes }) {
  const [sort, setSort] = useState('cpu')
  const rows = [...processes].sort((a, b) => b[sort] - a[sort] || b.memory - a.memory).slice(0, SHOWN)
  return (
    <section>
      <h2>Top processes</h2>
      <Table
        searchLabel="Search processes"
        rows={rows}
        rowKey={(row) => String(row.pid)}
        columns={[
          { key: 'pid', header: 'PID' },
          { key: 'user', header: 'User' },
          { key: 'cpu', header: 'CPU', render: (row) => `${row.cpu.toFixed(1)}%` },
          { key: 'memory', header: 'Memory', render: (row) => bytes(row.memory) },
          {
            key: 'command',
            header: 'Command',
            render: (row) => (
              <span className="command" data-tip={row.command}>
                {row.command}
              </span>
            ),
          },
        ]}
      >
        {SORTS.map((item) => (
          <Button
            key={item.key}
            compact
            variant={sort === item.key ? 'secondary' : 'quiet'}
            aria-pressed={sort === item.key}
            onClick={() => setSort(item.key)}
          >
            {item.label}
          </Button>
        ))}
      </Table>
    </section>
  )
}

function Ports({ ports }) {
  return (
    <section>
      <h2>Listening ports</h2>
      {ports === null ? (
        <p className="muted">
          This server has no <code>ss</code> command, so its ports cannot be listed.
        </p>
      ) : (
        <Table
          searchLabel="Search ports"
          emptyMessage="Nothing is listening."
          rows={ports}
          rowKey={(row) => `${row.protocol}/${row.port}`}
          columns={[
            { key: 'port', header: 'Port' },
            { key: 'protocol', header: 'Protocol' },
            {
              key: 'addresses',
              header: 'Address',
              render: (row) => row.addresses.join(', '),
              searchText: (row) => row.addresses.join(' '),
            },
            { key: 'process', header: 'Process', render: (row) => row.process || '—' },
          ]}
        />
      )}
    </section>
  )
}

export default { id: 'overview', label: 'Overview', icon: Gauge, Component: OverviewScreen }
