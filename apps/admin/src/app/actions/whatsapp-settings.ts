'use server'

import { createServerClient } from '@novafit/supabase/src/server'
import { getAppDate } from '@novafit/supabase/src/utils/date'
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
