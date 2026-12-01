#!/usr/bin/env bash
# NovaFit Stop Hook — Deterministic Verification & @novafit/ui Placement Gate
# Triggered automatically via .agents/hooks.json when the agent tries to finish a turn.
# Reads the Antigravity Stop hook JSON payload on stdin and outputs JSON on stdout.

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEFAULT_REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"

DEFAULT_REPO_ROOT="${DEFAULT_REPO_ROOT}" python3 -c '
import json
import os
import re
import subprocess
import sys
from pathlib import Path

try:
    payload = json.load(sys.stdin)
except Exception:
    payload = {}

termination_reason = payload.get("terminationReason", "NO_TOOL_CALL")
fully_idle = payload.get("fullyIdle", True)
continuation_active = payload.get("continuationActive", False)
execution_num = int(payload.get("executionNum", 0) or 0)

# Only gate normal turn completions when no background tasks are pending,
# and cap self-healing retries at 2 per user turn to prevent infinite loops.
if termination_reason != "NO_TOOL_CALL" or not fully_idle:
    print(json.dumps({"decision": "allow"}))
    sys.exit(0)

if continuation_active and execution_num >= 2:
    print(json.dumps({"decision": "allow"}))
    sys.exit(0)

workspace_paths = payload.get("workspacePaths") or []
repo_root = Path(workspace_paths[0] if workspace_paths else os.environ["DEFAULT_REPO_ROOT"]).resolve()

# Inspect modified / untracked / staged files in git working tree
git_proc = subprocess.run(
    ["git", "status", "--porcelain", "-uall"],
    cwd=repo_root,
    capture_output=True,
    text=True,
)
if git_proc.returncode != 0:
    print(json.dumps({"decision": "allow"}))
    sys.exit(0)

changed_files = []
new_files = set()
for raw_line in git_proc.stdout.splitlines():
    if len(raw_line) < 4:
        continue
    status = raw_line[:2]
    if "D" in status:
        continue
    rel_path = raw_line[3:].strip()
    if " -> " in rel_path:
        rel_path = rel_path.split(" -> ", 1)[1].strip()
    rel_path = rel_path.strip("\"")
    if (repo_root / rel_path).is_file():
        changed_files.append(rel_path)
        if status.startswith("?") or status.startswith("A"):
            new_files.add(rel_path)

if not changed_files:
    print(json.dumps({"decision": "allow"}))
    sys.exit(0)

ts_exts = (".ts", ".tsx")
lint_exts = (".ts", ".tsx", ".js", ".jsx", ".mjs")

packages_ts_changed = any(f.startswith("packages/") and f.endswith(ts_exts) for f in changed_files)
ui_pkg_changed = any(f.startswith("packages/ui/") and f.endswith(ts_exts) for f in changed_files)
admin_ts_changed = packages_ts_changed or any(f.startswith("apps/admin/") and f.endswith(ts_exts) for f in changed_files)
member_ts_changed = packages_ts_changed or any(f.startswith("apps/member/") and f.endswith(ts_exts) for f in changed_files)

admin_lint_files = [
    f[len("apps/admin/"):]
    for f in changed_files
    if f.startswith("apps/admin/src/") and f.endswith(lint_exts)
]
member_lint_files = [
    f[len("apps/member/"):]
    for f in changed_files
    if f.startswith("apps/member/src/") and f.endswith(lint_exts)
]
migration_files = [
    f for f in changed_files if f.startswith("supabase/migrations/") and f.endswith(".sql")
]

errors = []
tsc_bin = repo_root / "node_modules" / ".bin" / "tsc"
eslint_bin = repo_root / "node_modules" / ".bin" / "eslint"

# 1. TypeScript check (packages/ui)
if packages_ts_changed and tsc_bin.exists() and (repo_root / "packages/ui/tsconfig.json").exists():
    res = subprocess.run(
        [str(tsc_bin), "-p", "packages/ui/tsconfig.json", "--noEmit"],
        cwd=repo_root,
        capture_output=True,
        text=True,
    )
    if res.returncode != 0:
        out = (res.stdout + "\n" + res.stderr).strip()
        errors.append(f"[tsc packages/ui]\n{out}")

