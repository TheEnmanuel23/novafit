import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { getDb } from '../db.js'
import { TABLES, TABLE_NAMES } from '../catalog.js'
import { safe } from '../util.js'

const filterSchema = z.object({
  column: z.string(),
  op: z.enum(['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'like', 'ilike', 'in', 'is_null', 'not_null']),
  value: z
    .union([z.string(), z.number(), z.boolean(), z.array(z.union([z.string(), z.number()]))])
    .optional()
    .describe('Omit for is_null / not_null. Array for "in". Use % wildcards with like/ilike.'),
})

export function registerGeneric(server: McpServer) {
  server.registerTool(
    'list_tables',
    {
      title: 'List NovaFit tables',
      description:
        'Lists every table readable through query_table, with description and columns. Call this first when unsure what data exists.',
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    safe(async () =>
      Object.entries(TABLES).map(([name, t]) => ({
        table: name,
        description: t.description,
        columns: t.columns,
        soft_delete: !!t.softDelete,
      }))
    )
  )

  server.registerTool(
    'query_table',
    {
      title: 'Query a table',
      description:
        'Generic read-only query over an allow-listed table with filters, ordering and a row limit (max 1000). ' +
        'Rows flagged deleted=true are hidden unless include_deleted is true. ' +
        'Prefer the specialised tools (list_members, get_inventory, get_sales_summary…) for computed answers; use this for ad-hoc lookups. ' +
        'Timestamps are UTC ISO strings (business timezone is America/Managua, UTC-6).',
      inputSchema: {
        table: z.enum(TABLE_NAMES),
        columns: z.array(z.string()).optional().describe('Subset of columns; default all allowed columns.'),
        filters: z.array(filterSchema).optional(),
        order_by: z.string().optional(),
        ascending: z.boolean().optional().describe('Default false (newest/highest first).'),
        limit: z.number().int().min(1).max(1000).optional().describe('Default 100.'),
        include_deleted: z.boolean().optional(),
      },
      annotations: { readOnlyHint: true },
    },
    safe(async (a) => {
      const def = TABLES[a.table]
      if (!def) throw new Error(`Unknown table ${a.table}`)
      const allowed = new Set(def.columns)
      const check = (c: string) => {
        if (!allowed.has(c)) throw new Error(`Column "${c}" is not available on ${a.table}. Allowed: ${def.columns.join(', ')}`)
        return c
      }

      const cols = (a.columns?.length ? a.columns : def.columns).map(check)
      let q = getDb().from(a.table).select(cols.join(','))
      if (def.softDelete && !a.include_deleted) q = q.eq('deleted', false)

      for (const f of a.filters ?? []) {
        const col = check(f.column)
        const v = f.value
        switch (f.op) {
          case 'is_null': q = q.is(col, null); break
          case 'not_null': q = q.not(col, 'is', null); break
          case 'in':
            if (!Array.isArray(v)) throw new Error('"in" needs an array value')
            q = q.in(col, v); break
          default:
            if (v === undefined || Array.isArray(v)) throw new Error(`"${f.op}" needs a scalar value`)
            switch (f.op) {
              case 'eq': q = q.eq(col, v); break
              case 'neq': q = q.neq(col, v); break
              case 'gt': q = q.gt(col, v); break
              case 'gte': q = q.gte(col, v); break
              case 'lt': q = q.lt(col, v); break
              case 'lte': q = q.lte(col, v); break
              case 'like': q = q.like(col, String(v)); break
              case 'ilike': q = q.ilike(col, String(v)); break
            }
        }
      }

      const orderBy = a.order_by ? check(a.order_by) : def.orderBy
      q = q.order(orderBy, { ascending: a.ascending ?? false }).limit(a.limit ?? 100)

      const { data, error } = await q
      if (error) throw new Error(error.message)
      return { table: a.table, count: data?.length ?? 0, rows: data }
    })
  )
}
