'use server'
import { getAppDate, getTodayYYYYMMDD, parseDateOnly, parseDateEnd, calcExpirationDate } from '@novafit/supabase/src/utils/date';

import { createServerClient } from '@novafit/supabase/src/server'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { getCurrentStaff, hasRole } from '@novafit/supabase'
import { generateUniqueUsername, createMember, updateMemberDetails, softDeleteMember, findDuplicateMembers, findLikelySameMembers } from '@novafit/supabase/src/queries/members'
import { computePlanAmounts } from '@novafit/supabase/src/utils/plan-price'
import { notifyPlanPurchased, sendPlanStatus } from '@/lib/whatsapp/plan-notifications'
import { readPlanSaleRequest, validatePlanSale, registerPlanSale, readPlanPromotion } from '@/lib/plan-sale'

/** Message of a caught value, falling back to a generic Spanish message. */
function errorMessage(error: unknown, fallback: string): string {
  return (error as { message?: string } | null)?.message || fallback
}

/** Sends the plan confirmation after the response so WhatsApp never slows down or breaks the sale. */
function queuePlanPurchasedNotification(memberPlanId: string) {
  after(async () => {
    try {
      const outcome = await notifyPlanPurchased(memberPlanId)
      console.info(`[MembersAction:whatsapp] plan_purchased ${memberPlanId}: ${outcome.status}${outcome.reason ? ` (${outcome.reason})` : ''}`)
    } catch (error) {
      console.error(`[MembersAction:whatsapp] plan_purchased ${memberPlanId} failed:`, error)
    }
  })
}

