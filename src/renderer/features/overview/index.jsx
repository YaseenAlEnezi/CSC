import { useCallback, useState } from 'react'
import { Gauge, TriangleAlert } from 'lucide-react'
import { useConnection } from '../../app/connection.jsx'
import { ErrorState, Loading, Segmented, Table } from '../../ui/index.js'
import { Offline } from '../connection/index.jsx'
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

  if (!connected) {
    return (
      <Offline
        server={server}
        icon={Gauge}
        title="Overview"
        message="Connect to see CPU, memory, disks and processes."
      />
    )
  }
  if (!data) {
    return error ? <ErrorState message={error.message} /> : <Loading label="Reading the server…" />
  }
  return (
    <>
      <h2 className="visually-hidden">Overview</h2>
      {error && (
        <p className="notice danger" role="alert">
          The last refresh failed: {error.message}
        </p>
      )}
      <Readings data={data} history={historyOf(server.id)} />
    </>
  )
}

function Stat({ title, value, detail, children }) {
  return (
    <div className="panel stat">
      <h3>{title}</h3>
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

const CPU = [{ key: 'cpu', name: 'CPU' }]
const MEMORY = [{ key: 'memory', name: 'Memory' }]
const NETWORK = [
  { key: 'received', name: 'In' },
  { key: 'sent', name: 'Out', tone: 'out' },
]
const speed = (value) => `${bytes(value)}/s`
// Rates are null until a second reading gives them.
const rate = (value, format) => (value === null ? '–' : format(value))
const cpuShare = (value) => `${value.toFixed(1)}%`

function Readings({ data, history }) {
  const { system, cpu, memory, network, load, uptime } = data

  return (
    <>
      <dl className="system">
        {[
          ['System', system.os],
          ['Host', system.hostname],
          ['Kernel', `${system.kernel} ${system.architecture}`],
          ['Processor', system.cpuModel],
          ['Up for', duration(uptime)],
        ]
          .filter(([, value]) => value)
          .map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd dir="auto">{value}</dd>
            </div>
          ))}
      </dl>
      <Warnings data={data} />
      <div className="stats">
        <Stat
          title="CPU"
          value={rate(cpu.percent, percent)}
          detail={`${cpu.cores} ${cpu.cores === 1 ? 'core' : 'cores'}`}
        >
          <Trend points={history} series={CPU} format={percent} max={100} />
        </Stat>
        <Stat
          title="Memory"
          value={percent(memory.percent)}
          detail={`${bytes(memory.used)} of ${bytes(memory.total)}${
            memory.swapTotal ? `, swap ${bytes(memory.swapUsed)}` : ''
          }`}
        >
          <Trend points={history} series={MEMORY} format={percent} max={100} />
        </Stat>
        <Stat
          title="Network"
          value={rate(network.received, speed)}
          detail={
            <span className="legend">
              <i /> in <i className="legend-out" /> out {rate(network.sent, speed)}
            </span>
          }
        >
          <Trend points={history} series={NETWORK} format={speed} />
        </Stat>
        <Stat
          title="Load"
          value={load[0]?.toFixed(2)}
          detail={`${Math.round(((load[0] ?? 0) / cpu.cores) * 100)}% of ${cpu.cores} ${cpu.cores === 1 ? 'core' : 'cores'}`}
        >
          <dl className="loads">
            {load.map((value, index) => (
              <div key={index}>
                <dt>{[1, 5, 15][index]} min</dt>
                <dd>
                  <Meter
                    label={`Load over ${[1, 5, 15][index]} minutes`}
                    value={(value / cpu.cores) * 100}
                    text={value.toFixed(2)}
                  />
                </dd>
              </div>
            ))}
          </dl>
        </Stat>
      </div>
      <Disks disks={data.disks} />
      <Processes processes={data.processes} />
      <Ports ports={data.ports} />
    </>
  )
}

function Disks({ disks }) {
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>
          Disks <small aria-hidden>{disks.length}</small>
        </h2>
      </div>
      <ul className="disks">
        {disks.map((disk) => (
          <li key={disk.mount}>
            <span className="disk-name">
              <span className="mono" dir="auto">
                {disk.mount}
              </span>
              <span className="muted">{disk.type}</span>
            </span>
            <Meter label={`${disk.mount} used`} value={disk.percent} />
            <span className="disk-sizes">
              {bytes(disk.available)} free <span className="muted">of {bytes(disk.total)}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

const SORTS = [
  { value: 'cpu', label: 'By CPU' },
  { value: 'memory', label: 'By memory' },
]
const SHOWN = 10

function Processes({ processes }) {
  const [sort, setSort] = useState('cpu')
  const rows = [...processes].sort((a, b) => b[sort] - a[sort] || b.memory - a.memory).slice(0, SHOWN)
  return (
    <Table
      title="Top processes"
      searchLabel="Search processes"
      rows={rows}
      rowKey={(row) => String(row.pid)}
      columns={[
        {
          key: 'command',
          header: 'Command',
          render: (row) => (
            <span className="command clip" data-tip={row.command}>
              {row.command}
            </span>
          ),
        },
        {
          key: 'cpu',
          header: 'CPU',
          render: (row) => (
            <Meter label={`CPU of ${row.pid}`} value={row.cpu} text={rate(row.cpu, cpuShare)} />
          ),
        },
        { key: 'memory', header: 'Memory', render: (row) => <span className="number">{bytes(row.memory)}</span> },
        { key: 'user', header: 'User' },
        { key: 'pid', header: 'PID', render: (row) => <span className="number">{row.pid}</span> },
      ]}
    >
      <Segmented label="Sort" options={SORTS} value={sort} onChange={setSort} />
    </Table>
  )
}

function Ports({ ports }) {
  if (ports === null) {
    return (
      <p className="notice">
        This server has no <code>ss</code> command, so its ports cannot be listed.
      </p>
    )
  }
  return (
    <Table
      title="Listening ports"
      searchLabel="Search ports"
      emptyMessage="Nothing is listening."
      rows={ports}
      rowKey={(row) => `${row.protocol}/${row.port}`}
      columns={[
        { key: 'port', header: 'Port', render: (row) => <span className="title number">{row.port}</span> },
        { key: 'process', header: 'Process', render: (row) => row.process || '—' },
        { key: 'protocol', header: 'Protocol' },
        {
          key: 'addresses',
          header: 'Address',
          render: (row) => <span className="mono">{row.addresses.join(', ')}</span>,
          searchText: (row) => row.addresses.join(' '),
        },
      ]}
    />
  )
}

export default { id: 'overview', label: 'Overview', icon: Gauge, Component: OverviewScreen }
