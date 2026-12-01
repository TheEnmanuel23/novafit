-- Reference Template: NovaFit Table + Audit Triggers + RBAC + RLS

CREATE TABLE IF NOT EXISTS example_items (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT NOT NULL,
  total       NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (total >= 0),
  item_date   TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted     BOOLEAN NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by  UUID REFERENCES staff(id) ON DELETE SET NULL,
  updated_by  UUID REFERENCES staff(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_example_items_date ON example_items(item_date DESC);
CREATE INDEX IF NOT EXISTS idx_example_items_deleted ON example_items(deleted);

DROP TRIGGER IF EXISTS example_items_updated_at ON example_items;
CREATE TRIGGER example_items_updated_at
  BEFORE UPDATE ON example_items
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS example_items_audit_fields ON example_items;
CREATE TRIGGER example_items_audit_fields
  BEFORE INSERT OR UPDATE ON example_items
  FOR EACH ROW EXECUTE FUNCTION set_audit_fields();

-- RBAC Roles
INSERT INTO roles (name, description)
VALUES
  ('view_example',   'Ver registros de ejemplo'),
  ('create_example', 'Crear y editar registros de ejemplo'),
  ('delete_example', 'Eliminar registros de ejemplo')
ON CONFLICT (name) DO NOTHING;

INSERT INTO profile_roles (profile_id, role_id)
SELECT p.id, r.id
FROM profiles p, roles r
WHERE p.name IN ('Global Admin', 'Administrador')
  AND r.name IN ('view_example', 'create_example', 'delete_example')
ON CONFLICT DO NOTHING;

-- Row Level Security
ALTER TABLE example_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY "staff_read_example_items" ON example_items
  FOR SELECT TO authenticated
  USING (
    has_role('view_example') OR
    has_role('create_example') OR
    has_role('delete_example') OR
    is_global_admin()
  );

CREATE POLICY "staff_insert_example_items" ON example_items
  FOR INSERT TO authenticated
  WITH CHECK (
    has_role('create_example') OR
    is_global_admin()
  );

CREATE POLICY "staff_update_example_items" ON example_items
  FOR UPDATE TO authenticated
  USING (
    has_role('create_example') OR
    has_role('delete_example') OR
    is_global_admin()
  )
  WITH CHECK (
    has_role('create_example') OR
    has_role('delete_example') OR
    is_global_admin()
  );

CREATE POLICY "staff_delete_example_items" ON example_items
  FOR DELETE TO authenticated
  USING (
    has_role('delete_example') OR
    is_global_admin()
  );

