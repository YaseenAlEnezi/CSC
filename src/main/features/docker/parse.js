function jsonLines(text) {
  const rows = []
  for (const line of text.split('\n')) {
    if (!line.startsWith('{')) continue
    try {
      rows.push(JSON.parse(line))
    } catch {
      // A warning that happens to start with a brace.
    }
  }
  return rows
}

const label = (labels, name) =>
  String(labels ?? '')
    .split(',')
    .find((item) => item.startsWith(`${name}=`))
    ?.slice(name.length + 1) || null

/** Only what the screen shows: commands and labels can hold secrets. */
export function parseContainers(text) {
  return jsonLines(text).map((row) => ({
    id: String(row.ID),
    name: String(row.Names),
    image: String(row.Image),
    state: String(row.State),
    status: String(row.Status),
    ports: String(row.Ports ?? ''),
    project: label(row.Labels, 'com.docker.compose.project'),
    service: label(row.Labels, 'com.docker.compose.service'),
  }))
}

export function parseStats(text) {
  return jsonLines(text).map((row) => ({
    id: String(row.ID),
    cpu: String(row.CPUPerc),
    memory: String(row.MemUsage).split(' / ')[0],
    memoryPercent: String(row.MemPerc),
  }))
}
