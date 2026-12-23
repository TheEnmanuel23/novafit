#!/usr/bin/env -S npx tsx
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { buildServer } from './server'
import { serviceDb } from './db'

async function main() {
  const server = buildServer(serviceDb())
  await server.connect(new StdioServerTransport())
  // stdout is the protocol channel — log to stderr only.
  console.error('[novafit-mcp] ready (read-only)')
}

main().catch((e) => {
  console.error('[novafit-mcp] fatal:', e)
  process.exit(1)
})
