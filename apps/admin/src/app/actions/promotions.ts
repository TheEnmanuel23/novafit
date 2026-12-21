'use server'

import type { SupabaseClient } from '@supabase/supabase-js'
import { createServerClient } from '@novafit/supabase/src/server'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { getCurrentStaff, hasRole, isGlobalAdmin } from '@novafit/supabase'
import type { PromotionDiscountType } from '@novafit/types'

type ActionState = { error?: string; success?: boolean } | null

/** Message of a caught value, falling back to a generic Spanish message. */
function errorMessage(error: unknown, fallback: string): string {
  return (error as { message?: string } | null)?.message || fallback
}

async function requirePromotionsPermission(supabase: SupabaseClient) {
  const staff = await getCurrentStaff(supabase)
  if (!staff || !((await isGlobalAdmin(staff)) || (await hasRole(staff, 'manage_promotions')))) {
    console.warn('[PromotionsAction:requirePermission] Unauthorized access attempt')
    throw new Error('No tienes permisos para gestionar promociones.')
  }
  return staff
}

/** Reads and validates the promotion form. Returns the row values or a Spanish error. */
function readPromotionForm(formData: FormData):
  | { values: { title: string; description: string | null; discount_type: PromotionDiscountType; discount_value: number; active: boolean } }
  | { error: string } {
  const title = ((formData.get('title') as string) || '').trim().replace(/\s+/g, ' ')
  const description = ((formData.get('description') as string) || '').trim()
  const discountType: PromotionDiscountType = formData.get('discount_type') === 'amount' ? 'amount' : 'percent'
  const discountValue = Number(formData.get('discount_value'))
  const active = formData.get('active') === 'on'

  if (!title) return { error: 'El título es obligatorio.' }
  if (!Number.isFinite(discountValue) || discountValue <= 0) {
    return { error: 'El descuento debe ser un número mayor a 0.' }
  }
  if (discountType === 'percent' && discountValue > 100) {
    return { error: 'El porcentaje de descuento no puede ser mayor a 100%.' }
  }

  return {
    values: {
      title,
      description: description || null,
      discount_type: discountType,
      discount_value: Number(discountValue.toFixed(2)),
      active,
    },
  }
}

function revalidatePromotionPaths() {
  revalidatePath('/promotions')
  revalidatePath('/sales')
  revalidatePath('/members/new')
}

export async function createPromotion(_prevState: ActionState, formData: FormData): Promise<ActionState> {
  const supabase = await createServerClient()

  try {
    const staff = await requirePromotionsPermission(supabase)
    const parsed = readPromotionForm(formData)
    if ('error' in parsed) return { error: parsed.error }

    const { error } = await supabase.from('promotions').insert({
      ...parsed.values,
      created_by: staff.id,
      updated_by: staff.id,
    })

    if (error) {
      console.error('[PromotionsAction:createPromotion] Error inserting promotion:', error)
      return { error: 'Error al crear la promoción: ' + error.message }
    }
    console.info(`[PromotionsAction:createPromotion] Created promotion "${parsed.values.title}"`)
  } catch (error) {
    console.error('[PromotionsAction:createPromotion] Unexpected error:', error)
    return { error: errorMessage(error, 'Error inesperado.') }
  }

  revalidatePromotionPaths()
  redirect('/promotions')
}

export async function updatePromotion(id: string, _prevState: ActionState, formData: FormData): Promise<ActionState> {
  const supabase = await createServerClient()

  try {
    const staff = await requirePromotionsPermission(supabase)
    const parsed = readPromotionForm(formData)
    if ('error' in parsed) return { error: parsed.error }

    const { error } = await supabase
      .from('promotions')
      .update({ ...parsed.values, updated_by: staff.id })
      .eq('id', id)
      .eq('deleted', false)

    if (error) {
      console.error('[PromotionsAction:updatePromotion] Error updating promotion:', error)
      return { error: 'Error al actualizar la promoción: ' + error.message }
    }
    console.info(`[PromotionsAction:updatePromotion] Updated promotion ${id}`)
  } catch (error) {
    console.error('[PromotionsAction:updatePromotion] Unexpected error:', error)
    return { error: errorMessage(error, 'Error inesperado.') }
  }

  revalidatePromotionPaths()
  redirect('/promotions')
}

export async function togglePromotionStatus(id: string, active: boolean): Promise<ActionState> {
  const supabase = await createServerClient()

  try {
    const staff = await requirePromotionsPermission(supabase)
    const { error } = await supabase
      .from('promotions')
      .update({ active, updated_by: staff.id })
      .eq('id', id)
      .eq('deleted', false)

    if (error) {
      console.error('[PromotionsAction:togglePromotionStatus] Error:', error)
      return { error: 'Error al cambiar el estado: ' + error.message }
    }
  } catch (error) {
    console.error('[PromotionsAction:togglePromotionStatus] Unexpected error:', error)
    return { error: errorMessage(error, 'Error inesperado.') }
  }

  revalidatePromotionPaths()
  return { success: true }
}

/** Soft delete: the promotion disappears from lists but stays linked to past sales. */
export async function deletePromotion(id: string): Promise<ActionState> {
  const supabase = await createServerClient()

  try {
    const staff = await requirePromotionsPermission(supabase)
    const { error } = await supabase
      .from('promotions')
      .update({ deleted: true, active: false, updated_by: staff.id })
      .eq('id', id)

    if (error) {
      console.error('[PromotionsAction:deletePromotion] Error:', error)
      return { error: 'Error al eliminar la promoción: ' + error.message }
    }
  } catch (error) {
    console.error('[PromotionsAction:deletePromotion] Unexpected error:', error)
    return { error: errorMessage(error, 'Error inesperado.') }
  }

  revalidatePromotionPaths()
  return { success: true }
}
