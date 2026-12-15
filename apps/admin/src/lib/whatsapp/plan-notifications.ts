import { createServiceClient } from '@novafit/supabase/src/server'
import { getMemberById } from '@novafit/supabase/src/queries/members'
import {
  formatLongDate,
  getAppDate,
  getTodayYYYYMMDD,
  parseDateEnd,
  parseDateOnly,
  toPeriodYYYYMMDD,
} from '@novafit/supabase/src/utils/date'
import {
  PLAN_TEMPLATES,
  WhatsAppClient,
  getWhatsAppConfig,
  normalizePhone,
  samePhone,
  type InboundMessage,
  type StatusUpdate,
} from '@novafit/whatsapp'

/** Service-role Supabase client (untyped, bypasses RLS). */
type Db = ReturnType<typeof createServiceClient>

interface MemberRow {
  member_id: string
  name: string
  username: string
  phone: string | null
  deleted?: boolean
  whatsapp_opt_in: boolean
  whatsapp_reminders?: boolean
}

interface PlanRow {
  id: string
  member_id: string
  plan_id: string
  visits_purchased: number
  visits_used: number
  starts_at: string
  expiration_date: string
  created_at?: string
  plan: { description: string | null; key: string | null } | null
  member: MemberRow | null
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Plan notifications over the WhatsApp Cloud API.
 * Runs server-side with the service role (no staff session in cron/webhook contexts).
 */

export type NotificationKind = 'plan_purchased' | 'plan_expiring' | 'plan_status'

export interface NotificationOutcome {
  status: 'sent' | 'skipped' | 'failed'
  reason?: string
  messageId?: string
}

/** Day passes are bought and used the same day, so they never get notifications. */
const SKIPPED_PLAN_KEYS = new Set(['day'])
const isDayPass = (key: string | null | undefined) => !!key && SKIPPED_PLAN_KEYS.has(key)

const STATUS_LABELS: Record<string, string> = {
  active: 'Activo',
  low_balance: 'Por agotarse',
  scheduled: 'Programado',
  expired: 'Expirado',
  no_plan: 'Sin plan',
}

const OPT_OUT_WORDS = ['BAJA', 'STOP', 'CANCELAR', 'DETENER']
const OPT_IN_WORDS = ['ALTA', 'SI', 'SÍ', 'ACEPTO', 'START']
const STATUS_WORDS = ['ESTADO', 'PLAN', 'MI PLAN', 'SALDO']

export function getWhatsAppClient(): WhatsAppClient | null {
  const config = getWhatsAppConfig()
  if (!config || !config.enabled) return null
  return new WhatsAppClient(config)
}

const DEFAULT_REMINDER_DAYS = 3

export interface ReminderSettings {
  days: number
  /** Plans that get reminders; null means every plan. */
  planIds: string[] | null
}

/**
 * Reminder settings, edited by staff in Settings > WhatsApp (business_settings).
 * Days fall back to WHATSAPP_EXPIRY_REMINDER_DAYS, then 3.
 */
export async function getReminderSettings(supabase: Db): Promise<ReminderSettings> {
  const { data } = await supabase
    .from('business_settings')
    .select('whatsapp_reminder_days, whatsapp_reminder_plan_ids')
    .eq('id', 1)
    .maybeSingle()

  const fromDb = Number(data?.whatsapp_reminder_days)
  const fromEnv = parseInt(process.env['WHATSAPP_EXPIRY_REMINDER_DAYS'] || '', 10)
  const days =
    Number.isInteger(fromDb) && fromDb >= 1
      ? fromDb
      : Number.isFinite(fromEnv) && fromEnv >= 1
        ? fromEnv
        : DEFAULT_REMINDER_DAYS

  const planIds: unknown = data?.whatsapp_reminder_plan_ids
  return { days, planIds: Array.isArray(planIds) ? (planIds as string[]) : null }
}

/**
 * Member portal link shown in messages (members log in there to see their plan and visits).
 * Uses NEXT_PUBLIC_MEMBER_APP_URL, the same variable as the admin QR/share link.
 */
export function getMemberAppUrl(): string {
  const base = process.env['NEXT_PUBLIC_MEMBER_APP_URL'] || 'https://app.novafitnic.com'
  return base.trim().replace(/\/+$/, '')
}

function firstName(name: string | null | undefined): string {
  return (name || '').trim().split(/\s+/)[0] || 'hola'
}

function periodDate(value: string | null | undefined): string {
  return formatLongDate(value, 'UTC')
}

function addDaysYMD(ymd: string, days: number): string {
  return toPeriodYYYYMMDD(new Date(parseDateOnly(ymd).getTime() + days * 86_400_000))
}

async function getBusinessName(supabase: Db): Promise<string> {
  const { data } = await supabase.from('business_settings').select('name').eq('id', 1).maybeSingle()
  return data?.name || 'NovaFit'
}

async function getBusinessPhone(supabase: Db): Promise<string | null> {
  const { data } = await supabase.from('business_settings').select('phone').eq('id', 1).maybeSingle()
  return data?.phone || null
}

interface SendInput {
  memberId: string
  memberPlanId?: string | null
  kind: NotificationKind
  phone: string
  template: { name: string }
  params: string[]
  staffId?: string | null
}

/**
 * Claims a log row first (unique per plan + kind), then sends. A second run for the
 * same plan hits the unique index and is skipped, so reminders never go out twice.
 */
async function sendLoggedTemplate(supabase: Db, client: WhatsAppClient, input: SendInput): Promise<NotificationOutcome> {
  const to = client.normalize(input.phone)
  if (!to) return { status: 'skipped', reason: 'invalid_phone' }

  const { data: row, error: claimError } = await supabase
    .from('whatsapp_messages')
    .insert({
      direction: 'outbound',
      member_id: input.memberId,
      member_plan_id: input.memberPlanId ?? null,
      kind: input.kind,
      template_name: input.template.name,
      phone: to,
      params: input.params,
      status: 'pending',
      created_by: input.staffId ?? null,
    })
    .select('id')
    .single()

  if (claimError) {
    if (claimError.code === '23505') return { status: 'skipped', reason: 'already_sent' }
    console.error('[WhatsApp:sendLoggedTemplate] Could not create log row:', claimError)
    return { status: 'failed', reason: claimError.message }
  }

  try {
    const result = await client.sendTemplate({ to, name: input.template.name, bodyParams: input.params })
    await supabase
      .from('whatsapp_messages')
      .update({ status: 'sent', wa_message_id: result.messageId })
      .eq('id', row.id)
    console.info(`[WhatsApp:sendLoggedTemplate] Sent ${input.kind} to member ${input.memberId}`)
    return { status: 'sent', messageId: result.messageId }
  } catch (error: unknown) {
    console.error(`[WhatsApp:sendLoggedTemplate] Failed ${input.kind} for member ${input.memberId}:`, error)
    await supabase
      .from('whatsapp_messages')
      .update({ status: 'failed', error: errorMessage(error).slice(0, 1000) })
      .eq('id', row.id)
    return { status: 'failed', reason: errorMessage(error) || 'send_error' }
  }
}

function memberSkipReason(member: Partial<MemberRow> | null | undefined): string | null {
  if (!member || member.deleted) return 'member_not_found'
  if (!member.whatsapp_opt_in) return 'not_opted_in'
  if (!member.phone) return 'no_phone'
  return null
}

/** Confirmation after a plan purchase or renewal. Safe to call fire-and-forget. */
export async function notifyPlanPurchased(memberPlanId: string): Promise<NotificationOutcome> {
  const client = getWhatsAppClient()
  if (!client) return { status: 'skipped', reason: 'not_configured' }

  const supabase = createServiceClient()
  const { data: mp, error } = await supabase
    .from('member_plans')
    .select('id, member_id, visits_purchased, visits_used, starts_at, expiration_date, plan:plans(description, key), member:members!member_id(name, username, phone, deleted, whatsapp_opt_in)')
    .eq('id', memberPlanId)
    .maybeSingle()

  if (error || !mp) return { status: 'skipped', reason: 'plan_not_found' }
  if (isDayPass(mp.plan?.key)) return { status: 'skipped', reason: 'day_pass' }

  // A day pass bought on top of a monthly plan is stored on the monthly plan; check what was paid for.
  const { data: tx } = await supabase
    .from('transactions')
    .select('plan:plans(key)')
    .eq('member_plan_id', mp.id)
    .limit(1)
    .maybeSingle()
  if (isDayPass((tx as { plan?: { key?: string } } | null)?.plan?.key)) return { status: 'skipped', reason: 'day_pass' }
  const skip = memberSkipReason(mp.member)
  if (skip) return { status: 'skipped', reason: skip }

  const businessName = await getBusinessName(supabase)
  const remaining = Math.max(0, (mp.visits_purchased || 0) - (mp.visits_used || 0))

  return sendLoggedTemplate(supabase, client, {
    memberId: mp.member_id,
    memberPlanId: mp.id,
    kind: 'plan_purchased',
    phone: mp.member.phone,
    template: PLAN_TEMPLATES.planPurchased,
    params: [
      firstName(mp.member.name),
      mp.plan?.description || 'de entrenamiento',
      businessName,
      periodDate(mp.starts_at),
      periodDate(mp.expiration_date),
      String(remaining),
      getMemberAppUrl(),
    ],
  })
}

export interface ReminderRunSummary {
  date: string
  targetExpirationDate: string
  candidates: number
  sent: number
  skipped: Record<string, number>
  failed: number
  /** True when nothing was sent; `wouldSend` lists who would get a reminder. */
  dryRun: boolean
  wouldSend: string[]
}

/**
 * Daily job: reminds opted-in members whose plan expires in N days
 * (days and plans configurable in Settings > WhatsApp, default 3 days / all plans)
 * and who haven't renewed yet.
 */
export async function sendExpiryReminders(
  options: { now?: Date; dryRun?: boolean } = {}
): Promise<ReminderRunSummary> {
  const dryRun = options.dryRun === true
  const appDate = options.now ?? (await getAppDate())
  const today = getTodayYYYYMMDD(appDate)
  const supabase = createServiceClient()
  const settings = await getReminderSettings(supabase)
  const target = addDaysYMD(today, settings.days)
  const summary: ReminderRunSummary = {
    date: today,
    targetExpirationDate: target,
    candidates: 0,
    sent: 0,
    skipped: {},
    failed: 0,
    dryRun,
    wouldSend: [],
  }
  const skip = (reason: string) => {
    summary.skipped[reason] = (summary.skipped[reason] || 0) + 1
  }

  // A dry run sends nothing, so it works even before WhatsApp credentials are set.
  const client = dryRun ? null : getWhatsAppClient()
  if (!dryRun && !client) {
    skip('not_configured')
    return summary
  }

  const { data: plans, error } = await supabase
    .from('member_plans')
    .select('id, member_id, plan_id, visits_purchased, visits_used, starts_at, expiration_date, plan:plans(description, key), member:members!member_id(name, username, phone, deleted, whatsapp_opt_in, whatsapp_reminders)')
    .eq('status', 'active')
    .gte('expiration_date', parseDateOnly(target).toISOString())
    .lte('expiration_date', parseDateEnd(target).toISOString())
    .lte('starts_at', parseDateEnd(today).toISOString())

  if (error) throw new Error(`Failed to load expiring plans: ${error.message}`)
  summary.candidates = plans?.length ?? 0
  if (!plans?.length) return summary

  // Members who already bought a plan that runs past this one don't need a reminder.
  const memberIds = [...new Set(plans.map((p: { member_id: string }) => p.member_id))]
  const { data: laterPlans } = await supabase
    .from('member_plans')
    .select('member_id')
    .in('member_id', memberIds)
    .eq('status', 'active')
    .gt('expiration_date', parseDateEnd(target).toISOString())
  const renewed = new Set((laterPlans ?? []).map((p: { member_id: string }) => p.member_id))

  const businessName = await getBusinessName(supabase)

  // Plans that already got (or are getting) their reminder
  const { data: alreadyRows } = await supabase
    .from('whatsapp_messages')
    .select('member_plan_id')
    .eq('kind', 'plan_expiring')
    .in('status', ['pending', 'sent'])
    .in('member_plan_id', (plans as PlanRow[]).map((p) => p.id))
  const alreadySent = new Set((alreadyRows ?? []).map((r: { member_plan_id: string }) => r.member_plan_id))

  for (const mp of plans as PlanRow[]) {
    if (settings.planIds && !settings.planIds.includes(mp.plan_id)) { skip('plan_not_selected'); continue }
    if (renewed.has(mp.member_id)) { skip('already_renewed'); continue }
    const remaining = (mp.visits_purchased || 0) - (mp.visits_used || 0)
    if (remaining <= 0) { skip('no_visits_left'); continue }
    const reason = memberSkipReason(mp.member)
    if (reason) { skip(reason); continue }
    if (mp.member?.whatsapp_reminders === false) { skip('reminders_off'); continue }
    const member = mp.member as MemberRow & { phone: string }

    if (dryRun) {
      if (alreadySent.has(mp.id)) { skip('already_sent'); continue }
      if (!normalizePhone(member.phone, process.env['WHATSAPP_DEFAULT_COUNTRY_CODE'] || '505')) { skip('invalid_phone'); continue }
      summary.wouldSend.push(`${member.name} · ${mp.plan?.description ?? 'plan'} · vence ${periodDate(mp.expiration_date)}`)
      continue
    }

    const outcome = await sendLoggedTemplate(supabase, client as WhatsAppClient, {
      memberId: mp.member_id,
      memberPlanId: mp.id,
      kind: 'plan_expiring',
      phone: member.phone,
      template: PLAN_TEMPLATES.planExpiring,
      params: [
        firstName(member.name),
        mp.plan?.description || 'de entrenamiento',
        businessName,
        periodDate(mp.expiration_date),
        String(remaining),
        getMemberAppUrl(),
      ],
    })
    if (outcome.status === 'sent') summary.sent++
    else if (outcome.status === 'failed') summary.failed++
    else skip(outcome.reason || 'skipped')
  }

  console.info('[WhatsApp:sendExpiryReminders] Summary:', JSON.stringify(summary))
  return summary
}

interface PlanSnapshot {
  name: string
  username: string
  planName: string
  statusLabel: string
  remaining: number
  expiration: string
  memberPlanId: string | null
}

async function getPlanSnapshot(supabase: Db, memberId: string): Promise<PlanSnapshot | null> {
  const member = (await getMemberById(supabase, memberId)) as
    | (Awaited<ReturnType<typeof getMemberById>> & { member_plans?: PlanRow[] })
    | null
  if (!member) return null

  const plan = member.active_plan ?? member.scheduled_plans?.[0] ?? null
  const latest =
    plan ??
    [...(member.member_plans ?? [])].sort((a: PlanRow, b: PlanRow) =>
      (b.created_at || '').localeCompare(a.created_at || '')
    )[0] ??
    null

  return {
    name: member.name,
    username: member.username,
    planName: latest?.plan?.description || 'Sin plan',
    statusLabel: STATUS_LABELS[member.status] || member.status,
    remaining: plan ? Math.max(0, (plan.visits_purchased || 0) - (plan.visits_used || 0)) : 0,
    expiration: latest ? periodDate(latest.expiration_date) : 'N/A',
    memberPlanId: latest?.id ?? null,
  }
}

/** Staff-triggered: sends the member their current plan status as a template. */
export async function sendPlanStatus(memberId: string, staffId?: string | null): Promise<NotificationOutcome> {
  const client = getWhatsAppClient()
  if (!client) return { status: 'skipped', reason: 'not_configured' }

  const supabase = createServiceClient()
  const { data: member } = await supabase
    .from('members')
    .select('member_id, name, username, phone, deleted, whatsapp_opt_in')
    .eq('member_id', memberId)
    .maybeSingle()
  const reason = memberSkipReason(member)
  if (reason) return { status: 'skipped', reason }

  const snapshot = await getPlanSnapshot(supabase, memberId)
  if (!snapshot || !snapshot.memberPlanId) return { status: 'skipped', reason: 'no_plan' }
  const businessName = await getBusinessName(supabase)

  return sendLoggedTemplate(supabase, client, {
    memberId,
    memberPlanId: snapshot.memberPlanId,
    kind: 'plan_status',
    phone: member.phone,
    template: PLAN_TEMPLATES.planStatus,
    staffId: staffId ?? null,
    params: [
      firstName(snapshot.name),
      businessName,
      snapshot.planName,
      snapshot.statusLabel,
      String(snapshot.remaining),
      snapshot.expiration,
      getMemberAppUrl(),
    ],
  })
}

// ─── Inbound (webhook) ────────────────────────────────────────────────────────

async function findMembersByPhone(supabase: Db, waId: string, countryCode: string): Promise<MemberRow[]> {
  const { data } = await supabase
    .from('members')
    .select('member_id, name, username, phone, whatsapp_opt_in')
    .eq('deleted', false)
    .not('phone', 'is', null)
  return (data ?? []).filter((m: MemberRow) => samePhone(m.phone, `+${waId}`, countryCode))
}

function normalizeKeyword(text: string | undefined): string {
  return (text || '')
    .trim()
    .toUpperCase()
    .replace(/[.!¡¿?]/g, '')
    .replace(/\s+/g, ' ')
}

async function reply(supabase: Db, client: WhatsAppClient, to: string, body: string, memberId: string | null, replyTo: string) {
  try {
    const result = await client.sendText({ to, body, replyTo })
    await supabase.from('whatsapp_messages').insert({
      direction: 'outbound',
      member_id: memberId,
      kind: 'reply',
      phone: to,
      body,
      status: 'sent',
      wa_message_id: result.messageId,
    })
  } catch (error) {
    console.error('[WhatsApp:reply] Failed to reply:', error)
  }
}

/**
 * Handles one inbound message: opt-in/opt-out keywords and plan status lookups.
 * This is the entry point a conversational assistant can take over later.
 */
export async function handleInboundMessage(msg: InboundMessage): Promise<void> {
  const client = getWhatsAppClient()
  if (!client) return
  const supabase = createServiceClient()
  const countryCode = client.settings.defaultCountryCode
  const members = await findMembersByPhone(supabase, msg.from, countryCode)
  const primary = members[0] ?? null

  // Log first; the unique wa_message_id makes Meta's webhook retries a no-op.
  const { error: logError } = await supabase.from('whatsapp_messages').insert({
    direction: 'inbound',
    member_id: primary?.member_id ?? null,
    kind: 'inbound',
    phone: msg.from,
    body: msg.text ?? `[${msg.type}]`,
    status: 'received',
    wa_message_id: msg.id,
  })
  if (logError?.code === '23505') return

  client.markAsRead(msg.id).catch(() => undefined)

  const keyword = normalizeKeyword(msg.text)
  const nowISO = new Date().toISOString()
  const businessName = await getBusinessName(supabase)

  if (OPT_OUT_WORDS.includes(keyword)) {
    if (members.length) {
      await supabase
        .from('members')
        .update({ whatsapp_opt_in: false, whatsapp_opt_in_at: nowISO, whatsapp_opt_in_source: 'whatsapp' })
        .in('member_id', members.map((m) => m.member_id))
    }
    await reply(supabase, client, msg.from,
      `Listo, ya no recibirás notificaciones de ${businessName} por WhatsApp. Si cambias de opinión, responde ALTA.`,
      primary?.member_id ?? null, msg.id)
    return
  }

  if (OPT_IN_WORDS.includes(keyword)) {
    if (!members.length) {
      await reply(supabase, client, msg.from,
        `No encontramos este número entre los miembros de ${businessName}. Pide en recepción que lo agreguen a tu perfil.`,
        null, msg.id)
      return
    }
    await supabase
      .from('members')
      .update({ whatsapp_opt_in: true, whatsapp_reminders: true, whatsapp_opt_in_at: nowISO, whatsapp_opt_in_source: 'whatsapp' })
      .in('member_id', members.map((m) => m.member_id))
    await reply(supabase, client, msg.from,
      `¡Listo, ${firstName(primary.name)}! Te avisaremos por aquí sobre tu plan en ${businessName}. Responde BAJA cuando quieras dejar de recibir mensajes.`,
      primary.member_id, msg.id)
    return
  }

  if (STATUS_WORDS.includes(keyword)) {
    if (!members.length) {
      await reply(supabase, client, msg.from,
        `No encontramos este número entre los miembros de ${businessName}. Pide en recepción que lo agreguen a tu perfil.`,
        null, msg.id)
      return
    }
    const lines: string[] = []
    for (const m of members) {
      const s = await getPlanSnapshot(supabase, m.member_id)
      if (!s) continue
      lines.push(
        `*${s.name}*\nPlan: ${s.planName}\nEstado: ${s.statusLabel}\nVisitas disponibles: ${s.remaining}\nVencimiento: ${s.expiration}`
      )
    }
    await reply(supabase, client, msg.from,
      lines.length ? lines.join('\n\n') : 'No encontramos un plan registrado para este número.',
      primary.member_id, msg.id)
    return
  }

  const businessPhone = await getBusinessPhone(supabase)
  await reply(supabase, client, msg.from,
    `Hola${primary ? ` ${firstName(primary.name)}` : ''}, este es el número de notificaciones de ${businessName}.\n\n` +
      'Responde *ESTADO* para ver tu plan, *ALTA* para recibir avisos o *BAJA* para dejar de recibirlos.' +
      (businessPhone ? `\n\nPara otras consultas, comunícate al ${businessPhone}.` : ''),
    primary?.member_id ?? null, msg.id)
}

/** Stores delivery/read/failed receipts from the webhook on the matching log row. */
export async function handleStatusUpdate(update: StatusUpdate): Promise<void> {
  const supabase = createServiceClient()
  await supabase
    .from('whatsapp_messages')
    .update({
      delivery_status: update.status,
      ...(update.status === 'failed' ? { error: update.errorTitle ?? 'failed' } : {}),
    })
    .eq('wa_message_id', update.messageId)
}
