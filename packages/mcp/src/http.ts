import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { assertAllowedStaff, AuthError, createTokenVerifier, type Principal } from './auth'
import { userDb, type Db } from './db'
import { buildServer } from './server'

export interface McpHttpConfig {
  /** https://<ref>.supabase.co */
  supabaseUrl: string
  publishableKey: string
  /** Public origin of this deployment, e.g. https://novafit-mcp.vercel.app (no trailing slash). */
  publicBaseUrl: string
  /** Staff profile names allowed to connect. Default: Global Admin only. */
  allowedProfiles: string[]
  allowedClientIds?: string[]
  /** Test seams. */
  verify?: (token: string) => Promise<Principal>
  dbFor?: (accessToken: string) => Db
}

const MAX_BODY_BYTES = 256 * 1024

export const PROTECTED_RESOURCE_PATH = '/.well-known/oauth-protected-resource'

/** RFC 9728 metadata: tells the client which authorization server issues tokens for this resource. */
export function protectedResourceMetadata(cfg: Pick<McpHttpConfig, 'publicBaseUrl' | 'supabaseUrl'>) {
  return {
    resource: `${cfg.publicBaseUrl}/mcp`,
    authorization_servers: [`${cfg.supabaseUrl.replace(/\/$/, '')}/auth/v1`],
    bearer_methods_supported: ['header'],
    resource_name: 'NovaFit',
  }
}

function challenge(cfg: McpHttpConfig, error?: string): string {
  const meta = `resource_metadata="${cfg.publicBaseUrl}${PROTECTED_RESOURCE_PATH}"`
  return error ? `Bearer error="${error}", ${meta}` : `Bearer ${meta}`
}

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers },
  })
}

/** Names the tool/method for the audit log; never logs arguments (they can contain personal data). */
async function describeCall(req: Request): Promise<string> {
  try {
    const body = (await req.clone().json()) as { method?: string; params?: { name?: string } } | unknown[]
    const one = Array.isArray(body) ? body[0] : body
    const m = (one as { method?: string; params?: { name?: string } } | undefined)
    return m?.method === 'tools/call' ? `tools/call:${m.params?.name ?? '?'}` : (m?.method ?? 'unknown')
  } catch {
    return 'unparsed'
  }
}

export async function handleMcpRequest(req: Request, cfg: McpHttpConfig): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { allow: 'POST, OPTIONS' } })
  // Stateless server: no server-initiated stream, no sessions to delete.
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' }, { allow: 'POST, OPTIONS' })

  const declared = Number(req.headers.get('content-length') ?? 0)
  if (declared > MAX_BODY_BYTES) return json(413, { error: 'Request too large' })

  const header = req.headers.get('authorization') ?? ''
  const token = /^Bearer\s+(.+)$/i.exec(header)?.[1]
  if (!token) {
    return json(401, { error: 'unauthorized' }, { 'www-authenticate': challenge(cfg) })
  }

  const verify = cfg.verify ?? createTokenVerifier({
    supabaseUrl: cfg.supabaseUrl,
    ...(cfg.allowedClientIds ? { allowedClientIds: cfg.allowedClientIds } : {}),
  })
  const dbFor = cfg.dbFor ?? ((t: string) => userDb(cfg.supabaseUrl, cfg.publishableKey, t))

  let principal: Principal
  const db = dbFor(token)
  try {
    principal = await verify(token)
    await assertAllowedStaff(db, principal.userId, cfg.allowedProfiles)
  } catch (e) {
    const status = e instanceof AuthError ? e.status : 401
    console.warn(JSON.stringify({ at: new Date().toISOString(), event: 'mcp_denied', status, reason: e instanceof Error ? e.message : 'error' }))
    return status === 403
      ? json(403, { error: 'forbidden', message: (e as Error).message })
      : json(401, { error: 'invalid_token' }, { 'www-authenticate': challenge(cfg, 'invalid_token') })
  }

  const call = await describeCall(req)
  console.info(JSON.stringify({ at: new Date().toISOString(), event: 'mcp_call', user: principal.userId, client: principal.clientId, call }))

  const server = buildServer(db)
  const transport = new WebStandardStreamableHTTPServerTransport({
    enableJsonResponse: true, // plain JSON, no SSE: fits serverless functions
  })
  await server.connect(transport)
  try {
    return await transport.handleRequest(req, {
      authInfo: { token, clientId: principal.clientId, scopes: [], extra: { userId: principal.userId } },
    })
  } finally {
    void server.close()
  }
}
