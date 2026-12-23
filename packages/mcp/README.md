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

---

# Remote mode (claude.ai, phone, any Claude client)

`apps/mcp` deploys this package to Vercel as an authenticated HTTPS endpoint (`/mcp`).

**Security model**
- **No privileged key on the server.** It reads Supabase as the signed-in user (their OAuth access token + the publishable key), so Postgres RLS is the data boundary. Deactivating a staff account cuts access at once.
- **OAuth 2.1 via Supabase Auth** is the authorization server; you sign in with your normal NovaFit staff login on the admin app's `/oauth/consent` page.
- Every request: signature (ES256/RS256 only), issuer, audience, expiry, issued-to-an-OAuth-client (`client_id`), client on the allow-list, then an **active staff** member whose profile is in `MCP_ALLOWED_PROFILES` (default `Global Admin`).
- Read-only tools only; result size capped; audit log line per call (user, client, tool name — never arguments).

## Setup checklist (do per environment: dev first, then prod)

**1. Supabase → Authentication**
- **JWT Signing Keys**: use an asymmetric key (ES256 or RS256). HS256 tokens are rejected on purpose.
- **URL Configuration → Site URL**: must be the **admin app** URL (the consent page lives there).
- **OAuth Server**: enable *OAuth 2.1 server*, authorization path `/oauth/consent`, leave **dynamic registration OFF**.
- **OAuth Apps → Add client**: name `Claude`, type *confidential*, token endpoint auth method `client_secret_post` (Claude sends the secret in the body; `client_secret_basic` is rejected), redirect URI = the callback Claude shows in its connector dialog (`https://claude.ai/api/mcp/auth_callback` at time of writing). Save the **client id** and **secret** (shown once).

**2. Vercel**: new project from this repo, *Root Directory* `apps/mcp`. Env vars:

| Variable | Value |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `https://<ref>.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | publishable key (**not** the secret key) |
| `MCP_PUBLIC_URL` | the deployment's public origin, e.g. `https://novafit-mcp.vercel.app` |
| `MCP_ALLOWED_CLIENT_IDS` | the Claude OAuth client id (required in production) |
| `MCP_ALLOWED_PROFILES` | optional, comma-separated, default `Global Admin` |

**3. Deploy the admin app** (it now serves `/oauth/consent`).

**4. Claude**: Settings → Connectors → *Add custom connector* → URL `https://<mcp-domain>/mcp`; under *Advanced* paste the client id and secret. Approve on the NovaFit consent screen. It then also works in the Claude mobile app.

**Revoking**: deactivate the staff account, or delete the OAuth client in Supabase.

## Local checks
```bash
npm test --prefix packages/mcp      # token verification + auth gate + read-only tools
npm run build --prefix apps/mcp
```
