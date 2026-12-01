# `@novafit/ui` — Shared UI Package Rules (`packages/ui`)

Scoped rules for authoring components in `packages/ui/src/`. Inherits global conventions from root `AGENTS.md`.

## 1. Pure React Boundary (Strict — Enforced by `verify.sh`)
- **Allowed imports**: `react`, `react-dom`, `@novafit/types`, pure helpers in `@novafit/supabase/src/utils/*`, and relative files inside `packages/ui/src/`.
- **Forbidden imports**: **Never** import from `next/*` (`next/link`, `next/navigation`, `next/image`), app path aliases (`@/*`), `apps/*`, Server Actions, or Supabase client/query modules that perform database/network I/O.
- Pass navigation/actions from `apps/admin` or `apps/member` via callbacks (`onClose?: () => void`) or `ReactNode` slots (`headerActions?: ReactNode | undefined`, `footerActions?: ReactNode | undefined`), following the pattern in `src/MemberProfileCards.tsx`.

## 2. TypeScript & Barrel Exports (Enforced by `verify.sh`)
- `tsconfig.base.json` enables `"exactOptionalPropertyTypes": true` and `"noUncheckedIndexedAccess": true`. Explicitly include `| undefined` on optional props (`title?: string | undefined`) when callers may pass `undefined` values.
- Every public component module `packages/ui/src/<Component>.tsx` **must** be re-exported from `packages/ui/src/index.ts`.

## 3. Styling, Layering & Localization
- Both `apps/admin/src/app/globals.css` and `apps/member/src/app/globals.css` scan `@source "../../../../packages/ui/src";` and share the same Tailwind v4 `@theme` design tokens (`glass`, `bg-surface`, `text-muted-foreground`, `text-accent`, etc.).
- Modal/dialog backdrops must use `z-[100]` and safe-area mobile padding so they layer cleanly above `.bottom-nav` (`z-50`) in `apps/admin`.
- All visible labels, empty states, and badges must be in **Spanish**, currency in **`C$`** (`tabular-nums`), period dates formatted in `UTC`, and instants formatted in `America/Managua`.
