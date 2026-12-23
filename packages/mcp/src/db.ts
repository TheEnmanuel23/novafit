import { createClient, type SupabaseClient } from '@supabase/supabase-js'

/** Per-request provider of the Supabase client every tool reads through. */
export type Db = () => SupabaseClient

const AUTH_OPTS = { auth: { persistSession: false, autoRefreshToken: false } } as const

/**
 * Local (stdio) mode: service-role client, bypasses RLS. Only for your own machine.
 * The remote server never uses this — it reads as the signed-in user, under RLS.
 */
export function serviceDb(): Db {
  let client: SupabaseClient | null = null
  return () => {
    if (client) return client
    const url = process.env['NOVAFIT_SUPABASE_URL'] ?? process.env['NEXT_PUBLIC_SUPABASE_URL']
    const key = process.env['NOVAFIT_SUPABASE_SECRET_KEY'] ?? process.env['SUPABASE_SECRET_KEY']
    if (!url || !key) {
      throw new Error(
        'Missing NOVAFIT_SUPABASE_URL and NOVAFIT_SUPABASE_SECRET_KEY (service-role key) in the MCP server environment.'
      )
    }
    client = createClient(url, key, AUTH_OPTS)
    return client
  }
}

/**
 * Remote mode: publishable key + the caller's own access token. Postgres evaluates every query as
 * that user (role `authenticated`, auth.uid() = staff), so RLS is the data boundary and no
 * privileged key exists on the server.
 */
export function userDb(url: string, publishableKey: string, accessToken: string): Db {
  const client = createClient(url, publishableKey, {
    ...AUTH_OPTS,
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  })
  return () => client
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
