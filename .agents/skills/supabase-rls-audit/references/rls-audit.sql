-- NovaFit RLS, Soft-Delete & Trigger Audit Query
-- Run via supabase-mcp-server execute_sql (read-only diagnostic)

SELECT
  c.relname AS table_name,
  c.relrowsecurity AS rls_enabled,
  EXISTS (
    SELECT 1 FROM information_schema.columns col
    WHERE col.table_schema = 'public'
      AND col.table_name = c.relname
      AND col.column_name = 'deleted'
  ) AS has_deleted_col,
  EXISTS (
    SELECT 1 FROM pg_trigger t
    WHERE t.tgrelid = c.oid
      AND NOT t.tgisinternal
      AND t.tgname ILIKE '%audit%'
  ) AS has_audit_trigger,
  COALESCE(
    (
      SELECT json_agg(
        json_build_object(
          'policy', p.polname,
          'cmd', p.polcmd,
          'qual', pg_get_expr(p.polqual, p.polrelid),
          'with_check', pg_get_expr(p.polwithcheck, p.polrelid)
        )
        ORDER BY p.polcmd, p.polname
      )
      FROM pg_policy p
      WHERE p.polrelid = c.oid
    ),
    '[]'::json
  ) AS policies
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind = 'r'
ORDER BY c.relname;