# 2. TypeScript check (apps/admin)
if admin_ts_changed and tsc_bin.exists():
    res = subprocess.run(
        [str(tsc_bin), "-p", "apps/admin/tsconfig.json", "--noEmit"],
        cwd=repo_root,
        capture_output=True,
        text=True,
    )
    if res.returncode != 0:
        out = (res.stdout + "\n" + res.stderr).strip()
        errors.append(f"[tsc apps/admin]\n{out}")

# 3. TypeScript check (apps/member)
if member_ts_changed and tsc_bin.exists():
    res = subprocess.run(
        [str(tsc_bin), "-p", "apps/member/tsconfig.json", "--noEmit"],
        cwd=repo_root,
        capture_output=True,
        text=True,
    )
    if res.returncode != 0:
        out = (res.stdout + "\n" + res.stderr).strip()
        errors.append(f"[tsc apps/member]\n{out}")

# 4. ESLint (--quiet: errors only) on modified admin & member source files
if admin_lint_files and eslint_bin.exists():
    res = subprocess.run(
        [str(eslint_bin), "--quiet", *admin_lint_files],
        cwd=repo_root / "apps/admin",
        capture_output=True,
        text=True,
    )
    if res.returncode != 0:
        out = (res.stdout + "\n" + res.stderr).strip()
        errors.append(f"[eslint apps/admin]\n{out}")

if member_lint_files and eslint_bin.exists():
    res = subprocess.run(
        [str(eslint_bin), "--quiet", *member_lint_files],
        cwd=repo_root / "apps/member",
        capture_output=True,
        text=True,
    )
    if res.returncode != 0:
        out = (res.stdout + "\n" + res.stderr).strip()
        errors.append(f"[eslint apps/member]\n{out}")

# 5. @novafit/ui Purity & Barrel Export Gate (when packages/ui changes)
if ui_pkg_changed:
    ui_src = repo_root / "packages" / "ui" / "src"
    index_file = ui_src / "index.ts"
    index_text = index_file.read_text(errors="ignore") if index_file.exists() else ""

    forbidden_import_re = re.compile(
        r"(?:from\s+|import\s*\(\s*)[\"'\''](?:next(?:/|$)|@/|apps/|@novafit/supabase/src/queries)",
        re.MULTILINE,
    )
    for f in changed_files:
        if not (f.startswith("packages/ui/src/") and f.endswith(ts_exts)):
            continue
        p = repo_root / f
        src_text = p.read_text(errors="ignore")
        if forbidden_import_re.search(src_text):
            errors.append(
                f"[@novafit/ui purity guard] {f} imports Next.js, app aliases (@/*), or DB query modules. "
                "Components in packages/ui/src/ must remain pure React (pass routing/actions via props or ReactNode slots)."
            )
        if p.name != "index.ts" and p.suffix == ".tsx":
            stem = p.stem
            export_re = re.compile(rf"[\"'\'']\./{re.escape(stem)}(?:\.tsx?)?[\"'\'']")
            if not export_re.search(index_text):
                errors.append(
                    f"[@novafit/ui export guard] {f} is not re-exported in packages/ui/src/index.ts. "
                    f"Add `export * from '\''./{stem}'\''` to packages/ui/src/index.ts."
                )

# 6. @novafit/ui Component Placement Gate (on brand-new apps/*/src/components/*.tsx files)
new_app_components = [
    f
    for f in sorted(new_files)
    if (f.startswith("apps/admin/src/components/") or f.startswith("apps/member/src/components/"))
    and f.endswith(".tsx")
]

