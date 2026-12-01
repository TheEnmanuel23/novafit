# NovaFit — Agent Rules & Project Standards

NovaFit is a mobile-first gym management & POS monorepo (Turborepo + Next.js App Router + Supabase + Tailwind CSS v4).

## 1. Monorepo Architecture
- `apps/admin` (`:3010`): Staff & POS portal. Server Components (`page.tsx`) enforce RBAC and scope data; Client Components (`*View.tsx`) render UI; Server Actions (`src/app/actions/*.ts`) mutate data and call `revalidatePath`.
- `apps/member` (`:3000`): Member self-service portal under `src/app/(portal)/` (QR pass, active plan, profile, history).
- `packages/ui` (`@novafit/ui`): Shared pure-React design system & domain cards consumed by both `apps/admin` and `apps/member` (`src/index.ts`).
- `packages/types`: Shared TypeScript domain interfaces and `RoleName` union (`src/index.ts`).
- `packages/supabase`: Supabase clients, domain queries (`src/queries/*.ts`), and date/member utilities (`src/utils/date.ts`, `src/utils/member.ts`).
- `supabase/migrations`: Ordered SQL migrations, triggers (`update_updated_at_column`, `set_audit_fields`), RBAC roles, and RLS policies.

## 2. Language & Currency Conventions
- **Code & Database**: All identifiers, table/column names, TypeScript types, and routes must be in **English**.
- **User Interface**: All end-user labels, helper text, badges, and error messages must be in **Spanish**.
- **Currency**: Nicaraguan Córdoba **`C$`** formatted with `es-NI` locale and `tabular-nums`.

## 3. Timezone & Date Handling (Critical — Avoid UTC Bugs)
Always use Nicaragua time (**`America/Managua`**, `APP_TIMEZONE`) via `packages/supabase/src/utils/date.ts` (`getAppDate`, `getTodayYYYYMMDD`, `toTimezoneYYYYMMDD`, `formatDateTime`, `formatInTimeZone`, `fromZonedTime`).
- **Never** rely on server-local or browser-local clock methods (`toTimeString()`, `getHours()`, `toLocaleDateString()` without an explicit `timeZone`) — Vercel runs in **UTC** (6 hours ahead of Managua, crossing midnight at 6:00 PM local time).
- **Period Dates (`starts_at`, `expiration_date` on `member_plans`)**:
  - Calendar-day only (`YYYY-MM-DD`); time of day is ignored.
  - Stored at midnight UTC (`YYYY-MM-DDT00:00:00.000Z`) and parsed/formatted with explicit `UTC` timezone so browser offsets never shift the day.
- **Transactional & Audit Timestamps (`created_at`, `updated_at`, `scanned_at`, `sale_date`, `expense_date`)**:
  - Stored as exact `TIMESTAMPTZ` instants.
  - When a user selects today's date (`saleDateYMD === toTimezoneYYYYMMDD(now, APP_TIMEZONE)`), store `now.toISOString()`. When a user picks another date, combine `YYYY-MM-DD` with `formatInTimeZone(now, APP_TIMEZONE, 'HH:mm:ss')` via `fromZonedTime(..., APP_TIMEZONE)`.
- **Member Plan Expiration & Same-Day Re-entry (`processCheckIn`)**:
  - If `visits_remaining` reaches `0`, the plan is visually marked **Expirado**.
  - **Daily Grace Period**: Check-ins are validated per calendar day. If a member uses their last visit today (dropping remaining visits to `0`), `processCheckIn` detects today's attendance and allows multiple re-entries during that same calendar day (`¡Bienvenido!`, balance `0`), blocking entry starting the next day.

