import type { Promotion } from '@novafit/types'

type DiscountSource = Pick<Promotion, 'discount_type' | 'discount_value'>

/**
 * C$ discount a promotion gives on a base amount: a percentage of it, or a fixed amount.
 * Never more than the base amount, rounded to cents.
 */
export function computePromotionDiscount(promotion: DiscountSource, baseAmount: number): number {
  const base = Math.max(0, Number(baseAmount) || 0)
  const value = Math.max(0, Number(promotion.discount_value) || 0)
  const raw = promotion.discount_type === 'percent' ? (base * Math.min(value, 100)) / 100 : value
  return Number(Math.min(base, raw).toFixed(2))
}

/** Short Spanish label of the discount, e.g. "50%" or "C$100". */
export function formatPromotionDiscount(promotion: DiscountSource): string {
  const value = Number(promotion.discount_value) || 0
  return promotion.discount_type === 'percent'
    ? `${value.toLocaleString('es-NI', { maximumFractionDigits: 2 })}%`
    : `C$${value.toLocaleString('es-NI', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`
}
