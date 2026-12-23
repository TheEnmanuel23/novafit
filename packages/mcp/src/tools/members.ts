import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { getAppDate, getTodayYYYYMMDD, toPeriodYYYYMMDD } from '@novafit/supabase/src/utils/date'
import { computeMemberState } from '@novafit/supabase/src/utils/member'
import { fetchAll, type Db } from '../db'
import { safe, resolveRange } from '../util'

const MEMBER_SELECT = `
  id, member_id, name, phone, email, username, date_of_birth, whatsapp_opt_in, created_at,
  member_plans (
    id, plan_id, visits_purchased, visits_used, starts_at, expiration_date, status, created_at,
    plan:plans ( id, key, description, price, visits_included, expiration_days )
  )
`

type PlanRow = {
  id: string; visits_purchased: number; visits_used: number; starts_at: string | null
  expiration_date: string; status: 'active' | 'expired'; created_at: string
  plan: { key: string; description: string; price: number } | null
}

function shapePlan(p: PlanRow & { visits_remaining?: number }) {
  return {
    plan: p.plan?.description ?? null,
    plan_key: p.plan?.key ?? null,
    price: p.plan?.price ?? null,
    starts_on: toPeriodYYYYMMDD(p.starts_at),
    expires_on: toPeriodYYYYMMDD(p.expiration_date),
    visits_purchased: p.visits_purchased,
    visits_used: p.visits_used,
    visits_remaining: p.visits_remaining ?? p.visits_purchased - p.visits_used,
  }
}

/** Load all non-deleted members with computed plan state (same logic as the admin app). */
async function loadMembersWithState(db: Db) {
  const now = await getAppDate()
  const rows = await fetchAll<Record<string, any>>((from, to) =>
    db().from('members').select(MEMBER_SELECT).eq('deleted', false).order('created_at').range(from, to) as any
  )
  return rows.map((m) => {
    const state = computeMemberState(m['member_plans'], now)
    return { m, state }
  })
}

