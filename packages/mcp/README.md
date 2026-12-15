# @novafit/mcp

Read-only MCP server (stdio) that exposes NovaFit data to Claude Desktop / Claude Code.
Uses the Supabase **service-role** key, so it sees everything — it never writes (no insert/update/delete/rpc anywhere).

## Tools
| Tool | Purpose |
|---|---|
| `list_tables`, `query_table` | Generic allow-listed read of 17 tables (filters, order, limit ≤1000) |
| `list_members`, `get_member`, `get_expiring_plans` | Members with *computed* plan status (same rules as the admin app) |
| `get_attendance_summary` | Check-ins per day/weekday/hour, top members |
| `get_inventory` | Stock, margins, stock value, low-stock |
| `get_sales_summary`, `get_plan_revenue_summary`, `get_expenses_summary`, `get_profit_and_loss`, `get_cash_register_sessions` | Finance, in C$, Managua days |

## Claude Desktop config (`claude_desktop_config.json`)
```json
{
  "mcpServers": {
    "novafit": {
      "command": "/absolute/path/to/node_modules/.bin/tsx",
      "args": ["/absolute/path/to/novafit/packages/mcp/src/index.ts"],
      "env": {
        "NOVAFIT_SUPABASE_URL": "https://<project>.supabase.co",
        "NOVAFIT_SUPABASE_SECRET_KEY": "<service-role key>"
      }
    }
  }
}
```
Claude Code: `claude mcp add novafit -e NOVAFIT_SUPABASE_URL=... -e NOVAFIT_SUPABASE_SECRET_KEY=... -- npx tsx packages/mcp/src/index.ts`

Debug with `npm run --prefix packages/mcp inspect`.

## Notes
- Point it at **dev** first; the key bypasses RLS.
- `staff.auth_user_id`, sessions and role internals are not exposed.
- Deleted rows are hidden unless `include_deleted` is set.
