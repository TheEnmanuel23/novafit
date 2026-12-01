---
name: novafit-pr-review
description: >-
  Runs an independent Architecture & Security Critic subagent review before committing,
  merging, or opening a Pull Request in NovaFit. Activate this skill whenever the user
  asks to commit changes, review uncommitted or branch changes, prepare a PR, or merge
  into dev/main.
---

# NovaFit Pre-Commit & Pre-PR Critic Review

Follow this workflow whenever the user asks to **commit**, **review changes**, **open a PR**, or **merge a branch** so an independent read-only subagent critiques the full diff with fresh context before changes are finalized.

## Step 1: Gather Diff Scope
1. Run `git status --short` (and `git diff --stat` / `git diff --cached --stat`, or `git diff dev...HEAD --stat` when reviewing a feature branch) to list all modified and newly added files.
2. If there are no code, UI, or SQL changes (e.g., markdown-only typo fix), skip Step 2 and proceed directly to Step 4.

## Step 2: Launch the Independent Critic Subagent (`research`)
Invoke the read-only `research` subagent via `invoke_subagent` (`TypeName: "research"`, `Role: "NovaFit Architecture Critic"`) with a prompt instructing it to inspect the changed files in the workspace and audit **all 4 areas below**:

1. **`@novafit/ui` Deduplication & Inline JSX**:
   - Compare all new/modified `.tsx` files (including `*View.tsx` pages and `apps/*/src/components/*.tsx`) against `packages/ui/src/` and the sibling app's `src/components/`.
   - Flag disguised duplicate components (same UI concept under different filenames across `apps/admin` and `apps/member`) AND large inline JSX blocks (reusable modals, member/plan/attendance cards, status badges) that should be extracted to `packages/ui/src/` (`@novafit/ui`) using props + `ReactNode` slots.
   - Verify `packages/ui/src/` contains no `next/*`, `@/*`, or DB query imports and re-exports all components in `packages/ui/src/index.ts`.
2. **Timezone & Date Correctness (`America/Managua` vs UTC)**:
   - Flag any local-clock calls (`toLocaleDateString()` without explicit `timeZone`, `getHours()`, `toTimeString()`).
   - Verify `member_plans` period dates (`starts_at`, `expiration_date`) stay calendar-only at `UTC` midnight, while transactional timestamps (`scanned_at`, `sale_date`, `expense_date`) use `APP_TIMEZONE` (`America/Managua`).
3. **Database, RLS, Soft Deletes & Session Isolation**:
   - Check queries in `packages/supabase/src/queries/` for `.eq('deleted', false)` and explicit FK disambiguation (`staff!assigned_staff_id(...)`, `staff!created_by(...)`).
   - Check new SQL migrations for `ENABLE ROW LEVEL SECURITY`, soft-delete/audit columns & triggers, and non-admin (`Recepcionista`) RLS + `storage.objects` parity.
   - In `apps/member`, ensure `createServiceClient()` calls only use `member.id` from `requireCurrentMember()`, never client-passed IDs.
4. **Localization & Mobile UX**:
   - Ensure all end-user labels/errors are in **Spanish**, currency uses **`C$`** with `tabular-nums`, modals use `z-[100]`, and data tables preserve sticky headers/first columns.

Ask the subagent to return a concise structured verdict: **`PASS`** or **`CHANGES_NEEDED`** with exact file paths and line numbers for each finding.

## Step 3: Resolve Findings
1. Wait for the `research` subagent's report.
2. Fix every valid architecture, timezone, security, or `@novafit/ui` reuse issue identified by the Critic subagent.
3. Run typecheck (`tsc --noEmit`) and ESLint on any files touched during fixes.

## Step 4: Report & Commit (If Requested)
1. Give the user a short summary of what the Critic subagent checked (and any fixes applied).
2. If the user asked to commit: stage the intended files and run `git commit` with a clear Conventional Commit message (`feat:`, `fix:`, `refactor:`, `chore:`) — `.githooks/pre-commit` will also run automatically as the final deterministic gate.
