import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { credentials, dump, LOCAL_CHANGES, shellPath } from '../src/main/features/projects/commands.js'
import { stepsOf } from '../src/main/features/projects/deploy.js'
import { explain } from '../src/main/features/projects/explain.js'
import { parseConfig } from '../src/main/features/projects/import.js'
import { createProjects } from '../src/main/store/projects.js'
import { projectFields } from '../src/main/features/projects/validate.js'

const base = { name: 'الخلفية', folder: '/var/www/api', type: 'node', pm2Name: 'api' }

describe('project fields', () => {
  it('keeps the known fields and fills the defaults', () => {
    const fields = projectFields({ ...base, folder: '$HOME/apps/api/', password: 'secret', port: '3000' })
    expect(fields).toMatchObject({ folder: '~/apps/api', branch: 'main', port: 3000, backup: null })
    expect(fields).not.toHaveProperty('password')
  })

  it.each([
    { folder: 'relative/path' },
    { folder: '/a\nrm -rf /' },
    { pm2Name: 'all' },
    { pm2Name: '0' },
    { pm2Name: '-x' },
    { branch: '--upload-pack=x' },
    { branch: 'a..b' },
    { domain: 'a.com; include /etc/passwd' },
    { port: 70000 },
    { backup: { type: 'postgres', database: '-x' } },
    { backup: { type: 'sqlite', database: 'x' } },
  ])('refuses %o', (change) => {
    expect(() => projectFields({ ...base, ...change })).toThrow()
  })
})

describe('deploy scripts', () => {
  it('runs only the steps a project uses', () => {
    const ids = (change) => stepsOf(projectFields({ ...base, ...change })).map((step) => step.id)
    expect(ids({ pm2Name: '' })).toEqual(['check', 'pull', 'install'])
    expect(
      ids({ build: true, prisma: true, nginx: true, backup: { type: 'mysql', database: 'shop' } }),
    ).toEqual(['check', 'backup', 'pull', 'install', 'prisma', 'build', 'restart', 'nginx'])
  })

  it('never puts the database password in a command', () => {
    const project = projectFields({ ...base, backup: { type: 'mysql', database: 'shop' } })
    expect(dump(project, '/tmp/x')).not.toContain('hunter2')
    expect(dump(project, '/tmp/x')).toContain("mysqldump --defaults-extra-file='/tmp/x' -u")
    expect(credentials(project.backup, 'a"b\\c')).toBe('[client]\nuser="root"\npassword="a\\"b\\\\c"\n')
    expect(credentials({ type: 'postgres', user: 'app' }, 'a:b')).toBe('*:*:*:app:a\\:b\n')
  })

  it('expands the home folder and quotes the rest', () => {
    expect(shellPath('~')).toBe('"$HOME"')
    expect(shellPath("~/a'b")).toBe(`"$HOME"/'a'\\''b'`)
  })

  it('knows when local changes block a pull', () => {
    expect(LOCAL_CHANGES.test('error: Your local changes to the following files would be overwritten by merge:')).toBe(true)
    expect(LOCAL_CHANGES.test('fatal: Not possible to fast-forward, aborting.')).toBe(false)
  })
})

describe('what went wrong', () => {
  it.each([
    ['csc: PM2 has no process called api.', 'PM2 has no process called api.'],
    ['error: Environment variable not found: DATABASE_URL.', 'DATABASE_URL is missing'],
    ['Error: P3009 migrate found failed migrations', 'migrate resolve'],
    ['fatal: Could not read from remote repository.', 'deploy key'],
    ['npm error code ENOSPC', 'disk is full'],
  ])('explains %s', (output, sentence) => {
    expect(explain(output)).toContain(sentence)
  })

  it('says nothing about output it does not know', () => {
    expect(explain('something odd')).toBeNull()
  })
})

describe('vps-pilot import', () => {
  const config = {
    projects: [
      {
        id: 'shop',
        name: 'Shop',
        path: '/home/u/shop',
        type: 'express',
        port: 3000,
        pm2Name: 'shop',
        gitBranch: 'master',
        hasBuildStep: false,
        usesNginx: true,
        serverName: 'shop.example.com',
        dbBackup: true,
        dbType: 'mysql',
        dbName: 'shop',
        dbUser: 'shop',
        dbPassword: 'hunter2',
        backupDir: '$HOME',
      },
      { id: 'bad', name: 'Bad', path: 'nowhere' },
    ],
    deployGroups: { all: ['shop', 'bad'] },
  }

  it('maps the fields and keeps the password apart', () => {
    const { entries, invalid, groups } = parseConfig(JSON.stringify(config))
    expect(entries).toHaveLength(1)
    expect(entries[0].password).toBe('hunter2')
    expect(JSON.stringify(entries[0].fields)).not.toContain('hunter2')
    expect(entries[0].fields).toMatchObject({
      type: 'node',
      branch: 'master',
      nginx: true,
      domain: 'shop.example.com',
      backup: { type: 'mysql', folder: '~' },
    })
    expect(invalid).toHaveLength(1)
    expect(groups).toEqual([['all', ['shop', 'bad']]])
  })

  it('does not quote a broken file back, which could hold a password', () => {
    expect(() => parseConfig('{"dbPassword":"hunter2",')).toThrow(/could not be read/)
    expect(() => parseConfig('')).toThrow(/no ~\/\.vps-pilot\.json/)
  })
})

describe('project store', () => {
  let dir
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'csc-projects-'))
  })
  afterAll(() => rm(dir, { recursive: true, force: true }))

  it('keeps projects per server, drops deleted ones from groups and caps the history', async () => {
    const file = join(dir, 'projects.json')
    const store = createProjects(file)
    const project = await store.save('one', undefined, projectFields(base))
    await store.saveGroup('one', { name: 'all', projectIds: [project.id, 'unknown'] })
    expect((await store.list('two')).projects).toEqual([])
    await expect(store.save('two', project.id, projectFields(base))).rejects.toThrow(/not saved/)

    for (let index = 0; index < 35; index += 1) {
      await store.record({ id: `run${index}`, serverId: 'one', projectId: project.id })
    }
    expect((await store.list('one')).history).toHaveLength(30)
    await store.remove('one', project.id)
    const after = await store.list('one')
    expect(after).toMatchObject({ projects: [], history: [], groups: [{ projectIds: [] }] })
  })
})
