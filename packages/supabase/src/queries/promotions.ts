import type { SupabaseClient } from '@supabase/supabase-js'
import type { Promotion, PromotionWithAudit } from '@novafit/types'

const AUDIT_SELECT = `
  *,
  creator:staff!created_by (id, name),
  updater:staff!updated_by (id, name)
`

function normalize<T extends Promotion>(row: T): T {
  return { ...row, discount_value: Number(row.discount_value ?? 0) }
}

/** Active, non-deleted promotions: the only ones staff can apply. */
export async function getActivePromotions(supabase: SupabaseClient): Promise<Promotion[]> {
  const { data, error } = await supabase
    .from('promotions')
    .select('*')
    .eq('deleted', false)
    .eq('active', true)
    .order('title', { ascending: true })

  if (error) throw new Error(`Failed to fetch promotions: ${error.message}`)
  return (data || []).map((row) => normalize(row as Promotion))
}

/** All non-deleted promotions with who created and last modified each one. */
export async function getPromotions(supabase: SupabaseClient): Promise<PromotionWithAudit[]> {
  const { data, error } = await supabase
    .from('promotions')
    .select(AUDIT_SELECT)
    .eq('deleted', false)
    .order('active', { ascending: false })
    .order('created_at', { ascending: false })

  if (error) throw new Error(`Failed to fetch promotions: ${error.message}`)
  return (data || []).map((row) => normalize(row as PromotionWithAudit))
}

export async function getPromotionById(supabase: SupabaseClient, id: string): Promise<PromotionWithAudit> {
  const { data, error } = await supabase
    .from('promotions')
    .select(AUDIT_SELECT)
    .eq('id', id)
    .eq('deleted', false)
    .single()

  if (error) throw new Error(`Failed to fetch promotion: ${error.message}`)
  return normalize(data as PromotionWithAudit)
}

/** An active promotion by id, or null when it does not exist, is inactive or deleted. */
export async function getActivePromotionById(supabase: SupabaseClient, id: string): Promise<Promotion | null> {
  const { data, error } = await supabase
    .from('promotions')
    .select('*')
    .eq('id', id)
    .eq('deleted', false)
    .eq('active', true)
    .maybeSingle()

  if (error) throw new Error(`Failed to fetch promotion: ${error.message}`)
  return data ? normalize(data as Promotion) : null
}
