import { describe, expect, it } from 'vitest'
import { register } from '../src/main/features/nginx/index.js'

function template(payload, stdout = '') {
  const handlers = {}
  register({
    ipc: { handle: (channel, handler) => (handlers[channel] = handler) },
    ssh: { exec: async () => ({ code: 0, stdout, stderr: '' }) },
  })
  return handlers['nginx:template']({ serverId: 'a', domain: 'example.com', ...payload })
}

describe('nginx templates', () => {
  it('passes a domain to the port of an app', async () => {
    const { content } = await template({ port: 3000 })
    expect(content).toContain('proxy_pass http://127.0.0.1:3000;')
  })

  it('serves a folder of static files', async () => {
    const { content, warning } = await template({ kind: 'static', folder: '/var/www/csc/' })
    expect(content).toContain('root /var/www/csc;')
    expect(content).toContain('try_files $uri $uri/ =404;')
    expect(content).toContain('location ~ /\\.(?!well-known)')
    expect(warning).toBeNull()
  })

  it('opens index.html for every path of a single-page app', async () => {
    const { content } = await template({ kind: 'static', folder: '/var/www/my site', spa: true })
    expect(content).toContain('root "/var/www/my site";')
    expect(content).toContain('try_files $uri $uri/ /index.html;')
  })

  it('says when the folder would not be served', async () => {
    const warning = async (folder, found) => (await template({ kind: 'static', folder }, found)).warning
    expect(await warning('/var/www/x', 'folder\n')).toMatch('not on the server')
    expect(await warning('/var/www/x', 'index\n')).toMatch('no index.html')
    expect(await warning('/root/x', '')).toMatch('403')
  })

  it('refuses a folder that would change the configuration', async () => {
    for (const folder of ['', '/', '~/site', 'var/www', '/a;b', '/a"b', '/a$b', '/a{b', '/a\nb']) {
      await expect(template({ kind: 'static', folder })).rejects.toThrow('full path')
    }
  })
})
