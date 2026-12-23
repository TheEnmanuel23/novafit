import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { fetchAll, type Db } from '../db'
import { safe, round2, resolveRange } from '../util'

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
const rangeShape = {
  from: ymd.optional().describe('Managua calendar day, inclusive. Default: first day of current month.'),
  to: ymd.optional().describe('Managua calendar day, inclusive. Default: today.'),
}

const managuaDay = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Managua' }).format(new Date(iso))

function bump(map: Record<string, { count: number; total: number }>, key: string, amount: number) {
  const e = (map[key] ??= { count: 0, total: 0 })
  e.count += 1
  e.total = round2(e.total + amount)
}

/** C$ actually charged for a plan purchase; older plans only have the amount on their transaction. */
function chargedAmount(tx: Record<string, any>): number {
  return Number(tx['member_plan']?.amount_charged ?? tx['amount_paid'])
}

export function registerFinance(server: McpServer, db: Db) {
  server.registerTool(
    'get_sales_summary',
    {
      title: 'Sales summary',
      description:
        'POS sales for a date range (C$): revenue, discounts, cost of goods and gross profit, grouped by day, payment method, staff and top products. Excludes deleted sales. Credit sales are reported separately from paid.',
      inputSchema: { ...rangeShape, top_n: z.number().int().min(1).max(50).optional() },
      annotations: { readOnlyHint: true },
    },
    safe(async (a) => {
      const r = resolveRange(a.from, a.to)
      const sales = await fetchAll<Record<string, any>>((f, t) =>
        db().from('sales')
          .select('id, sale_date, total, discount, payment_status, payment_method:payment_methods(name), staff:staff!assigned_staff_id(name), items:sale_items(product_name, quantity, unit_price, unit_cost, subtotal)')
          .eq('deleted', false).gte('sale_date', r.startISO).lte('sale_date', r.endISO).order('sale_date').range(f, t) as any
      )
      const perDay: Record<string, { count: number; total: number }> = {}
      const perMethod: typeof perDay = {}
      const perStaff: typeof perDay = {}
      const perProduct: Record<string, { quantity: number; revenue: number; profit: number }> = {}
      let revenue = 0, discount = 0, cogs = 0, paid = 0, credit = 0
      for (const s of sales) {
        const total = Number(s['total'])
        revenue += total; discount += Number(s['discount'])
        if (s['payment_status'] === 'credit') credit += total; else paid += total
        bump(perDay, managuaDay(s['sale_date']), total)
        bump(perMethod, s['payment_method']?.name ?? 'Sin método', total)
        bump(perStaff, s['staff']?.name ?? 'Sin asignar', total)
        for (const i of s['items'] ?? []) {
          const q = Number(i.quantity), sub = Number(i.subtotal), cost = q * Number(i.unit_cost)
          cogs += cost
          const p = (perProduct[i.product_name] ??= { quantity: 0, revenue: 0, profit: 0 })
          p.quantity = round2(p.quantity + q); p.revenue = round2(p.revenue + sub); p.profit = round2(p.profit + sub - cost)
        }
      }
      const top = Object.entries(perProduct).sort((x, y) => y[1].revenue - x[1].revenue).slice(0, a.top_n ?? 10)
      return {
        currency: 'C$', range: { from: r.from, to: r.to },
        sales_count: sales.length, revenue: round2(revenue), paid: round2(paid), on_credit: round2(credit),
        discounts: round2(discount), cost_of_goods: round2(cogs), gross_profit_on_items: round2(revenue - cogs),
        avg_ticket: sales.length ? round2(revenue / sales.length) : 0,
        per_day: perDay, per_payment_method: perMethod, per_staff: perStaff,
        top_products: top.map(([name, v]) => ({ name, ...v })),
      }
    })
  )

  server.registerTool(
    'get_plan_revenue_summary',
    {
      title: 'Plan sales (memberships) summary',
      description: 'Membership purchases/recharges for a date range (C$): income actually charged, discounts and count per plan and per day. Plans bought before amounts were recorded use the amount on their transaction.',
      inputSchema: { ...rangeShape },
      annotations: { readOnlyHint: true },
    },
    safe(async (a) => {
      const r = resolveRange(a.from, a.to)
      const rows = await fetchAll<Record<string, any>>((f, t) =>
        db().from('transactions')
          .select('created_at, member_id, amount_paid, visits_added, plan:plans(description, key), member_plan:member_plans!member_plan_id(amount_charged, discount_amount)')
          .gte('created_at', r.startISO).lte('created_at', r.endISO).order('created_at').range(f, t) as any
      )
      const perPlan: Record<string, { count: number; total: number }> = {}
      const perDay: typeof perPlan = {}
      let total = 0, discounts = 0
      for (const x of rows) {
        const amt = chargedAmount(x); total += amt; discounts += Number(x['member_plan']?.discount_amount ?? 0)
        bump(perPlan, x['plan']?.description ?? 'Desconocido', amt)
        bump(perDay, managuaDay(x['created_at']), amt)
      }
      return {
        currency: 'C$', range: { from: r.from, to: r.to },
        purchases: rows.length, total_income: round2(total), discounts: round2(discounts),
        unique_members: new Set(rows.map((x) => x['member_id'])).size,
        per_plan: perPlan, per_day: perDay,
      }
    })
  )

  server.registerTool(
    'get_expenses_summary',
    {
      title: 'Expenses summary',
      description: 'Expenses (gastos) for a date range (C$) grouped by category, day and payment method. Credit expenses are "por pagar".',
      inputSchema: { ...rangeShape },
      annotations: { readOnlyHint: true },
    },
    safe(async (a) => {
      const r = resolveRange(a.from, a.to)
      const rows = await fetchAll<Record<string, any>>((f, t) =>
        db().from('expenses')
          .select('expense_date, concept, total, payment_status, category:expense_categories(name), payment_method:payment_methods(name)')
          .eq('deleted', false).gte('expense_date', r.startISO).lte('expense_date', r.endISO).order('expense_date').range(f, t) as any
      )
      const perCat: Record<string, { count: number; total: number }> = {}
      const perDay: typeof perCat = {}
      const perMethod: typeof perCat = {}
      let total = 0, paid = 0, credit = 0
      for (const e of rows) {
        const amt = Number(e['total']); total += amt
        if (e['payment_status'] === 'credit') credit += amt; else paid += amt
        bump(perCat, e['category']?.name ?? 'Sin categoría', amt)
        bump(perDay, managuaDay(e['expense_date']), amt)
        bump(perMethod, e['payment_method']?.name ?? 'Sin método', amt)
      }
      return {
        currency: 'C$', range: { from: r.from, to: r.to },
        count: rows.length, total: round2(total), paid: round2(paid), payable_on_credit: round2(credit),
        per_category: perCat, per_day: perDay, per_payment_method: perMethod,
        largest: [...rows].sort((x, y) => Number(y['total']) - Number(x['total'])).slice(0, 10)
          .map((e) => ({ date: managuaDay(e['expense_date']), concept: e['concept'], total: Number(e['total']), category: e['category']?.name ?? null })),
      }
    })
  )

  server.registerTool(
    'get_profit_and_loss',
    {
      title: 'Profit & loss',
      description: 'Simple P&L for a date range (C$): membership income + other sales − expenses. Sales that paid for a plan count once, as membership. Credit sales/expenses are shown separately so cash view and accrual view can both be read.',
      inputSchema: { ...rangeShape },
      annotations: { readOnlyHint: true },
    },
    safe(async (a) => {
      const r = resolveRange(a.from, a.to)
      const client = db()
      const [tx, sales, exp] = await Promise.all([
        fetchAll<any>((f, t) => client.from('transactions').select('amount_paid, member_plan:member_plans!member_plan_id(amount_charged)').gte('created_at', r.startISO).lte('created_at', r.endISO).range(f, t) as any),
        fetchAll<any>((f, t) => client.from('sales').select('total, payment_status').eq('deleted', false).is('member_plan_id', null).gte('sale_date', r.startISO).lte('sale_date', r.endISO).range(f, t) as any),
        fetchAll<any>((f, t) => client.from('expenses').select('total, payment_status').eq('deleted', false).gte('expense_date', r.startISO).lte('expense_date', r.endISO).range(f, t) as any),
      ])
      const sum = (xs: any[], k: string, status?: string) => xs.filter((x) => !status || x.payment_status === status).reduce((n, x) => n + Number(x[k]), 0)
      const membership = tx.reduce((n, x) => n + chargedAmount(x), 0)
      const salesPaid = sum(sales, 'total', 'paid'), salesCredit = sum(sales, 'total', 'credit')
      const expPaid = sum(exp, 'total', 'paid'), expCredit = sum(exp, 'total', 'credit')
      return {
        currency: 'C$', range: { from: r.from, to: r.to },
        income: { memberships: round2(membership), product_sales_paid: round2(salesPaid), product_sales_on_credit_receivable: round2(salesCredit) },
        expenses: { paid: round2(expPaid), on_credit_payable: round2(expCredit) },
        net_cash_basis: round2(membership + salesPaid - expPaid),
        net_accrual_basis: round2(membership + salesPaid + salesCredit - expPaid - expCredit),
      }
    })
  )

  server.registerTool(
    'get_cash_register_sessions',
    {
      title: 'Cash register shifts',
      description: 'Cierres de caja in a date range (by opened_at): opening, sales, expenses, expected vs counted cash and difference. Includes who opened/closed.',
      inputSchema: { ...rangeShape, status: z.enum(['open', 'closed']).optional() },
      annotations: { readOnlyHint: true },
    },
    safe(async (a) => {
      const r = resolveRange(a.from, a.to)
      let q = db().from('cash_register_sessions')
        .select('id, status, opening_amount, cash_sales_total, other_sales_total, total_sales, cash_expenses_total, other_expenses_total, total_expenses, expected_cash_amount, counted_cash_amount, difference_amount, notes, opened_at, closed_at, opened_staff:staff!opened_by(name), closed_staff:staff!closed_by(name)')
        .gte('opened_at', r.startISO).lte('opened_at', r.endISO).order('opened_at', { ascending: false }).limit(500)
      if (a.status) q = q.eq('status', a.status)
      const { data, error } = await q
      if (error) throw new Error(error.message)
      return { currency: 'C$', range: { from: r.from, to: r.to }, count: data?.length ?? 0, sessions: data }
    })
  )
}
