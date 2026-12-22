import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { actionScript, listScript, NO_SYSTEMD, UNIT_FILES } from '../src/main/features/services/commands.js'
import { register } from '../src/main/features/services/index.js'
import { parseServices } from '../src/main/features/services/parse.js'
import { actionsFor, confirmation } from '../src/renderer/features/services/rules.js'

const fixture = (name) => readFileSync(new URL(`./fixtures/services/${name}`, import.meta.url), 'utf8')
const output = `${fixture('ubuntu-24.04-list-units.txt')}${UNIT_FILES}\n${fixture('ubuntu-24.04-list-unit-files.txt')}`

describe('parseServices', () => {
  const { available, services } = parseServices(output)
  const named = (name) => services.find((service) => service.name === name)

  it('joins state, description and boot setting', () => {
    expect(available).toBe(true)
    expect(named('dbus.service')).toEqual({
      name: 'dbus.service',
      description: 'D-Bus System Message Bus',
      active: 'active',
      sub: 'running',
      boot: 'static',
    })
    expect(named('nginx.service')).toMatchObject({ active: 'failed', boot: 'enabled' })
    expect(named('ssh.service')).toMatchObject({ active: 'inactive', boot: 'disabled' })
  })

  it('lists installed services that are not loaded, once each', () => {
    expect(named('debug-shell.service')).toMatchObject({ active: 'inactive', boot: 'disabled' })
    expect(new Set(services.map((service) => service.name)).size).toBe(services.length)
  })

  it('leaves out templates, aliases and units that do not exist', () => {
    expect(named('getty@.service')).toBeUndefined()
    expect(named('autovt@.service')).toBeUndefined()
    expect(named('syslog.service')).toBeUndefined()
    expect(named('getty@tty1.service')).toMatchObject({ active: 'active' })
  })

  it('reports a server without systemd', () => {
    expect(parseServices(`${NO_SYSTEMD}\n`)).toEqual({ available: false, services: [] })
  })
})

describe('service actions', () => {
  it('quotes a valid name', () => {
    expect(actionScript('restart', 'getty@tty1.service')).toContain("restart -- 'getty@tty1.service'")
  })

  it.each(['-x.service', 'a b.service', "a';id;'.service", 'nginx', '', undefined])(
    'refuses the name %j',
    (name) => expect(() => actionScript('stop', name)).toThrow('service name'),
  )

  it('refuses another systemctl verb', () => {
    expect(() => actionScript('mask', 'nginx.service')).toThrow('Unknown action')
  })

  it('runs under sudo and passes on what systemctl said', async () => {
    const handlers = {}
    const exec = vi.fn(async () => ({ code: 1, stdout: '', stderr: 'Unit x.service not found.\n' }))
    register({ ipc: { handle: (channel, handler) => (handlers[channel] = handler) }, ssh: { exec } })
    await expect(
      handlers['services:action']({ serverId: 'one', action: 'start', name: 'x.service' }),
    ).rejects.toThrow('Unit x.service not found.')
    expect(exec.mock.calls[0][2]).toMatchObject({ sudo: true })
    expect(listScript).toContain(NO_SYSTEMD)
  })

  it('offers what fits the state', () => {
    expect(actionsFor({ active: 'active', boot: 'enabled' })).toEqual(['restart', 'stop', 'disable'])
    expect(actionsFor({ active: 'failed', boot: 'disabled' })).toEqual(['start', 'enable'])
    expect(actionsFor({ active: 'inactive', boot: 'masked' })).toEqual([])
  })

  it('warns more strongly about SSH', () => {
    for (const name of ['ssh.service', 'sshd.service']) {
      for (const action of ['stop', 'restart', 'disable']) {
        expect(confirmation(action, name).message).toContain('locked out')
      }
    }
    expect(confirmation('stop', 'nginx.service').message).not.toContain('locked out')
    expect(confirmation('restart', 'nginx.service')).toBeNull()
    expect(confirmation('start', 'ssh.service')).toBeNull()
  })
})