if new_app_components:
    ui_existing = {
        p.name.lower(): f"packages/ui/src/{p.name}"
        for p in (repo_root / "packages" / "ui" / "src").glob("*.tsx")
    }
    admin_existing = {
        p.name.lower(): f"apps/admin/src/components/{p.name}"
        for p in (repo_root / "apps" / "admin" / "src" / "components").glob("*.tsx")
    }
    member_existing = {
        p.name.lower(): f"apps/member/src/components/{p.name}"
        for p in (repo_root / "apps" / "member" / "src" / "components").glob("*.tsx")
    }

    # Resolve conversation transcript if running inside Antigravity
    transcript_candidates = []
    if payload.get("transcriptPath"):
        transcript_candidates.append(Path(payload["transcriptPath"]))
    if payload.get("artifactDirectoryPath"):
        transcript_candidates.append(
            Path(payload["artifactDirectoryPath"]) / ".system_generated" / "logs" / "transcript.jsonl"
        )
    transcript_file = next((tp for tp in transcript_candidates if tp.is_file()), None)

    tool_args_blobs = []
    if transcript_file is not None:
        try:
            for line in transcript_file.read_text(errors="ignore").splitlines():
                obj = json.loads(line)
                for tc in obj.get("tool_calls") or []:
                    tool_args_blobs.append((tc.get("name", ""), json.dumps(tc.get("args") or {})))
        except Exception:
            tool_args_blobs = []

    for comp_rel in new_app_components:
        comp_path = Path(comp_rel)
        fname_lower = comp_path.name.lower()
        is_admin = comp_rel.startswith("apps/admin/")
        sibling_dir = "apps/member/src/components" if is_admin else "apps/admin/src/components"
        sibling_map = member_existing if is_admin else admin_existing

        # 6A. Hard duplicate filename collision check across packages/ui and sibling app
        if fname_lower in ui_existing:
            errors.append(
                f"[@novafit/ui duplicate guard] {comp_rel} duplicates {ui_existing[fname_lower]}. "
                "Reuse or extend the shared component in packages/ui/src/ (@novafit/ui) instead."
            )
            continue
        if fname_lower in sibling_map:
            errors.append(
                f"[@novafit/ui duplicate guard] {comp_rel} duplicates {sibling_map[fname_lower]}. "
                "Extract the shared component into packages/ui/src/ (@novafit/ui) and import it in both apps."
            )
            continue

        # 6B. Transcript proof check: ensure agent inspected packages/ui and sibling components
        # Only applies when this component was created/touched in the current conversation transcript.
        if tool_args_blobs:
            created_in_this_session = any(comp_path.name in args_str for _, args_str in tool_args_blobs)
            if created_in_this_session:
                inspected_ui_pkg = any(
                    "packages/ui" in args_str and tname != "write_file"
                    for tname, args_str in tool_args_blobs
                )
                inspected_sibling = any(
                    sibling_dir in args_str and tname != "write_file"
                    for tname, args_str in tool_args_blobs
                )
                if not (inspected_ui_pkg and inspected_sibling):
                    missing = []
                    if not inspected_ui_pkg:
                        missing.append("packages/ui/src")
                    if not inspected_sibling:
                        missing.append(sibling_dir)
                    errors.append(
                        f"[@novafit/ui placement guard] New component {comp_rel} was created without inspecting "
                        f"{'\'' and '\''.join(missing)}. Inspect both folders and evaluate the @novafit/ui Yes/No Rubric "
                        "(AGENTS.md Section 5): if both apps display or could display this UI/domain concept and it can "
                        "be pure React (props/ReactNode slots, no next/* or Server Actions), move it to packages/ui/src/ "
                        "and export it from packages/ui/src/index.ts; otherwise keep it app-local."
                    )

# 7. Supabase SQL migration RLS check
for mig in migration_files:
    sql = (repo_root / mig).read_text(errors="ignore")
    if re.search(r"\bCREATE\s+TABLE\b", sql, re.IGNORECASE) and not re.search(
        r"\bENABLE\s+ROW\s+LEVEL\s+SECURITY\b", sql, re.IGNORECASE
    ):
        errors.append(
            f"[migration guard] {mig} contains CREATE TABLE without ENABLE ROW LEVEL SECURITY."
        )

if errors:
    combined = "\n\n".join(errors)
    if len(combined) > 3500:
        combined = combined[:3500] + "\n... (truncated)"
    reason = (
        "Stop hook (verify.sh) detected verification errors in modified files. "
        "Please fix all errors below before completing your response:\n\n" + combined
    )
    print(json.dumps({"decision": "continue", "reason": reason}))
else:
    print(json.dumps({"decision": "allow"}))
'
