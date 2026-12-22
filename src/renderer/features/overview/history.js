// Recent readings for the trend lines. They live only as long as the app does.
const KEEP_MS = 5 * 60_000
const servers = new Map()

const recent = (points) => points.filter((point) => point.at > Date.now() - KEEP_MS)

export const historyOf = (serverId) => recent(servers.get(serverId) ?? [])

export function remember(serverId, data) {
  servers.set(serverId, [
    ...historyOf(serverId),
    {
      at: Date.now(),
      cpu: data.cpu.percent,
      memory: data.memory.percent,
      received: data.network.received,
      sent: data.network.sent,
    },
  ])
}
