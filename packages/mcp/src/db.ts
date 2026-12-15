import { createClient, type SupabaseClient } from '@supabase/supabase-js'

let client: SupabaseClient | null = null

/**
 * Service-role client (bypasses RLS). This server is READ-ONLY by construction:
 * no tool in this package calls insert/update/delete/rpc.
 */
export function getDb(): SupabaseClient {
  if (client) return client
  const url = process.env['NOVAFIT_SUPABASE_URL'] ?? process.env['NEXT_PUBLIC_SUPABASE_URL']
  const key = process.env['NOVAFIT_SUPABASE_SECRET_KEY'] ?? process.env['SUPABASE_SECRET_KEY']
  if (!url || !key) {
    throw new Error(
      'Missing NOVAFIT_SUPABASE_URL and NOVAFIT_SUPABASE_SECRET_KEY (service-role key) in the MCP server environment.'
    )
  }
  client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  return client
}

/** Fetch every row of a query by paging past PostgREST's 1000-row cap. */
export async function fetchAll<T>(
  build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  maxRows = 20000
): Promise<T[]> {
  const pageSize = 1000
  const rows: T[] = []
  for (let from = 0; from < maxRows; from += pageSize) {
    const { data, error } = await build(from, from + pageSize - 1)
    if (error) throw new Error(error.message)
    rows.push(...(data ?? []))
    if (!data || data.length < pageSize) break
  }
  return rows
}
