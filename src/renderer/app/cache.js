// The last answer of each read, so that a screen opened again shows it at once while the
// next one is on its way. It lives in memory, and only as long as the connection.
const servers = new Map()

export const lastAnswer = (serverId, channel) => servers.get(serverId)?.get(channel) ?? null

export function keepAnswer(serverId, channel, data) {
  if (!servers.has(serverId)) servers.set(serverId, new Map())
  servers.get(serverId).set(channel, data)
}

export const forgetAnswers = (serverId) => servers.delete(serverId)
