import { protectedResourceMetadata } from '@novafit/mcp/src/http'
import { getConfig } from '@/config'

export const dynamic = 'force-dynamic'

/** RFC 9728: tells Claude which authorization server (Supabase Auth) issues tokens for /mcp. */
export function GET() {
  return Response.json(protectedResourceMetadata(getConfig()), {
    headers: { 'cache-control': 'public, max-age=300' },
  })
}