export function registerMembers(server: McpServer, db: Db) {
  server.registerTool(
    'list_members',
    {
      title: 'List members with plan status',
      description:
        'Members with their COMPUTED plan state, using the same rules as the admin app (Managua calendar days, same-day grace). ' +
        'status: active | low_balance (<=3 visits left) | expired | scheduled (future start) | no_plan. ' +
        'plan_key filters on the active plan type: day | biweek | month | custom. ' +
        'Example: "active members with monthly plans" → status=active, plan_key=month (also include low_balance by omitting status and passing only_with_active_plan=true).',
      inputSchema: {
        status: z.enum(['active', 'low_balance', 'expired', 'scheduled', 'no_plan']).optional(),
        only_with_active_plan: z.boolean().optional().describe('Shortcut: status is active OR low_balance.'),
        plan_key: z.enum(['day', 'biweek', 'month', 'custom']).optional(),
        search: z.string().optional().describe('Matches name, username or phone.'),
        include_contact: z.boolean().optional().describe('Include phone/email (PII). Default true.'),
        limit: z.number().int().min(1).max(1000).optional().describe('Default 200.'),
      },
      annotations: { readOnlyHint: true },
    },
    safe(async (a) => {
      const all = await loadMembersWithState(db)
      const s = a.search?.toLowerCase()
      const withContact = a.include_contact ?? true

      const filtered = all.filter(({ m, state }) => {
        if (a.status && state.status !== a.status) return false
        if (a.only_with_active_plan && !state.active_plan) return false
        if (a.plan_key && state.active_plan?.plan?.key !== a.plan_key) return false
        if (s && !`${m['name']} ${m['username']} ${m['phone'] ?? ''}`.toLowerCase().includes(s)) return false
        return true
      })

      const limit = a.limit ?? 200
      return {
        today: getTodayYYYYMMDD(),
        total_matching: filtered.length,
        returned: Math.min(filtered.length, limit),
        members: filtered.slice(0, limit).map(({ m, state }) => ({
          member_id: m['member_id'],
          name: m['name'],
          username: m['username'],
          ...(withContact ? { phone: m['phone'], email: m['email'] } : {}),
          joined_on: String(m['created_at']).slice(0, 10),
          status: state.status,
          active_plan: state.active_plan ? shapePlan(state.active_plan as any) : null,
          scheduled_plans: state.scheduled_plans.map((p) => shapePlan(p as any)),
        })),
      }
    })
  )

  server.registerTool(
    'get_member',
    {
      title: 'Get one member in full',
      description: 'Full profile of one member (by member_id UUID, username like ABCD-1234, or name/phone fragment): plan history, recent attendance, purchases.',
      inputSchema: { query: z.string().describe('member_id, username, or part of name/phone') },
      annotations: { readOnlyHint: true },
    },
    safe(async ({ query }) => {
      const client = db()
      const isUuid = /^[0-9a-f-]{36}$/i.test(query)
      const base = client.from('members').select(MEMBER_SELECT).eq('deleted', false)
      const { data, error } = isUuid
        ? await base.eq('member_id', query).limit(5)
        : await base.or(`name.ilike.%${query.replace(/[,()]/g, ' ')}%,username.ilike.%${query.replace(/[,()]/g, ' ')}%,phone.ilike.%${query.replace(/[,()]/g, ' ')}%`).limit(5)
      if (error) throw new Error(error.message)
      if (!data?.length) return { found: 0 }
      if (data.length > 1) return { found: data.length, candidates: data.map((m: any) => ({ member_id: m.member_id, name: m.name, username: m.username })) }

      const m: any = data[0]
      const state = computeMemberState(m.member_plans, await getAppDate())
      const [att, tx] = await Promise.all([
        client.from('attendances').select('scanned_at, balance_before, balance_after').eq('member_id', m.member_id).order('scanned_at', { ascending: false }).limit(30),
        client.from('transactions').select('created_at, visits_added, amount_paid, plan_id').eq('member_id', m.member_id).order('created_at', { ascending: false }).limit(20),
      ])
      return {
        member: { member_id: m.member_id, name: m.name, username: m.username, phone: m.phone, email: m.email, date_of_birth: m.date_of_birth, whatsapp_opt_in: m.whatsapp_opt_in },
        status: state.status,
        active_plan: state.active_plan ? shapePlan(state.active_plan as any) : null,
        plan_history: [...m.member_plans].sort((x: any, y: any) => y.created_at.localeCompare(x.created_at)).map(shapePlan),
        recent_attendances: att.data ?? [],
        recent_purchases: tx.data ?? [],
      }
    })
  )

  server.registerTool(
    'get_expiring_plans',
    {
      title: 'Plans expiring soon',
      description: 'Active member plans whose expiration date falls within the next N days (Managua calendar days) — useful for renewal outreach.',
      inputSchema: { within_days: z.number().int().min(0).max(120).optional().describe('Default 7.') },
      annotations: { readOnlyHint: true },
    },
    safe(async ({ within_days }) => {
      const days = within_days ?? 7
      const today = getTodayYYYYMMDD()
      const limitDate = toPeriodYYYYMMDD(new Date(Date.parse(`${today}T00:00:00Z`) + days * 86400000))
      const all = await loadMembersWithState(db)
      const rows = all
        .filter(({ state }) => state.active_plan)
        .map(({ m, state }) => ({ m, p: shapePlan(state.active_plan as any) }))
        .filter(({ p }) => p.expires_on <= limitDate)
        .sort((x, y) => x.p.expires_on.localeCompare(y.p.expires_on))
        .map(({ m, p }) => ({ name: m['name'], username: m['username'], phone: m['phone'], ...p }))
      return { today, until: limitDate, count: rows.length, members: rows }
    })
  )

  server.registerTool(
    'get_attendance_summary',
    {
      title: 'Attendance summary',
      description: 'Check-in counts for a date range (Managua days, default current month): total, unique members, per day, per weekday/hour distribution and top members.',
      inputSchema: {
        from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        top_n: z.number().int().min(1).max(50).optional(),
      },
      annotations: { readOnlyHint: true },
    },
    safe(async (a) => {
      const r = resolveRange(a.from, a.to)
      const rows = await fetchAll<{ member_id: string; scanned_at: string }>((f, t) =>
        db().from('attendances').select('member_id, scanned_at').gte('scanned_at', r.startISO).lte('scanned_at', r.endISO).order('scanned_at').range(f, t) as any
      )
      const fmt = (d: string, o: Intl.DateTimeFormatOptions) =>
        new Intl.DateTimeFormat('en-US', { timeZone: 'America/Managua', ...o }).format(new Date(d))
      const perDay: Record<string, number> = {}
      const perWeekday: Record<string, number> = {}
      const perHour: Record<string, number> = {}
      const perMember: Record<string, number> = {}
      for (const x of rows) {
        const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Managua' }).format(new Date(x.scanned_at))
        perDay[day] = (perDay[day] ?? 0) + 1
        const wd = fmt(x.scanned_at, { weekday: 'long' }); perWeekday[wd] = (perWeekday[wd] ?? 0) + 1
        const hr = fmt(x.scanned_at, { hour: '2-digit', hour12: false }); perHour[hr] = (perHour[hr] ?? 0) + 1
        perMember[x.member_id] = (perMember[x.member_id] ?? 0) + 1
      }
      const topIds = Object.entries(perMember).sort((x, y) => y[1] - x[1]).slice(0, a.top_n ?? 10)
      const { data: names } = topIds.length
        ? await db().from('members').select('member_id, name, username').in('member_id', topIds.map(([id]) => id))
        : { data: [] as any[] }
      const nameOf = new Map((names ?? []).map((n: any) => [n.member_id, n]))
      return {
        range: { from: r.from, to: r.to },
        total_checkins: rows.length,
        unique_members: Object.keys(perMember).length,
        per_day: perDay,
        per_weekday: perWeekday,
        per_hour_managua: perHour,
        top_members: topIds.map(([id, visits]) => ({ name: nameOf.get(id)?.name, username: nameOf.get(id)?.username, visits })),
      }
    })
  )
}
