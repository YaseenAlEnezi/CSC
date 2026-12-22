/** Servers matching the search, under their group names. Ungrouped servers come first. */
export function groupServers(servers, query = '') {
  const needle = query.trim().toLowerCase()
  const found = needle
    ? servers.filter((server) =>
        [server.name, server.host, server.username, server.group].some((field) =>
          field?.toLowerCase().includes(needle),
        ),
      )
    : servers
  const groups = new Map()
  for (const server of found) {
    const name = server.group ?? ''
    if (!groups.has(name)) groups.set(name, [])
    groups.get(name).push(server)
  }
  const byName = (a, b) => a.localeCompare(b)
  return [...groups.keys()].sort(byName).map((name) => ({
    name,
    servers: groups.get(name).sort((a, b) => byName(a.name, b.name)),
  }))
}
