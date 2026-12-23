type PricedPlan = { key?: string | null; price: number | string }

/**
 * List price and amount actually charged for a plan purchase, in C$. The list price comes from the
 * catalog (times the number of days for day plans); a price above it becomes the list price, so the
 * difference between both is always the discount given.
 */
export function computePlanAmounts(
  plan: PricedPlan,
  input: { visits: number; price: number; promotionDiscount?: number }
): { listPrice: number; amountCharged: number } {
  const price = Math.max(0, Number(input.price) || 0)
  const units = plan.key === 'day' ? Math.max(1, Number(input.visits) || 1) : 1
  const listPrice = Math.max((Number(plan.price) || 0) * units, price)
  const amountCharged = Math.max(0, price - (Number(input.promotionDiscount) || 0))
  return { listPrice: Number(listPrice.toFixed(2)), amountCharged: Number(amountCharged.toFixed(2)) }
}
