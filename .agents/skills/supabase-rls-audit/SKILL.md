---
name: supabase-rls-audit
description: >-
  Audits NovaFit Supabase database tables, RLS policies, soft-delete columns, audit triggers,
  and non-admin role parity (e.g. Recepcionista) using supabase-mcp-server and SQL checks.
  Activate this skill after creating/editing SQL migrations, debugging permission/403 errors,
  or before production deployments.
---

# NovaFit Supabase RLS & Schema Audit

Use this runbook whenever verifying database security, RLS parity for non-admin roles (`Recepcionista`, `Administrador`), or schema standards in NovaFit.

## Step 1: Run Automated Supabase Advisors
1. Call `get_advisors` on `supabase-mcp-server` (both `security` and `performance` types) to catch:
   - Tables in `public` without Row Level Security enabled.
   - Missing indexes on foreign keys (`created_by`, `updated_by`, `member_id`, `product_id`, etc.).
   - Security definer views or mutable `search_path` functions.

## Step 2: Run the NovaFit Schema & RLS Parity Query
1. Read and execute [rls-audit.sql](./references/rls-audit.sql) via `execute_sql` on `supabase-mcp-server` (or against local Supabase).
2. Verify the output against NovaFit rules:
   - Every business table (`members`, `staff`, `products`, `sales`, `expenses`, `cash_register_sessions`, etc.) has `rls_enabled = true`.
   - Every business table has `has_deleted_col = true` (soft-delete standard).
   - Tables mutated by front-desk staff do **not** rely solely on `is_global_admin()` — check that `SELECT`, `INSERT`, `UPDATE`, and child-row `DELETE` policies include `has_role(...)` for the appropriate role (and `storage.objects` policies cover the `assets` bucket if images are uploaded).

## Step 3: Verify PostgREST Foreign Key Disambiguation
1. Whenever a table has `created_by` and `updated_by` referencing `staff(id)` alongside another `staff(id)` FK (like `assigned_staff_id` or `opened_by`), ensure queries in `packages/supabase/src/queries/` explicitly disambiguate joins (`staff!assigned_staff_id(...)`, `staff!created_by(...)`).