export async function registerMember(prevState: unknown, formData: FormData) {
  console.info(`[MembersAction:registerMember] Starting registration`)
  const supabase = await createServerClient()
  
  try {
    const staff = await getCurrentStaff(supabase)
    if (!staff || !(await hasRole(staff, 'manage_members'))) {
      console.warn(`[MembersAction:registerMember] Unauthorized access attempt`)
      throw new Error('No tienes permisos para registrar miembros.')
    }
    
    const name = (formData.get('name') as string)?.trim().replace(/\s+/g, ' ')
    const phone = (formData.get('phone') as string)?.trim()
    const whatsappOptIn = formData.get('whatsapp_opt_in') === 'on'
    const planId = formData.get('plan_id') as string
    
    // Custom overrides
    const startsAtStr = formData.get('starts_at') as string
    const customVisits = parseInt(formData.get('custom_visits') as string, 10)
    const customVisitsUsed = parseInt(formData.get('custom_visits_used') as string, 10) || 0
    const customDays = parseInt(formData.get('custom_days') as string, 10)
    const customPrice = parseInt(formData.get('custom_price') as string, 10)
    
    if (!name || !planId) {
      return { error: 'Nombre y plan son requeridos.' }
    }
    
    if (isNaN(customVisits) || isNaN(customDays) || isNaN(customPrice)) {
      return { error: 'Los valores personalizados del plan deben ser números válidos.' }
    }

    // 1. Calculate dates in UTC
    const startsAt = parseDateOnly(startsAtStr)
    
    if (isNaN(startsAt.getTime())) {
      return { error: 'Fecha de inicio inválida.' }
    }

    if (formData.get('confirm_duplicate') !== 'on') {
      const duplicates = await findLikelySameMembers(supabase, { name, phone })
      if (duplicates.length > 0) {
        return {
          error: 'Ya existe un miembro con el mismo nombre o teléfono. Revisa la lista antes de crear otra cuenta.',
          duplicates: duplicates.slice(0, 5),
        }
      }
    }

    const { data: plan } = await supabase.from('plans').select('key, price').eq('id', planId).maybeSingle()
    if (!plan) return { error: 'El plan seleccionado no existe.' }

    const promotion = await readPlanPromotion(supabase, formData, customPrice)
    if (promotion && 'error' in promotion) return { error: promotion.error }
    const { listPrice, amountCharged } = computePlanAmounts(plan, {
      visits: customVisits,
      price: customPrice,
      promotionDiscount: promotion?.discount ?? 0,
    })
    // transactions.amount_paid is a whole-córdoba INTEGER column
    const amountPaid = Math.round(customPrice - (promotion?.discount ?? 0))

    const saleRequest = readPlanSaleRequest(formData)
    if (saleRequest) {
      const saleError = await validatePlanSale(supabase, staff, saleRequest, customPrice)
      if (saleError) return { error: saleError }
    }
    
    // Expiration = saved start date + days, computed in UTC
    const expirationDate = calcExpirationDate(startsAt, customDays)

    // 2. Generate Username and QR code
    const username = await generateUniqueUsername(supabase)
    const qrCode = `NOVA-${username}` // Simplistic QR generation for now
    
    // 3. Create Member
    const member = await createMember(supabase, { name, phone,
      username,
      qr_code: qrCode,
      whatsapp_opt_in: whatsappOptIn,
    })

    // 4. Create member_plans record with custom values and starts_at
    const { data: memberPlan, error: mpError } = await supabase
      .from('member_plans')
      .insert({
        member_id: member.member_id,
        plan_id: planId,
        starts_at: startsAt.toISOString(),
        expiration_date: expirationDate.toISOString(),
        visits_purchased: customVisits,
        visits_used: customVisitsUsed,
        status: 'active',
        list_price: listPrice,
        amount_charged: amountCharged,
      })
      .select()
      .single()

    if (mpError) throw new Error(`Error asignando plan: ${mpError.message}`)

    // 5. Log Transaction
    const { error: txError } = await supabase
      .from('transactions')
      .insert({
        member_id: member.member_id,
        member_plan_id: memberPlan.id,
        plan_id: planId,
        visits_added: customVisits,
        balance_before: 0,
        balance_after: customVisits - customVisitsUsed,
        amount_paid: amountPaid,
        registered_by: staff.id,
        ...(promotion ? { promotion_id: promotion.promotionId, discount_amount: promotion.discount } : {}),
      })

    if (txError) throw new Error(`Error registrando pago: ${txError.message}`)

    queuePlanPurchasedNotification(memberPlan.id)

    const appDate = await getAppDate()
    const isFutureStart = startsAtStr > getTodayYYYYMMDD(appDate)
    const registerVisit = formData.get('register_visit') === 'on'
    if (registerVisit && !isFutureStart) {
      console.info(`[MembersAction:registerMember] Auto-registering visit for ${member.member_id}`)
      const { processCheckIn } = await import('@novafit/supabase/src/queries/checkin')
      await processCheckIn(supabase, { type: 'member_id', value: member.member_id }, { staff, checkinType: 'auto_assignment' })
    }

    if (saleRequest) {
      console.info(`[MembersAction:registerMember] Registering plan sale for ${member.member_id}`)
      const { error: saleError } = await registerPlanSale(supabase, staff, {
        request: saleRequest,
        memberId: member.member_id,
        memberPlanId: memberPlan.id,
        memberName: name,
        planId,
        visits: customVisits,
        amount: customPrice,
        promotionId: promotion?.promotionId,
      })
      if (saleError) {
        console.error(`[MembersAction:registerMember] Plan saved but sale failed for ${member.member_id}: ${saleError}`)
      }
    }

    console.info(`[MembersAction:registerMember] Successfully registered member: ${member.member_id}`)
  } catch (error) {
    console.error(`[MembersAction:registerMember] Error:`, error)
    return { error: errorMessage(error, 'Error inesperado al registrar.') }
  }

  // Redirect to members list
  redirect('/members')
}

export async function updateMemberAction(prevState: unknown, formData: FormData) {
  const memberId = formData.get('member_id') as string
  console.info(`[MembersAction:updateMemberAction] Attempting to update member: ${memberId}`)
  const supabase = await createServerClient()
  
  try {
    const staff = await getCurrentStaff(supabase)
    if (!staff || !(await hasRole(staff, 'manage_members'))) {
      console.warn(`[MembersAction:updateMemberAction] Unauthorized access attempt`)
      throw new Error('No tienes permisos para editar miembros.')
    }
    
    const name = (formData.get('name') as string)?.trim().replace(/\s+/g, ' ')
    const phone = (formData.get('phone') as string)?.trim()
    const whatsappOptIn = formData.get('whatsapp_opt_in') === 'on'
    
    if (!memberId || !name) {
      return { error: 'ID y Nombre son requeridos.' }
    }
    
    await updateMemberDetails(
      supabase,
      memberId,
      { name, phone, whatsapp_opt_in: whatsappOptIn },
      staff.id
    )
    console.info(`[MembersAction:updateMemberAction] Successfully updated member: ${memberId}`)

  } catch (error) {
    console.error(`[MembersAction:updateMemberAction] Error:`, error)
    return { error: errorMessage(error, 'Error inesperado al actualizar el miembro.') }
  }

  // The caller can use the success state or we just let it finish.
  // Revalidate the member's detail page
  revalidatePath(`/members/${memberId}`)
  revalidatePath('/members')
  return { success: true }
}

