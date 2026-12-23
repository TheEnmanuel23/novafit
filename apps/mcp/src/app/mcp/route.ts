import { handleMcpRequest } from '@novafit/mcp/src/http'
import { getConfig } from '@/config'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

async function handle(request: Request): Promise<Response> {
  let config
  try {
    config = getConfig()
  } catch (e) {
    console.error('[mcp] misconfigured:', e instanceof Error ? e.message : e)
    return Response.json({ error: 'server_misconfigured' }, { status: 500 })
  }
  return handleMcpRequest(request, config)
}

export { handle as POST, handle as GET, handle as OPTIONS }
