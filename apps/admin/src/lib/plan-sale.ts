import type { SupabaseClient } from '@supabase/supabase-js'
import { hasRole, isGlobalAdmin, getActivePromotionById } from '@novafit/supabase'
import { computePromotionDiscount } from '@novafit/supabase/src/utils/promotion'
import type { StaffWithProfile } from '@novafit/types'
import { APP_TIMEZONE, getAppDate, toTimezoneYYYYMMDD } from '@novafit/supabase/src/utils/date'
import { createSaleAction } from '@/app/actions/sales'

/** Sale options sent by the plan assignment form ("Registrar venta" checkbox). */
export type PlanSaleRequest = {
  paymentMethodId: string
  customPaymentMethod: string
}

/** Reads the optional sale request from the plan assignment form; null when the checkbox is off. */
export function readPlanSaleRequest(formData: FormData): PlanSaleRequest | null {
  if (formData.get('register_sale') !== 'on') return null
  return {
    paymentMethodId: ((formData.get('sale_payment_method_id') as string) || '').trim(),
    customPaymentMethod: ((formData.get('sale_custom_payment_method') as string) || '').trim(),
  }
}

/** Promotion chosen in the plan assignment form, with the C$ discount it gives on the plan price. */
export type PlanPromotion = { promotionId: string; discount: number }

/**
 * Reads the optional promotion from the plan assignment form and checks it is still active.
 * Returns null when none was chosen, or a Spanish error when it can no longer be used.
 */
export async function readPlanPromotion(
  supabase: SupabaseClient,
  formData: FormData,
  price: number
): Promise<PlanPromotion | { error: string } | null> {
  const promotionId = ((formData.get('promotion_id') as string) || '').trim()
  if (!promotionId) return null
  const promotion = await getActivePromotionById(supabase, promotionId)
  if (!promotion) {
    return { error: 'La promoción seleccionada ya no está activa. Elige otra o quítala.' }
  }
  return { promotionId: promotion.id, discount: computePromotionDiscount(promotion, price) }
}

/** Whether the staff member may register sales (same roles as createSaleAction). */
export async function canRegisterSales(staff: StaffWithProfile): Promise<boolean> {
  return (await isGlobalAdmin(staff)) || (await hasRole(staff, 'create_sales'))
}

/**
 * Checks, before the member or plan is created, everything createSaleAction would reject,
 * so a failed sale never leaves a plan saved without its sale. Returns a Spanish error or null.
 */
export async function validatePlanSale(
  supabase: SupabaseClient,
  staff: StaffWithProfile,
  request: PlanSaleRequest,
  amount: number
): Promise<string | null> {
  if (!(await canRegisterSales(staff))) {
    return 'No tienes permisos para registrar ventas. Desmarca "Registrar venta" para continuar.'
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    return 'Para registrar la venta, el precio a cobrar debe ser mayor a 0.'
  }
  if (!request.paymentMethodId) {
    return 'Selecciona un método de pago para registrar la venta.'
  }

  const { data: openSession } = await supabase
    .from('cash_register_sessions')
    .select('id, opened_by')
    .eq('status', 'open')
    .order('opened_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (!openSession) {
    return 'Debes abrir caja chica antes de registrar una venta. Abre caja o desmarca "Registrar venta".'
  }

  const canSellOnAnyShift = (await isGlobalAdmin(staff)) || (await hasRole(staff, 'view_balance'))
  if (!canSellOnAnyShift && openSession.opened_by && openSession.opened_by !== staff.id) {
    return 'La caja abierta pertenece a otro recepcionista. Debe cerrarla antes de abrir tu turno para registrar ventas.'
  }

  return null
}

/** Registers the plan payment as a paid free sale ("venta libre") linked to the member, dated today. */
export async function registerPlanSale(
  supabase: SupabaseClient,
  staff: StaffWithProfile,
  params: {
    request: PlanSaleRequest
    memberId: string
    memberPlanId: string
    memberName: string
    planId: string
    visits: number
    /** Plan price before the promotion discount. */
    amount: number
    promotionId?: string | null
  }
): Promise<{ error?: string }> {
  const { data: plan } = await supabase
    .from('plans')
    .select('key, description')
    .eq('id', params.planId)
    .maybeSingle()

  const planName = plan?.description || 'Plan'
  const concept =
    plan?.key === 'day' && params.visits > 1
      ? `Plan ${planName} (${params.visits} días)`
      : `Plan ${planName}`

  const result = await createSaleAction({
    saleType: 'free',
    saleDateYMD: toTimezoneYYYYMMDD(await getAppDate(), APP_TIMEZONE),
    paymentStatus: 'paid',
    installmentsCount: 1,
    paymentMethodId: params.request.paymentMethodId,
    customPaymentMethod: params.request.customPaymentMethod || undefined,
    assignedStaffId: staff.id,
    memberId: params.memberId,
    memberPlanId: params.memberPlanId,
    discount: 0,
    promotionId: params.promotionId || null,
    receiptName: params.memberName,
    items: [],
    freeSaleAmount: params.amount,
    freeSaleConcept: concept,
  })

  return result.error ? { error: result.error } : {}
}
