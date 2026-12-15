import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { registerGeneric } from './tools/generic.js'
import { registerMembers } from './tools/members.js'
import { registerInventory } from './tools/inventory.js'
import { registerFinance } from './tools/finance.js'

export function buildServer(): McpServer {
  const server = new McpServer(
    { name: 'novafit', version: '0.1.0' },
    {
      instructions:
        'NovaFit gym management data (read-only). Business timezone: America/Managua (UTC-6). Currency: Nicaraguan córdoba (C$). ' +
        'Plan keys: day, biweek, month (Mensual), custom. A member is "active" only if their plan is not expired, has visits left and has started — use list_members rather than reading member_plans.status directly. ' +
        'Data contains member personal information; do not repeat phone numbers or emails beyond what the user needs.',
    }
  )
  registerGeneric(server)
  registerMembers(server)
  registerInventory(server)
  registerFinance(server)
  return server
}