export async function deactivateMemberAction(memberId: string) {
  console.info(`[MembersAction:deactivateMemberAction] Deactivating member: ${memberId}`)
  const supabase = await createServerClient()
  
  try {
    const staff = await getCurrentStaff(supabase)
    if (!staff || !(await hasRole(staff, 'manage_members'))) {
      console.warn(`[MembersAction:deactivateMemberAction] Unauthorized access attempt`)
      throw new Error('No tienes permisos para desactivar miembros.')
    }
    
    await softDeleteMember(supabase, memberId, staff.id)
    console.info(`[MembersAction:deactivateMemberAction] Successfully deactivated member: ${memberId}`)

  } catch (error) {
    console.error(`[MembersAction:deactivateMemberAction] Error:`, error)
    return { error: errorMessage(error, 'Error inesperado al desactivar el miembro.') }
  }

  revalidatePath('/members')
  redirect('/members')
}

export async function assignPlanAction(prevState: unknown, formData: FormData) {
  const memberId = formData.get('member_id') as string
  const planId = formData.get('plan_id') as string
  console.info(`[MembersAction:assignPlanAction] Assigning plan ${planId} to member ${memberId}`)
  const supabase = await createServerClient()
  
  try {
    const staff = await getCurrentStaff(supabase)
    if (!staff || !(await hasRole(staff, 'manage_members'))) {
      console.warn(`[MembersAction:assignPlanAction] Unauthorized access attempt`)
      throw new Error('No tienes permisos para asignar planes.')
    }
    
    const planId = formData.get('plan_id') as string
    const customPrice = parseInt(formData.get('custom_price') as string, 10)
    const customVisits = parseInt(formData.get('custom_visits') as string, 10)
    const customVisitsUsed = parseInt(formData.get('custom_visits_used') as string, 10) || 0
    const customDays = parseInt(formData.get('custom_days') as string, 10)
    const startsAtStr = formData.get('starts_at') as string
    
    if (!memberId || !planId) {
      return { error: 'Miembro y Plan son requeridos.' }
    }
    
    let startsAt: Date | undefined
    if (startsAtStr) {
      startsAt = parseDateOnly(startsAtStr)
    }

    const basePrice = isNaN(customPrice) ? 0 : customPrice
    const promotion = await readPlanPromotion(supabase, formData, basePrice)
    if (promotion && 'error' in promotion) return { error: promotion.error }

    const saleRequest = readPlanSaleRequest(formData)
    if (saleRequest) {
      const saleError = await validatePlanSale(supabase, staff, saleRequest, customPrice)
      if (saleError) return { error: saleError }
    }
    
    const { processRecharge } = await import('@novafit/supabase/src/queries/member-plans')
    
    const { newPlan } = await processRecharge(supabase, {
      memberId,
      planId,
      amountPaid: Math.round(basePrice - (promotion?.discount ?? 0)),
      price: basePrice,
      promotionId: promotion?.promotionId ?? null,
      discountAmount: promotion?.discount ?? 0,
      registeredBy: staff.id,
      startsAt,
      customVisits: isNaN(customVisits) ? undefined : customVisits,
      customVisitsUsed,
      customDays: isNaN(customDays) ? undefined : customDays
    })
    queuePlanPurchasedNotification(newPlan.id)

    const appDate = await getAppDate()
    const isFutureStart = !!(startsAtStr && startsAtStr > getTodayYYYYMMDD(appDate))
    const registerVisit = formData.get('register_visit') === 'on'
    if (registerVisit && !isFutureStart) {
      console.info(`[MembersAction:assignPlanAction] Auto-registering visit for ${memberId}`)
      const { processCheckIn } = await import('@novafit/supabase/src/queries/checkin')
      await processCheckIn(supabase, { type: 'member_id', value: memberId }, { staff, checkinType: 'auto_assignment' })
    }

    if (saleRequest) {
      console.info(`[MembersAction:assignPlanAction] Registering plan sale for ${memberId}`)
      const { data: memberRow } = await supabase
        .from('members')
        .select('name')
        .eq('member_id', memberId)
        .maybeSingle()
      const { error: saleError } = await registerPlanSale(supabase, staff, {
        request: saleRequest,
        memberId,
        memberPlanId: newPlan.id,
        memberName: memberRow?.name || '',
        planId,
        visits: isNaN(customVisits) ? 0 : customVisits,
        amount: customPrice,
        promotionId: promotion?.promotionId,
      })
      if (saleError) {
        console.error(`[MembersAction:assignPlanAction] Plan saved but sale failed for ${memberId}: ${saleError}`)
      }
    }
    console.info(`[MembersAction:assignPlanAction] Successfully assigned plan`)

  } catch (error) {
    console.error(`[MembersAction:assignPlanAction] Error:`, error)
    return { error: errorMessage(error, 'Error inesperado al asignar el plan.') }
  }

  revalidatePath(`/members/${memberId}`)
  revalidatePath('/members')
  return { success: true }
}

