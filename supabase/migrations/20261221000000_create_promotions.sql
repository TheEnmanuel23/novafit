-- Migration: 20261221000000_create_promotions
-- Creates the promotions catalog (Promociones). A promotion is a reusable discount (percentage or
-- fixed C$ amount) that staff can apply in the sales panel and when registering a member / assigning
-- a plan. Only active, non-deleted promotions can be selected. Audit fields (created_by/at,
-- updated_by/at) are kept by the shared triggers. Sales and plan transactions record which
-- promotion was applied.

-- ─── 1. Promotions table ─────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS promotions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title           TEXT NOT NULL CHECK (length(btrim(title)) > 0),
  description     TEXT,
  discount_type   TEXT NOT NULL DEFAULT 'percent' CHECK (discount_type IN ('percent', 'amount')),
  discount_value  NUMERIC(12, 2) NOT NULL CHECK (discount_value > 0),
  active          BOOLEAN NOT NULL DEFAULT true,
  deleted         BOOLEAN NOT NULL DEFAULT false,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by      UUID REFERENCES staff(id) ON DELETE SET NULL,
  updated_by      UUID REFERENCES staff(id) ON DELETE SET NULL,
  CONSTRAINT promotions_percent_max CHECK (discount_type <> 'percent' OR discount_value <= 100)
);

COMMENT ON TABLE promotions IS 'Promociones: reusable discounts applied to sales and plan assignments.';
COMMENT ON COLUMN promotions.discount_type IS 'percent = porcentaje del subtotal, amount = monto fijo en C$.';
COMMENT ON COLUMN promotions.discount_value IS 'Percentage (1-100) or fixed C$ amount to discount.';
COMMENT ON COLUMN promotions.active IS 'Only active promotions can be selected in sales and member registration.';

CREATE INDEX IF NOT EXISTS idx_promotions_active ON promotions(active) WHERE deleted = false;

DROP TRIGGER IF EXISTS promotions_updated_at ON promotions;
CREATE TRIGGER promotions_updated_at
  BEFORE UPDATE ON promotions
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS promotions_audit_fields ON promotions;
CREATE TRIGGER promotions_audit_fields
  BEFORE INSERT OR UPDATE ON promotions
  FOR EACH ROW EXECUTE FUNCTION set_audit_fields();

-- ─── 2. Link sales and plan transactions to the applied promotion ────────────

ALTER TABLE sales ADD COLUMN IF NOT EXISTS promotion_id UUID REFERENCES promotions(id) ON DELETE SET NULL;
COMMENT ON COLUMN sales.promotion_id IS 'Promotion applied to this sale (discount column holds the resulting C$ amount).';
CREATE INDEX IF NOT EXISTS idx_sales_promotion_id ON sales(promotion_id);

ALTER TABLE transactions ADD COLUMN IF NOT EXISTS promotion_id UUID REFERENCES promotions(id) ON DELETE SET NULL;
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0);
COMMENT ON COLUMN transactions.promotion_id IS 'Promotion applied when the plan was purchased.';
COMMENT ON COLUMN transactions.discount_amount IS 'C$ discounted by the promotion (amount_paid is already net of it).';

-- ─── 3. RBAC role ────────────────────────────────────────────────────────────

INSERT INTO roles (name, description)
VALUES ('manage_promotions', 'Crear, editar, activar y desactivar promociones')
ON CONFLICT (name) DO NOTHING;

INSERT INTO profile_roles (profile_id, role_id)
SELECT p.id, r.id
FROM profiles p, roles r
WHERE p.name IN ('Global Admin', 'Administrador')
  AND r.name = 'manage_promotions'
ON CONFLICT DO NOTHING;

-- ─── 4. Row Level Security ───────────────────────────────────────────────────

ALTER TABLE promotions ENABLE ROW LEVEL SECURITY;

-- Every signed-in staff member (e.g. Recepcionista selling or registering members) can read promotions.
DROP POLICY IF EXISTS "staff_read_promotions" ON promotions;
CREATE POLICY "staff_read_promotions" ON promotions
  FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "staff_insert_promotions" ON promotions;
CREATE POLICY "staff_insert_promotions" ON promotions
  FOR INSERT TO authenticated
  WITH CHECK (has_role('manage_promotions') OR is_global_admin());

DROP POLICY IF EXISTS "staff_update_promotions" ON promotions;
CREATE POLICY "staff_update_promotions" ON promotions
  FOR UPDATE TO authenticated
  USING (has_role('manage_promotions') OR is_global_admin())
  WITH CHECK (has_role('manage_promotions') OR is_global_admin());

-- Soft delete only (deleted = true); no DELETE policy on purpose.
