// The MCP server an AI app starts. It knows the tools and nothing else: every call
// goes to the CSC that is open, which checks it and does the work.
import { readFile } from 'node:fs/promises'
import { connect } from 'node:net'
import { join } from 'node:path'
import { McpServer } from '@modelcontextprotocol/server'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { ADDRESS_FILE, CLOSED, lineReader, VERSION } from '../shared/mcp/protocol.js'
import { INSTRUCTIONS, TOOLS } from '../shared/mcp/tools.js'

const directory = process.env.CSC_USER_DATA ?? ''
const token = process.env.CSC_MCP_TOKEN ?? ''

/** One connection for as long as CSC stays open. CSC drops waiting questions when it ends. */
let link = null

async function open() {
  if (link) return link
  const { address } = JSON.parse(await readFile(join(directory, ADDRESS_FILE), 'utf8'))
  const socket = await new Promise((resolve, reject) => {
    const attempt = connect(address)
    attempt.once('connect', () => resolve(attempt))
    attempt.once('error', reject)
  })
  const waiting = new Map()
  let next = 0
  const lost = () => {
    if (link?.socket === socket) link = null
    for (const resolve of waiting.values()) resolve({ error: true, text: CLOSED })
    waiting.clear()
    socket.destroy()
  }
  socket.setEncoding('utf8')
  socket.on('error', lost)
  socket.on('close', lost)
  socket.on(
    'data',
    lineReader((line) => {
      let message
      try {
        message = JSON.parse(line)
      } catch {
        return lost()
      }
      waiting.get(message.id)?.(message)
      waiting.delete(message.id)
    }, lost),
  )
  link = {
    socket,
    ask(tool, args) {
      const id = (next += 1)
      return new Promise((resolve) => {
        waiting.set(id, resolve)
        socket.write(`${JSON.stringify({ version: VERSION, id, token, tool, args })}\n`)
      })
    },
  }
  return link
}

async function forward(tool, args) {
  let reply
  try {
    reply = await (await open()).ask(tool, args)
  } catch {
    reply = { error: true, text: CLOSED }
  }
  return { content: [{ type: 'text', text: String(reply.text) }], isError: Boolean(reply.error) }
}

serveStdio(() => {
  const server = new McpServer(
    { name: 'csc', title: 'CSC (Central Server Control)', version: '1.0.0' },
    { instructions: INSTRUCTIONS },
  )
  for (const [name, tool] of Object.entries(TOOLS)) {
    server.registerTool(
      name,
      { description: tool.description, inputSchema: tool.input, annotations: tool.annotations },
      (args) => forward(name, args),
    )
  }
  return server
})
