// The scripts that read a server's health. Everything comes from one run each, so that
// a refresh costs one SSH session. Sections start with a line "@@name".

// The counters that rates are worked out from. Each reading takes them once, and is
// compared with the reading before it, so that no reading has to wait.
const COUNTERS = 'echo @@stat; cat /proc/stat\necho @@clock; cat /proc/uptime'

const MEMORY = 'echo @@memory; cat /proc/meminfo'

// A network mount that stopped answering must not hang the whole reading.
const DISKS = [
  'echo @@disks',
  'if command -v timeout >/dev/null 2>&1; then LC_ALL=C timeout 5 df -PkT 2>/dev/null',
  'else LC_ALL=C df -PkT 2>/dev/null; fi',
].join('\n')

export const OVERVIEW_SCRIPT = [
  COUNTERS,
  'echo @@net; cat /proc/net/dev',
  // A process can end while cat reads the list.
  'echo @@tasks; cat /proc/[0-9]*/stat 2>/dev/null',
  MEMORY,
  'echo @@load; cat /proc/loadavg',
  'echo @@system; uname -sr; uname -n; uname -m',
  'echo @@os; cat /etc/os-release 2>/dev/null',
  "echo @@model; grep -m 1 '^model name' /proc/cpuinfo",
  DISKS,
  'echo @@ports',
  'if command -v ss >/dev/null 2>&1; then LC_ALL=C ss -lntup 2>/dev/null; else echo missing; fi',
  'echo @@self; echo $$',
  // Last, because it prints text that other people choose. C.UTF-8 keeps Arabic readable.
  'echo @@ps; LC_ALL=C.UTF-8 ps -eww -o pid= -o user:32= -o rss= -o args= 2>/dev/null',
  'true',
].join('\n')

export const SUMMARY_SCRIPT = [
  COUNTERS,
  MEMORY,
  DISKS,
  'true',
].join('\n')
