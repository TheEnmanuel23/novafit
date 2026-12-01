<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# NovaFit Member Portal (`apps/member` — `:3000`)

Scoped rules for the consumer self-service portal. Inherits global conventions from root `AGENTS.md`.

## 1. Authentication & Session Isolation (Critical)
- Members authenticate via synthetic Supabase Auth emails (`<username>@member.novafit.local`), resolved in `src/lib/member-session.ts` (`getCurrentMember` / `requireCurrentMember`).
- Because server data loaders (`getMemberPlansPageData`, `getMemberAttendancesPageData`) use `createServiceClient()` (bypassing RLS), **never** trust a `memberId` or `username` from client props, URL params, or `FormData` for protected routes — always derive `member.id` from `requireCurrentMember()`.
- Inside `getCurrentMember`, always call `await createClient()` *before* any `try/catch` block so Next.js dynamic rendering bailout works properly.

## 2. Routes & Onboarding Flow
- `src/app/(portal)/`: Authenticated member screens (QR pass home `/`, `/plans`, `/attendances`, `/profile`).
- `src/app/register/page.tsx`: Self-registration / password setup link sent from `apps/admin` via WhatsApp (`?username=...` / token). Keep onboarding mobile-first and friction-free.

## 3. UI, Dates & Localization
- All user-facing copy, badges, and validation errors must be in **Spanish**; currency in **`C$`** (`tabular-nums`).
- Period dates (`starts_at`, `expiration_date`) are calendar-only (`YYYY-MM-DDT00:00:00.000Z`) and must be formatted in explicit `UTC` timezone so phone timezones never shift expiration dates by a day.
- Check-in timestamps (`scanned_at`) must be formatted in **`America/Managua`** (`APP_TIMEZONE` from `@novafit/supabase/src/utils/date`).

