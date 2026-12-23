-- Migration: 20261223000000_member_plan_amounts
-- Stores on each member_plans row what the plan cost at list price and what was actually charged, and
-- links a plan to the sale that collected its payment so later corrections to the sale reach the plan.
-- Additive only: rows created before this migration keep NULL amounts (unknown), nothing is backfilled.

-- ─── 1. Amounts on member_plans ──────────────────────────────────────────────

ALTER TABLE member_plans ADD COLUMN IF NOT EXISTS list_price NUMERIC(12, 2) CHECK (list_price >= 0);
ALTER TABLE member_plans ADD COLUMN IF NOT EXISTS amount_charged NUMERIC(12, 2) CHECK (amount_charged >= 0);
ALTER TABLE member_plans ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(12, 2) GENERATED ALWAYS AS (
  CASE
    WHEN list_price IS NULL OR amount_charged IS NULL THEN NULL
    ELSE GREATEST(list_price - amount_charged, 0)
  END
) STORED;

COMMENT ON COLUMN member_plans.list_price IS 'C$ list price at purchase time (plan price, times days for day plans). NULL = bought before amounts were recorded.';
COMMENT ON COLUMN member_plans.amount_charged IS 'C$ actually charged. NULL = bought before amounts were recorded; use transactions.amount_paid instead.';
COMMENT ON COLUMN member_plans.discount_amount IS 'C$ discounted (list_price - amount_charged), computed.';

-- Correcting only the amounts must not bump updated_at: syncMemberPlans reads updated_at to know when
-- visits ran out and whether staff edited a scheduled plan.
DROP TRIGGER IF EXISTS member_plans_updated_at ON member_plans;
CREATE TRIGGER member_plans_updated_at
  BEFORE UPDATE ON member_plans
  FOR EACH ROW
  WHEN (
    OLD.amount_charged IS NOT DISTINCT FROM NEW.amount_charged
    AND OLD.list_price IS NOT DISTINCT FROM NEW.list_price
  )
  EXECUTE FUNCTION update_updated_at_column();

-- ─── 2. Link sales to the plan they paid for ─────────────────────────────────

ALTER TABLE sales ADD COLUMN IF NOT EXISTS member_plan_id UUID REFERENCES member_plans(id) ON DELETE SET NULL;
COMMENT ON COLUMN sales.member_plan_id IS 'Plan paid by this sale ("Registrar venta" when assigning a plan). NULL for any other sale.';
CREATE INDEX IF NOT EXISTS idx_sales_member_plan_id ON sales(member_plan_id) WHERE member_plan_id IS NOT NULL;

-- When a plan's sale is corrected (e.g. a discount added later in Balance), the plan follows it.
-- SECURITY DEFINER: staff who can edit sales may not have permission to edit member_plans.
CREATE OR REPLACE FUNCTION sync_member_plan_amount_from_sale()
RETURNS TRIGGER AS $$
BEGIN
  UPDATE member_plans
  SET amount_charged = NEW.total
  WHERE id = NEW.member_plan_id
    AND amount_charged IS DISTINCT FROM NEW.total;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION sync_member_plan_amount_from_sale() FROM PUBLIC;

DROP TRIGGER IF EXISTS sales_sync_member_plan_amount ON sales;
CREATE TRIGGER sales_sync_member_plan_amount
  AFTER UPDATE OF total ON sales
  FOR EACH ROW
  WHEN (NEW.member_plan_id IS NOT NULL AND NEW.deleted = false AND OLD.total IS DISTINCT FROM NEW.total)
  EXECUTE FUNCTION sync_member_plan_amount_from_sale();
