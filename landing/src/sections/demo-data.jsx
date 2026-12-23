// Made-up servers and numbers for the copy of the app.
export const servers = [
  { name: 'web-01', address: '203.0.113.10', cpu: 34, memory: 58 },
  { name: 'api-01', address: '203.0.113.24', cpu: 52, memory: 71 },
  { name: 'db-01', address: '198.51.100.7', cpu: 21, memory: 64 },
]

export const tabs = ['Overview', 'Projects', 'Services', 'Docker', 'PM2', 'Nginx', 'Files', 'Logs', 'Terminal']

export const disks = [
  { mount: '/', used: 60, free: '31 GiB free' },
  { mount: '/boot/efi', used: 6, free: '98 MiB free' },
  { mount: '/mnt/data', used: 93, free: '13 GiB free' },
]

export const projects = [
  { name: 'shop-web', port: 3000, state: 'success', when: '3 hours ago' },
  { name: 'shop-api', port: 4000, state: 'success', when: 'yesterday' },
  { name: 'admin', port: 3001, state: 'never', when: '' },
]

const on = (text) => ({ text, dot: '' })
const off = (text) => ({ text, dot: 'off' })
const bad = (text) => ({ text, dot: 'bad' })

/** The tabs that are one table. A cell is text, or text with a coloured dot. */
export const tables = {
  Services: {
    title: 'Services',
    head: ['Service', 'State', 'Description'],
    rows: [
      ['nginx', on('running'), 'A high performance web server'],
      ['postgresql', on('running'), 'PostgreSQL database'],
      ['redis-server', on('running'), 'Advanced key-value store'],
      ['certbot.timer', off('stopped'), 'Renew certificates'],
    ],
  },
  Docker: {
    title: 'Containers',
    head: ['Name', 'State', 'Image', 'Ports'],
    rows: [
      ['shop-redis-1', on('running'), 'redis:7-alpine', '6379'],
      ['shop-minio-1', on('running'), 'minio/minio', '9000'],
      ['uptime-kuma', on('running'), 'uptime-kuma:1', '3001'],
    ],
  },
  PM2: {
    title: 'Processes',
    head: ['Name', 'State', 'CPU', 'Memory', 'Restarts'],
    rows: [
      ['shop-api', on('online'), '12%', '214 MiB', '2'],
      ['shop-web', on('online'), '6%', '188 MiB', '0'],
      ['mail-worker', bad('errored'), '0%', '0 MiB', '16'],
    ],
  },
  Nginx: {
    title: 'Sites',
    head: ['Site', 'State', 'Domain'],
    rows: [
      ['shop', on('enabled'), 'shop.example.com'],
      ['api', on('enabled'), 'api.example.com'],
      ['old-blog', off('disabled'), 'blog.example.com'],
    ],
  },
  Files: {
    title: '/home/ubuntu/shop',
    head: ['Name', 'Size', 'Changed'],
    rows: [
      ['prisma/', '', '2 hours ago'],
      ['src/', '', '2 hours ago'],
      ['.env', '412 B', '3 days ago'],
      ['ecosystem.config.cjs', '640 B', 'last month'],
      ['package.json', '1.8 KiB', 'yesterday'],
    ],
  },
}

/** What the demo terminal answers. */
export const commands = {
  help: 'ls  pwd  whoami  uptime  df -h  free -h  pm2 ls  git status  clear',
  ls: (
    <>
      <b>prisma</b>{'  '}<b>src</b>{'  ecosystem.config.cjs  package.json'}
    </>
  ),
  pwd: '/home/ubuntu/shop',
  whoami: 'ubuntu',
  uptime: ' up 41 days,  6:12,  1 user,  load average: 0.42, 0.38, 0.31',
  'df -h':
    'Filesystem  Size  Used  Avail  Use%  Mounted on\n/dev/vda1    78G   47G    31G   60%  /\n/dev/vdb1   196G  183G    13G   93%  /mnt/data',
  'free -h': '       total   used   free\nMem:   7.8Gi  4.6Gi  1.1Gi\nSwap:  2.0Gi  310Mi  1.7Gi',
  'pm2 ls': (
    <>
      {'shop-api     '}<em>online</em>{'   12%  214mb\nshop-web     '}<em>online</em>{'    6%  188mb\nmail-worker  '}<u>errored</u>{'   0%    0b'}
    </>
  ),
  'git status': 'On branch main\nnothing to commit, working tree clean',
}