export async function updatePlanAction(prevState: unknown, formData: FormData) {
  const planId = formData.get('plan_id') as string
  const memberId = formData.get('member_id') as string
  console.info(`[MembersAction:updatePlanAction] Updating plan ${planId} for member ${memberId}`)
  const supabase = await createServerClient()
  
  try {
    const staff = await getCurrentStaff(supabase)
    if (!staff || !(await hasRole(staff, 'manage_members'))) {
      console.warn(`[MembersAction:updatePlanAction] Unauthorized access attempt`)
      throw new Error('No tienes permisos para editar planes.')
    }
    
    const planId = formData.get('plan_id') as string
    const visitsPurchased = parseInt(formData.get('visits_purchased') as string, 10)
    const visitsUsed = parseInt(formData.get('visits_used') as string, 10)
    const startsAtStr = formData.get('starts_at') as string
    const expiresAtStr = formData.get('expiration_date') as string
    const status = formData.get('status') as string
    const amountChargedStr = ((formData.get('amount_charged') as string) || '').trim()
    const amountCharged = Number(amountChargedStr)
    if (amountChargedStr && (!Number.isFinite(amountCharged) || amountCharged < 0)) {
      return { error: 'El monto cobrado debe ser un número mayor o igual a 0.' }
    }
    
    if (!planId || !memberId) {
      return { error: 'ID de plan y miembro son requeridos.' }
    }
    
    let startsAtISO: string | undefined
    if (startsAtStr) {
      startsAtISO = parseDateOnly(startsAtStr).toISOString()
    }

    let expiresAtISO: string | undefined
    if (expiresAtStr) {
      expiresAtISO = parseDateEnd(expiresAtStr).toISOString()
    }
    
    const appDate = await getAppDate();
    
    const { data: updated, error } = await supabase
      .from('member_plans')
      .update({
        visits_purchased: isNaN(visitsPurchased) ? undefined : visitsPurchased,
        visits_used: isNaN(visitsUsed) ? undefined : visitsUsed,
        starts_at: startsAtISO,
        expiration_date: expiresAtISO,
        amount_charged: amountChargedStr ? amountCharged : undefined,
        status: status === 'active' || status === 'expired' ? status : undefined,
        updated_at: appDate.toISOString()
      })
      .eq('id', planId)
      .eq('member_id', memberId)
      .select('id')

    if (error) throw new Error(error.message)
    // An UPDATE that matches no visible row (RLS or wrong ids) returns no error — don't report success.
    if (!updated || updated.length === 0) {
      throw new Error('No se pudo guardar el plan: no se encontró el registro o no tienes permiso para modificarlo.')
    }
    console.info(`[MembersAction:updatePlanAction] Successfully updated plan ${planId}`)

  } catch (error) {
    console.error(`[MembersAction:updatePlanAction] Error:`, error)
    return { error: errorMessage(error, 'Error inesperado al editar el plan.') }
  }

  revalidatePath(`/members/${memberId}`)
  return { success: true }
}

