// Launches the built app, opens every tab and fails on any console error.
// On Linux without a display, run it under xvfb-run.
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { _electron as electron } from 'playwright'

// Accepts connections and never speaks, so that a connection attempt stays open.
const silent = createServer((socket) => socket.on('error', () => {}))
await new Promise((resolve) => silent.listen(0, '127.0.0.1', resolve))
silent.unref()

const data = await mkdtemp(join(tmpdir(), 'csc-smoke-'))
await writeFile(
  join(data, 'servers.json'),
  JSON.stringify([
    { id: 'demo', name: 'سيرفر التجربة', host: '127.0.0.1', port: silent.address().port, username: 'deploy', auth: 'auto' },
  ]),
)

// Chromium refuses to sandbox itself as root, as in a container. The app never sets this.
const args = process.getuid?.() === 0 ? ['--no-sandbox', '--disable-gpu'] : []
// CSC_APP is the executable of a packaged build. Without it the source build is launched.
const executablePath = process.env.CSC_APP
const app = await electron.launch({
  executablePath,
  args: executablePath ? args : [...args, '.'],
  env: { ...process.env, CSC_USER_DATA: data },
})
const problems = []
const shot = async (page, name) => {
  if (process.env.CSC_SCREENSHOTS) {
    await page.screenshot({ path: join(process.env.CSC_SCREENSHOTS, `${name}.png`) })
  }
}

try {
  const page = await app.firstWindow()
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') problems.push(message.text())
  })
  page.on('pageerror', (error) => problems.push(error.message))
  await page.reload()

  await page.getByRole('heading', { name: 'Servers', level: 1 }).waitFor()
  await shot(page, 'home')

  await page.getByRole('navigation', { name: 'Servers' }).getByRole('button').click()
  const tabs = page.getByRole('navigation', { name: 'Server sections' }).getByRole('button')
  assert.equal(await tabs.count(), 10)
  for (let index = 0; index < 10; index += 1) {
    const label = (await tabs.nth(index).innerText()).trim()
    await tabs.nth(index).click()
    await page.getByRole('heading', { name: label, level: 2 }).waitFor()
    if (label === 'Overview') await shot(page, 'server')
  }

  await page.getByRole('button', { name: 'Connect' }).click()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('button', { name: 'Connect' }).waitFor()

  // AI access: turn it on, then reach it the way an AI app does, with the program itself.
  await page.getByRole('button', { name: 'AI access' }).click()
  await page.getByRole('heading', { name: 'AI access', level: 1 }).waitFor()
  await page.getByRole('checkbox', { name: 'Off' }).click()
  await page.getByRole('group', { name: /AI access to/ }).getByRole('button', { name: 'Read and act' }).click()
  await page.getByRole('button', { name: 'Add Cursor or other' }).click()
  const settings = JSON.parse(await page.locator('.ai-code').innerText()).mcpServers.csc
  await page.getByRole('button', { name: 'Done' }).click()
  const ai = new Client({ name: 'csc-smoke', version: '1.0.0' })
  await ai.connect(new StdioClientTransport({ command: settings.command, args: settings.args, env: settings.env }))
  try {
    assert.ok((await ai.listTools()).tools.some((tool) => tool.name === 'list_servers'))
    const listed = await ai.callTool({ name: 'list_servers', arguments: {} })
    assert.match(listed.content[0].text, /سيرفر التجربة/)

    // A change waits for the person in the window.
    const asking = ai.callTool({
      name: 'run_command',
      arguments: { server_id: 'demo', command: 'cd /var/www/shop\ngit pull && pm2 restart shop', sudo: true },
    })
    const question = page.getByRole('dialog', { name: 'Run a command as root' })
    await question.getByRole('button', { name: 'Allow once' }).waitFor()
    await page.waitForTimeout(900)
    await shot(page, 'ai-approval')
    await question.getByRole('button', { name: 'Deny' }).click()
    assert.match((await asking).content[0].text, /"state": "denied"/)
  } finally {
    await ai.close()
  }
  await page.getByText('list_servers').waitFor()
  await page.getByRole('heading', { name: 'Changes asked for' }).waitFor()
  await shot(page, 'ai-access')

  const refused = await page.evaluate(() => window.csc.invoke('shell:run', {}))
  assert.equal(refused.error.code, 'INVALID_INPUT')
  const listed = await page.evaluate(() => window.csc.invoke('servers:list'))
  assert.equal(listed.data.length, 1)
  assert.equal(await page.evaluate(() => typeof window.require + typeof window.process), 'undefinedundefined')

  assert.deepEqual(problems, [])
  console.log('Smoke test passed.')
} finally {
  await app.close()
  await rm(data, { recursive: true, force: true })
}
