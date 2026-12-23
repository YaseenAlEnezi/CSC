import { describe, expect, it } from 'vitest'
import { assemble, foldersOf, listening, parseContainers, parseInspect, parseScan, sites, unplaced } from '../src/main/features/projects/discover.js'
import { stepsOf } from '../src/main/features/projects/deploy.js'
import { restart } from '../src/main/features/projects/commands.js'
import { projectFields } from '../src/main/features/projects/validate.js'

const NGINX = `
upstream api_pool { server 127.0.0.1:4000; }
server {
  listen 80;
  server_name shop.example.com www.shop.example.com; # main
  location / { proxy_pass http://127.0.0.1:3000; }
  location /api/ { proxy_pass http://api_pool; }
}
server { server_name docs.example.com; root /var/www/docs/dist; }
server { server_name _; root /var/www/html; }
`

const PM2 = JSON.stringify([
  { name: 'shop', pid: 100, pm2_env: { status: 'online', pm_cwd: '/var/www/shop', pm_exec_path: '/usr/bin/npm', JWT_SECRET: 'fake-secret', env: { JWT_SECRET: 'fake-secret' } } },
  { name: 'shop-worker', pid: 200, pm2_env: { status: 'online', pm_cwd: '/var/www/shop', pm_exec_path: '/var/www/shop/worker.js' } },
  { name: 'api', pid: 0, pm2_env: { status: 'stopped', pm_cwd: '/root', pm_exec_path: '/root/api/src/index.js', PORT: '4000', DB_PASSWORD: 'fake-secret' } },
])

const SCAN = `@@csc home
/root
@@csc vps-pilot
@@csc pm2
>>>> In-memory PM2 is out-of-date
${PM2}
@@csc listen
LISTEN 0 511 *:3000 *:* users:(("next-server",pid=101,fd=18))
LISTEN 0 511 127.0.0.1:5050 0.0.0.0:* users:(("node",pid=300,fd=3))
@@csc tree
 100 1
 101 100
@@csc cwd
300 /opt/bot
101 /var/www/shop
@@csc nginx
${NGINX}
@@csc files
/var/www/shop/package.json
/var/www/shop/.git
/var/www/old/.git
/var/www/old/web/package.json
`

const info = (root, extra = {}) => `root=${root}\nmarked\n${Object.entries(extra).map(([k, v]) => `${k}=${v}`).join('\n')}\n`

describe('project discovery', () => {
  it('reads Nginx sites, upstreams and listening ports', () => {
    expect(sites([NGINX])[0]).toEqual({ domains: ['shop.example.com', 'www.shop.example.com'], ports: [3000, 4000], roots: [] })
    expect([...listening('LISTEN 0 1 [::]:80 [::]:* users:(("nginx",pid=7,fd=6),("nginx",pid=8,fd=6))').get(8)]).toEqual([80])
    expect(parseContainers('/srv/db\t0.0.0.0:5433->5432/tcp, [::]:5433->5432/tcp\trunning\n')).toEqual([
      { folder: '/srv/db', ports: [5433], online: true },
    ])
  })

  it('makes one project per folder, with its ports and domains and no environment values', () => {
    const found = parseScan(SCAN)
    const docker = parseContainers('/srv/db\t0.0.0.0:5433->5432/tcp\trunning\n\t0.0.0.0:9->9/tcp\trunning\n')
    const folders = foldersOf(found, docker)
    expect(folders).toContain('/root/api/src')
    const answers = {
      '/var/www/shop': info('/var/www/shop', { branch: 'live' }),
      '/root/api/src': info('/root/api', { port: 9999 }),
      '/opt/bot': info('/opt/bot'),
      '/var/www/docs/dist': info('/var/www/docs'),
      '/var/www/html': 'root=/var/www/html\n',
      '/srv/db': `${info('/srv/db')}compose\n`,
      '/var/www/old': info('/var/www/old'),
      '/var/www/old/web': info('/var/www/old/web'),
    }
    const output = folders
      .map((folder, i) => (answers[folder] ? `@@csc dir ${i}\n${answers[folder]}` : ''))
      .join('')
    const json = `@@csc json ${folders.indexOf('/var/www/shop')}\n${JSON.stringify({ dependencies: { next: '1' }, scripts: { build: 'next build' } })}\n`
    const projects = assemble(found, docker, parseInspect(output + json, folders))
    const by = Object.fromEntries(projects.map((project) => [project.folder, project]))

    expect(Object.keys(by).sort()).toEqual(['/opt/bot', '/root/api', '/srv/db', '/var/www/docs', '/var/www/old', '/var/www/shop'])
    expect(by['/var/www/shop']).toMatchObject({
      type: 'nextjs',
      pm2Name: 'shop, shop-worker',
      port: 3000,
      domain: 'shop.example.com www.shop.example.com',
      branch: 'live',
      build: true,
      running: true,
    })
    expect(by['/root/api']).toMatchObject({ pm2Name: 'api', port: 4000, running: false, domain: 'shop.example.com www.shop.example.com' })
    expect(by['/opt/bot']).toMatchObject({ port: 5050, running: true, sources: ['Running'] })
    expect(by['/var/www/docs']).toMatchObject({ type: 'static', domain: 'docs.example.com' })
    expect(by['/srv/db']).toMatchObject({ type: 'docker', port: 5433 })
    expect(JSON.stringify(projects)).not.toContain('fake-secret')
    for (const project of projects) expect(() => projectFields(project)).not.toThrow()
    expect(unplaced(found, projects)).toEqual([])
    expect(unplaced(found, [])).toEqual(['shop', 'shop-worker', 'api'])
  })

  it('gives a monorepo process to the app folder its server works in', () => {
    const list = JSON.stringify([{ name: 'admin', pid: 10, pm2_env: { status: 'online', pm_cwd: '/home/u/mono', pm_exec_path: '/usr/bin/pnpm' } }])
    const found = parseScan(`@@csc home
/home/u
@@csc pm2
${list}
@@csc listen
LISTEN 0 511 *:3001 *:* users:(("next-server",pid=12,fd=18))
@@csc tree
 11 10
 12 11
@@csc cwd
12 /home/u/mono/apps/admin
`)
    const folders = foldersOf(found, [])
    const output = folders.map((folder, i) => `@@csc dir ${i}\n${info(folder)}`).join('')
    const projects = assemble(found, [], parseInspect(output, folders))
    expect(projects).toMatchObject([{ folder: '/home/u/mono/apps/admin', pm2Name: 'admin', port: 3001 }])
  })

  it('restarts every process, and installs nothing for static and Docker projects', () => {
    const project = projectFields({ name: 'a', folder: '/srv/a', type: 'node', pm2Name: 'api,worker' })
    expect(restart(project)).toContain("pm2 restart 'api' --update-env && pm2 restart 'worker' --update-env")
    expect(() => projectFields({ ...project, pm2Name: 'api, all' })).toThrow()
    expect(stepsOf({ type: 'docker', build: true }).map((step) => step.id)).toEqual(['check', 'pull', 'compose'])
    expect(stepsOf({ type: 'static', prisma: true }).map((step) => step.id)).toEqual(['check', 'pull'])
  })
})
