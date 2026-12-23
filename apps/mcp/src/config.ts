import type { McpHttpConfig } from '@novafit/mcp/src/http'

function required(name: string): string {
  const v = process.env[name]
  if (!v) throw new Error(`Missing required environment variable ${name}`)
  return v
}

const list = (v: string | undefined): string[] =>
  (v ?? '').split(',').map((s) => s.trim()).filter(Boolean)

/**
 * Read lazily (per request) so a missing variable fails the request clearly instead of breaking
 * the build. No service-role key is needed or accepted here: data is read as the signed-in user.
 */
export function getConfig(): McpHttpConfig {
  const clientIds = list(process.env['MCP_ALLOWED_CLIENT_IDS'])
  if (process.env['VERCEL_ENV'] === 'production' && clientIds.length === 0) {
    throw new Error('MCP_ALLOWED_CLIENT_IDS must be set in production (the OAuth client id registered for Claude).')
  }
  return {
    supabaseUrl: required('NEXT_PUBLIC_SUPABASE_URL').replace(/\/$/, ''),
    publishableKey: required('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'),
    publicBaseUrl: required('MCP_PUBLIC_URL').replace(/\/$/, ''),
    allowedProfiles: list(process.env['MCP_ALLOWED_PROFILES']).length
      ? list(process.env['MCP_ALLOWED_PROFILES'])
      : ['Global Admin'],
    allowedClientIds: clientIds,
  }
}