export async function activateScheduledPlanAction(planId: string, memberId: string) {
  console.info(`[MembersAction:activateScheduledPlanAction] Activating scheduled plan ${planId} for member ${memberId}`)
  const supabase = await createServerClient()

  try {
    const staff = await getCurrentStaff(supabase)
    if (!staff || !(await hasRole(staff, 'manage_members'))) {
      console.warn(`[MembersAction:activateScheduledPlanAction] Unauthorized access attempt`)
      throw new Error('No tienes permisos para activar planes.')
    }

    const { activateScheduledPlan } = await import('@novafit/supabase/src/queries/member-plans')
    await activateScheduledPlan(supabase, {
      planId,
      memberId,
      staffId: staff.id,
    })

    console.info(`[MembersAction:activateScheduledPlanAction] Successfully activated plan ${planId}`)
  } catch (error) {
    console.error(`[MembersAction:activateScheduledPlanAction] Error:`, error)
    return { error: errorMessage(error, 'Error inesperado al activar el plan.') }
  }

  revalidatePath(`/members/${memberId}`)
  revalidatePath('/members')
  return { success: true }
}

export async function checkDuplicateMembersAction(field: 'name' | 'phone', value: string) {
  try {
    const supabase = await createServerClient()
    const staff = await getCurrentStaff(supabase)
    if (!staff) return []

    return await findDuplicateMembers(supabase, { field, value })
  } catch (error) {
    console.error(`[MembersAction:checkDuplicateMembersAction] Error:`, error)
    return []
  }
}

export async function toggleMemberPasswordResetAction(memberId: string, allow: boolean) {
  console.info(`[MembersAction:toggleMemberPasswordResetAction] Setting password_reset_allowed=${allow} for ${memberId}`)
  const supabase = await createServerClient()

  try {
    const staff = await getCurrentStaff(supabase)
    if (!staff || !(await hasRole(staff, 'manage_members'))) {
      throw new Error('No tienes permisos para autorizar cambios de contraseña.')
    }

    const appDate = await getAppDate()
    const { error } = await supabase
      .from('members')
      .update({
        password_reset_allowed: allow,
        updated_by: staff.id,
        updated_at: appDate.toISOString(),
      })
      .eq('member_id', memberId)

    if (error) throw new Error(error.message)
  } catch (error) {
    console.error(`[MembersAction:toggleMemberPasswordResetAction] Error:`, error)
    return { error: errorMessage(error, 'Error al actualizar la autorización de contraseña.') }
  }

  revalidatePath(`/members/${memberId}`)
  return { success: true, allowed: allow }
}

const WHATSAPP_SKIP_MESSAGES: Record<string, string> = {
  not_configured: 'WhatsApp no está configurado todavía.',
  not_opted_in: 'El miembro no ha aceptado recibir mensajes por WhatsApp.',
  no_phone: 'El miembro no tiene teléfono registrado.',
  invalid_phone: 'El teléfono del miembro no es válido para WhatsApp.',
  no_plan: 'El miembro no tiene un plan registrado.',
  member_not_found: 'Miembro no encontrado.',
}

export async function sendPlanStatusWhatsAppAction(memberId: string) {
  console.info(`[MembersAction:sendPlanStatusWhatsAppAction] Sending plan status to ${memberId}`)
  const supabase = await createServerClient()

  try {
    const staff = await getCurrentStaff(supabase)
    if (!staff || !(await hasRole(staff, 'manage_members'))) {
      console.warn(`[MembersAction:sendPlanStatusWhatsAppAction] Unauthorized access attempt`)
      throw new Error('No tienes permisos para enviar mensajes a miembros.')
    }

    const outcome = await sendPlanStatus(memberId, staff.id)
    if (outcome.status === 'sent') return { success: true }
    if (outcome.status === 'skipped') {
      return { error: WHATSAPP_SKIP_MESSAGES[outcome.reason || ''] || 'No se envió el mensaje.' }
    }
    return { error: `No se pudo enviar el mensaje: ${outcome.reason || 'error desconocido'}` }
  } catch (error) {
    console.error(`[MembersAction:sendPlanStatusWhatsAppAction] Error:`, error)
    return { error: errorMessage(error, 'Error inesperado al enviar el mensaje.') }
  }
}
