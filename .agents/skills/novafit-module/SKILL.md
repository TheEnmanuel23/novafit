---
name: novafit-module
description: >-
  End-to-end blueprint for creating or extending a feature module, database migration,
  RBAC permission, Server Action, or admin view in NovaFit. Activate this skill whenever
  adding a new table, permission role, POS/financial feature, or admin CRUD screen.
---

# NovaFit Feature & Module Workflow

Follow this checklist in order whenever building or extending a module in NovaFit so database schema, RLS, TypeScript types, Server Actions, and mobile UI stay aligned.

## Step 1: SQL Migration, RBAC Roles & RLS (`supabase/migrations/`)
1. Create a timestamped migration `supabase/migrations/YYYYMMDDHHMMSS_<description>.sql` using [migration-template.sql](./references/migration-template.sql) as a starting point.
2. Include audit & soft-delete columns (`deleted BOOLEAN NOT NULL DEFAULT false`, `created_at`, `updated_at`, `created_by`, `updated_by`) and attach both `update_updated_at_column()` and `set_audit_fields()` triggers.
3. Seed new RBAC roles into `roles` (`ON CONFLICT (name) DO NOTHING`) and grant defaults in `profile_roles` (`Global Admin`, `Administrador`, and `Recepcionista` if front-desk applicable).
4. Enable RLS (`ALTER TABLE ... ENABLE ROW LEVEL SECURITY`) and define explicit `SELECT`, `INSERT`, `UPDATE`, and `DELETE` policies using `has_role('<role>') OR is_global_admin()`.
   - Remember: if an edit action replaces child rows (like `sale_items`) or uploads files to `storage.objects` (`assets` bucket), grant `UPDATE`/`DELETE`/storage policies to the create/edit role too—not only `delete_*` or `manage_settings`.

## Step 2: Shared Types (`packages/types/src/index.ts`)
1. Add any new role strings to the `RoleName` union.
2. Add base table interfaces and `*WithDetails` joined interfaces.

## Step 3: Shared Queries (`packages/supabase/src/queries/`)
1. Create or update the query module in `packages/supabase/src/queries/<module>.ts` and re-export it from `packages/supabase/src/index.ts`.
2. Always filter `.eq('deleted', false)` by default.
3. Disambiguate every FK join when `created_by` / `updated_by` also point to `staff(id)`:
   - Example: `assigned_staff:staff!assigned_staff_id (id, name, username)`, `creator:staff!created_by (id, name, username)`.
4. Cast Postgres `NUMERIC` columns with `Number(row.total ?? 0)`.

## Step 4: Server Actions (`apps/admin/src/app/actions/`)
1. Verify permissions at the top of every action with `getCurrentStaff`, `isGlobalAdmin`, and `hasRole`.
2. Build timestamps in `America/Managua` (`APP_TIMEZONE`):
   - If the selected `YYYY-MM-DD` equals `toTimezoneYYYYMMDD(now, APP_TIMEZONE)`, use `now.toISOString()`.
   - Otherwise use `formatInTimeZone(now, APP_TIMEZONE, 'HH:mm:ss')` + `fromZonedTime(...)`.
3. If the feature affects **Balance** or **Cierre de caja**, check whether `closeCashRegisterAction` (`apps/admin/src/app/actions/sales.ts`) and `BalanceView.tsx` need to include it, and call `revalidatePath` for all affected routes (`/balance`, `/sales`, `/expenses`, `/inventory`, `/dashboard`).

## Step 5: Page, Mobile-First View & Navigation (`apps/admin/src/` & `packages/ui/`)
1. Before creating any new `.tsx` component in `apps/admin/src/components/`, inspect `packages/ui/src/` and `apps/member/src/components/` and apply the `@novafit/ui` Yes/No Placement Rubric in `AGENTS.md`.
2. Create `src/app/<module>/page.tsx` (Server Component checking RBAC + scoping data) and `<Module>View.tsx` (Client Component).
3. Reuse shared UI controls where applicable:
   - Shared domain cards & primitives: `@novafit/ui` (`packages/ui/src/`)
   - Payment methods: `src/components/PaymentMethodSelector.tsx`
   - Image compression (`.webp`): `src/lib/image-compression.ts`
3. Follow mobile UI rules from `AGENTS.md`:
   - Modals at `z-[100]` (above `BottomNav` `z-50`).
   - Tables with `border-separate border-spacing-0`, `overflow-auto max-h-[68dvh] overscroll-contain`, sticky header (`top-0 z-20`), and sticky first column (`left-0 z-10`, corner `z-30`).
4. Wire navigation in `UserDropdown.tsx`, `BottomNav.tsx` (if top-level), and `dashboard/page.tsx` with matching permission checks.

## Step 6: Verification
1. Run `npx tsc -p apps/admin/tsconfig.json --noEmit`.
2. Run `npm run --prefix apps/admin lint -- <new-and-modified-files>`.
3. Remind the user if a new SQL migration in `supabase/migrations/` needs to be pushed to Supabase.

