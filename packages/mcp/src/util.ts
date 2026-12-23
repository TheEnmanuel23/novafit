import { getManaguaDayRange, getTodayYYYYMMDD } from '@novafit/supabase/src/utils/date'

export type ToolResult = { content: { type: 'text'; text: string }[]; isError?: boolean }

/** Hard cap so one broad query can't flood the model's context (or a serverless response). */
const MAX_RESULT_CHARS = 200_000

export function ok(data: unknown): ToolResult {
  let text = JSON.stringify(data, null, 1)
  if (text.length > MAX_RESULT_CHARS) {
    text =
      text.slice(0, MAX_RESULT_CHARS) +
      `\n… [truncated: result exceeded ${MAX_RESULT_CHARS} characters. Narrow the date range or filters, or lower the limit.]`
  }
  return { content: [{ type: 'text', text }] }
}

export function fail(err: unknown): ToolResult {
  const msg = err instanceof Error ? err.message : String(err)
  return { content: [{ type: 'text', text: `Error: ${msg}` }], isError: true }
}

/** Wrap a handler so thrown errors become MCP tool errors instead of crashing the server. */
export function safe<A>(fn: (args: A) => Promise<unknown>) {
  return async (args: A): Promise<ToolResult> => {
    try {
      return ok(await fn(args))
    } catch (e) {
      return fail(e)
    }
  }
}

export const round2 = (n: number) => Math.round(n * 100) / 100

/**
 * Resolve an inclusive [from, to] range of Managua calendar days (YYYY-MM-DD) to UTC instants.
 * Defaults to the current month in Nicaragua time.
 */
export function resolveRange(from?: string, to?: string): { from: string; to: string; startISO: string; endISO: string } {
  const today = getTodayYYYYMMDD()
  const f = from ?? `${today.slice(0, 8)}01`
  const t = to ?? today
  return {
    from: f,
    to: t,
    startISO: getManaguaDayRange(f).start.toISOString(),
    endISO: getManaguaDayRange(t).end.toISOString(),
  }
}
