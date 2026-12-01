-- Migration: 20261201000000_add_edit_cash_register_role
-- Adds configurable RBAC permission `edit_cash_register` so Global Admins (and any profile
-- explicitly assigned this role) can edit an already-opened cash register session,
-- with full SELECT + UPDATE RLS parity across cash_register_sessions, sales, sale_items, and expenses.

INSERT INTO roles (name, description)
VALUES
  ('edit_cash_register', 'Editar base inicial, notas o responsable de una caja abierta')
ON CONFLICT (name) DO NOTHING;

-- Grant edit_cash_register to Global Admin by default (assignable to any other profile in /staff/profiles)
INSERT INTO profile_roles (profile_id, role_id)
SELECT p.id, r.id
FROM profiles p, roles r
WHERE p.name = 'Global Admin'
  AND r.name = 'edit_cash_register'
ON CONFLICT DO NOTHING;

-- 1. UPDATE + SELECT RLS parity on cash_register_sessions
DROP POLICY IF EXISTS "staff_update_cash_register_sessions" ON cash_register_sessions;
CREATE POLICY "staff_update_cash_register_sessions" ON cash_register_sessions
  FOR UPDATE TO authenticated
  USING (
    has_role('manage_cash_register') OR
    has_role('edit_cash_register') OR
    has_role('reopen_cash_register') OR
    has_role('create_sales') OR
    is_global_admin()
  )
  WITH CHECK (
    has_role('manage_cash_register') OR
    has_role('edit_cash_register') OR
    has_role('reopen_cash_register') OR
    has_role('create_sales') OR
    is_global_admin()
  );

DROP POLICY IF EXISTS "staff_read_cash_register_sessions" ON cash_register_sessions;
CREATE POLICY "staff_read_cash_register_sessions" ON cash_register_sessions
  FOR SELECT TO authenticated
  USING (
    has_role('view_balance') OR
    has_role('manage_cash_register') OR
    has_role('edit_cash_register') OR
    has_role('reopen_cash_register') OR
    has_role('view_reports') OR
    is_global_admin()
  );

-- 2. SELECT RLS parity on sales, sale_items, and expenses so /balance shift metrics work for standalone roles
DROP POLICY IF EXISTS "staff_read_sales" ON sales;
CREATE POLICY "staff_read_sales" ON sales
  FOR SELECT TO authenticated
  USING (
    has_role('view_balance') OR
    has_role('view_sales') OR
    has_role('create_sales') OR
    has_role('delete_sales') OR
    has_role('manage_cash_register') OR
    has_role('edit_cash_register') OR
    has_role('reopen_cash_register') OR
    has_role('view_reports') OR
    is_global_admin()
  );

DROP POLICY IF EXISTS "staff_read_sale_items" ON sale_items;
CREATE POLICY "staff_read_sale_items" ON sale_items
  FOR SELECT TO authenticated
  USING (
    has_role('view_balance') OR
    has_role('view_sales') OR
    has_role('create_sales') OR
    has_role('delete_sales') OR
    has_role('manage_cash_register') OR
    has_role('edit_cash_register') OR
    has_role('reopen_cash_register') OR
    has_role('view_reports') OR
    is_global_admin()
  );

DROP POLICY IF EXISTS "staff_read_expenses" ON expenses;
CREATE POLICY "staff_read_expenses" ON expenses
  FOR SELECT TO authenticated
  USING (
    has_role('view_expenses') OR
    has_role('create_expenses') OR
    has_role('delete_expenses') OR
    has_role('view_balance') OR
    has_role('manage_cash_register') OR
    has_role('edit_cash_register') OR
    has_role('reopen_cash_register') OR
    has_role('view_reports') OR
    is_global_admin()
  );
