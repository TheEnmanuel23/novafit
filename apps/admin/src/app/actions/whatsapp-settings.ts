'use server'

import { createServerClient } from '@novafit/supabase/src/server'
import { getAppDate, getManaguaDayRange, getTodayYYYYMMDD } from '@novafit/supabase/src/utils/date'
import { getCurrentStaff, hasRole, isGlobalAdmin } from '@novafit/supabase'
import { revalidatePath } from 'next/cache'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type WhatsAppSettingsPlan = {
  id: string
  description: string
  visits_included: number
  expiration_days: number
  active: boolean
}

export type WhatsAppSettings = {
  reminderDays: number
  /** null = every plan */
  planIds: string[] | null
  plans: WhatsAppSettingsPlan[]
}

/** Every plan is offered, day passes included; staff decide which ones get reminders. */
async function fetchPlans(supabase: Awaited<ReturnType<typeof createServerClient>>): Promise<WhatsAppSettingsPlan[]> {
  const { data, error } = await supabase
    .from('plans')
    .select('id, description, visits_included, expiration_days, active')
    .order('active', { ascending: false })
    .order('description', { ascending: true })

  if (error) {
    console.error('[WhatsAppSettingsAction:fetchPlans] Error fetching plans:', error)
    return []
  }
  return (data ?? []) as WhatsAppSettingsPlan[]
}

export async function getWhatsAppSettings(): Promise<WhatsAppSettings> {
  const supabase = await createServerClient()
  const [{ data }, plans] = await Promise.all([
    supabase
      .from('business_settings')
      .select('whatsapp_reminder_days, whatsapp_reminder_plan_ids')
      .eq('id', 1)
      .maybeSingle(),
    fetchPlans(supabase),
  ])

  return {
    reminderDays: Number(data?.whatsapp_reminder_days) || 3,
    planIds: Array.isArray(data?.whatsapp_reminder_plan_ids) ? (data.whatsapp_reminder_plan_ids as string[]) : null,
    plans,
  }
}

export async function updateWhatsAppSettings(prevState: unknown, formData: FormData) {
  console.info(`[WhatsAppSettingsAction:updateWhatsAppSettings] Attempting to update WhatsApp settings`)
  const supabase = await createServerClient()

  try {
    const staff = await getCurrentStaff(supabase)
    const allowed = staff ? (await isGlobalAdmin(staff)) || (await hasRole(staff, 'manage_settings')) : false
    if (!staff || !allowed) {
      console.warn(`[WhatsAppSettingsAction:updateWhatsAppSettings] Unauthorized access attempt`)
      return { error: 'No tienes permisos para cambiar esta configuración.' }
    }

    const reminderDays = parseInt(String(formData.get('whatsapp_reminder_days') ?? ''), 10)
    if (!Number.isInteger(reminderDays) || reminderDays < 1 || reminderDays > 30) {
      return { error: 'Los días de aviso deben estar entre 1 y 30.' }
    }

    const plans = await fetchPlans(supabase)
    const validIds = new Set(plans.map((p) => p.id))
    const selected = [...new Set(formData.getAll('plan_ids').map(String))].filter(
      (id) => UUID_RE.test(id) && validIds.has(id)
    )

    // Every plan ticked = "all plans", so plans created later are included automatically.
    const planIds = selected.length === validIds.size ? null : selected

    const { error } = await supabase.from('business_settings').upsert({
      id: 1,
      whatsapp_reminder_days: reminderDays,
      whatsapp_reminder_plan_ids: planIds,
      updated_at: (await getAppDate()).toISOString(),
    })

    if (error) {
      console.error(`[WhatsAppSettingsAction:updateWhatsAppSettings] Error saving settings:`, error)
      return { error: 'Error al guardar la configuración: ' + error.message }
    }
  } catch (error: unknown) {
    console.error(`[WhatsAppSettingsAction:updateWhatsAppSettings] Unexpected error:`, error)
    return { error: error instanceof Error ? error.message : 'Error inesperado.' }
  }

  revalidatePath('/settings/whatsapp')
  console.info(`[WhatsAppSettingsAction:updateWhatsAppSettings] Successfully updated WhatsApp settings`)
  return { success: true }
}

export type WhatsAppMessageRow = {
  id: string
  kind: string
  status: string
  delivery_status: string | null
  error: string | null
  phone: string
  created_at: string
  member: { name: string; username: string } | null
}

export type WhatsAppKindStats = {
  kind: string
  sent: number
  delivered: number
  read: number
  failed: number
}

export type WhatsAppMessageReport = {
  /** YYYY-MM, in Nicaragua time */
  month: string
  prevMonth: string
  nextMonth: string | null
  totalSent: number
  byKind: WhatsAppKindStats[]
  recent: WhatsAppMessageRow[]
}

function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number]
  const d = new Date(Date.UTC(y, m - 1 + delta, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

/** Outbound WhatsApp messages sent by the app in a month (Nicaragua time), by kind and delivery status. */
export async function getWhatsAppMessageReport(requestedMonth?: string): Promise<WhatsAppMessageReport> {
  const supabase = await createServerClient()
  const currentMonth = getTodayYYYYMMDD(await getAppDate()).slice(0, 7)
  const month = requestedMonth && /^\d{4}-(0[1-9]|1[0-2])$/.test(requestedMonth) ? requestedMonth : currentMonth
  const nextMonth = shiftMonth(month, 1)

  const { data, error } = await supabase
    .from('whatsapp_messages')
    .select('id, kind, status, delivery_status, error, phone, created_at, member:members!member_id(name, username)')
    .eq('direction', 'outbound')
    .eq('deleted', false)
    .gte('created_at', getManaguaDayRange(`${month}-01`).start.toISOString())
    .lt('created_at', getManaguaDayRange(`${nextMonth}-01`).start.toISOString())
    .order('created_at', { ascending: false })
    .limit(5000)

  if (error) console.error('[WhatsAppSettingsAction:getWhatsAppMessageReport] Error:', error)
  const rows = (data ?? []) as unknown as WhatsAppMessageRow[]

  const stats = new Map<string, WhatsAppKindStats>()
  let totalSent = 0
  for (const r of rows) {
    const k = stats.get(r.kind) ?? { kind: r.kind, sent: 0, delivered: 0, read: 0, failed: 0 }
    const failed = r.status === 'failed' || r.delivery_status === 'failed'
    if (failed) k.failed++
    else if (r.status === 'sent') {
      k.sent++
      totalSent++
      if (r.delivery_status === 'delivered' || r.delivery_status === 'read') k.delivered++
      if (r.delivery_status === 'read') k.read++
    }
    stats.set(r.kind, k)
  }

  return {
    month,
    prevMonth: shiftMonth(month, -1),
    nextMonth: month < currentMonth ? nextMonth : null,
    totalSent,
    byKind: [...stats.values()].sort((a, b) => b.sent - a.sent),
    recent: rows.slice(0, 30),
  }
}