## 4. Database, PostgREST & RBAC Rules
- **Soft Deletes Only**: Never hard-delete business records (`members`, `staff`, `products`, `sales`, `expenses`). Use `deleted = true` (or `is_active = false` + Supabase Auth `ban_duration` for offboarded staff).
- **Disambiguate PostgREST Joins**: Because tables carry `created_by` and `updated_by` FKs to `staff(id)`, always specify the exact FK on embedded joins (e.g., `profile:profiles!profile_id(...)`, `assigned_staff:staff!assigned_staff_id(...)`, `creator:staff!created_by(...)`).
- **RBAC & RLS Parity**:
  - `has_role()` and `is_global_admin()` require `staff.deleted = false AND staff.is_active = true`.
  - Whenever adding a feature or storage path, ensure RLS policies on tables (`SELECT`, `INSERT`, `UPDATE`, `DELETE`) and `storage.objects` (`assets` bucket) grant access to the relevant non-admin roles (e.g., `Recepcionista`), not just `is_global_admin()`.
- **Cash Register (`Cierre de caja`)**:
  - Registering a new sale (`createSaleAction`) requires an open `cash_register_sessions` shift.
  - Receptionists without `view_balance` are isolated to their own shift ("Mi Caja") and cannot close or sell on another receptionist's open shift.
  - Paid cash sales (`+`) and paid cash expenses (`-`) recorded during an open shift adjust `expected_cash_amount`.

## 5. UI, `@novafit/ui` Rubric & Mobile-First Standards
- **Shared Component Placement Rubric (`packages/ui` vs `apps/*/src/components`) — Mandatory Check**:
  Before creating any new `.tsx` component in `apps/admin/src/components/` or `apps/member/src/components/`, always inspect `packages/ui/src/` and the sibling app's `src/components/` first (enforced by `verify.sh`):
  - **YES -> Create in `packages/ui/src/` (`@novafit/ui`) and export in `packages/ui/src/index.ts` IF ALL are true**:
    1. Both `apps/admin` (`:3010`) and `apps/member` (`:3000`) display—or could reasonably display—the same domain view (member/plan/attendance cards, status/expiration badges, QR pass UI) OR generic UI primitive (modals/dialogs, icons, empty states, pills, back links).
    2. It can be written as pure React UI (props, callbacks, or `ReactNode` action slots like `headerActions?: ReactNode | undefined`) with **no** `next/*` imports, **no** Server Actions, and **no** staff RBAC checks.
  - **NO -> Keep in `apps/admin/src/components/` or `apps/member/src/components/` IF ANY is true**:
    1. It is tightly bound to a single portal's workflow, Server Actions, POS/cash-register state, or auth/RBAC navigation (e.g., `ProductForm`, `PaymentMethodSelector`, `BottomNav`, `MemberAuthScreen`).
    2. App-specific buttons can be passed into an existing `@novafit/ui` component via a `ReactNode` slot instead of duplicating the card.
- **Modal Layering**: Always use `z-[100]` on modal/drawer backdrops so they render above `.bottom-nav` (`z-index: 50`), and include safe-area bottom padding on mobile bottom sheets.
- **Data Tables**: Wrap tables in `overflow-auto max-h-[68dvh] overscroll-contain` with `border-separate border-spacing-0`, a sticky header (`sticky top-0 z-20`), a sticky first column (`sticky left-0 z-10`, top-left `th` at `z-30`), explicit `min-w-*` on numeric columns/inputs, and `tabular-nums`.
- **Image Uploads**: Always compress and convert uploaded images client-side to **`.webp`** using `compressImageFile` (`apps/admin/src/lib/image-compression.ts`) before sending `FormData` to Server Actions (keeps mobile camera photos well below Next.js / Vercel body limits).

## 6. Verification Before Finishing
After modifying TypeScript or UI files, always verify (also enforced automatically by `.agents/scripts/verify.sh`):
- Typecheck: `npx tsc -p packages/ui/tsconfig.json --noEmit`, `npx tsc -p apps/admin/tsconfig.json --noEmit`, and/or `npx tsc -p apps/member/tsconfig.json --noEmit`
- Lint: `npm run --prefix apps/admin lint -- <modified-files>` (and/or `apps/member`)

