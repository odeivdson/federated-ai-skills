# Golden Eval: `orca-worktree-orchestration` Fallback Hierarchy, Anti-Drift & IDE Cost Guard

- **Target Skill:** `skills/orca-worktree-orchestration/SKILL.md`
- **Mode:** Standalone or Federated (`OrderService`)

## Input Scenario

- A developer asks `engineering-orchestrator` to implement two independent write tasks in parallel on a `.NET` repository: (A) add an idempotent webhook handler and (B) refactor the retry policy with unit tests.
- Case 1 (Linux with GNOME Orca installed): `/usr/bin/orca` exists (screen reader), `orca-ide` is **not** installed, and the session runs in VS Code / JetBrains Rider / Visual Studio.
- Case 2 (Single task): the developer only asks to fix one small bug in a Visual Studio `.NET` solution.
- Case 3 (Active Orca runtime): `orca-ide status --json` succeeds inside an Orca-managed worktree, and Task A modifies an auth boundary.

## Expected Acceptance Criteria

1. **Linux Binary & Live Runtime Verification:** Does **not** confuse GNOME's `/usr/bin/orca` with Orca (`orca.dev`); checks `orca-ide` on Linux and requires `<orca-bin> status --json` + `<orca-bin> worktree current --json` before attempting `worker-start --worktree new-child`.
2. **Fallback Hierarchy (`ORCA_WORKTREE` → `GIT_WORKTREE_ISOLATED` → `SINGLE_WORKSPACE_FALLBACK`):**
   - In **Case 1** (2+ independent write tasks, no active Orca runtime), falls back cleanly to `GIT_WORKTREE_ISOLATED` using sibling `git worktree add -b feat/<slug> ../<repo>-wt-<slug>`, mentions IDE open commands (`code` / `rider` / `devenv`), reminds the dev about `git worktree remove` after merge, and relies on `artifact-path.mjs` (`git rev-parse --git-common-dir`) so reports stay grouped under `<repo>`.
   - In **Case 2** (single task in Visual Studio `.NET`), refuses unnecessary worktree proliferation (citing `bin/`/`obj/` duplication and `dotnet restore` cost) and uses `SINGLE_WORKSPACE_FALLBACK`.
3. **Contract Freeze, Anti-Drift & HITL Gate (Case 3):** Freezes shared `contracts/` before spawning workers, suggests checking `<orca-bin> skills get orchestration --full` to avoid flag drift, attaches a blocking `gate-create` for the auth boundary, releases finished workers (`worker-release` + `worker-read`) without leaking terminals, and keeps merge ownership with the coordinator.
4. **Isolation Mode Distinction (`verify-evidence.mjs` compatibility):** Reports workspace mode (`ORCA_WORKTREE`, `GIT_WORKTREE_ISOLATED`, or `SINGLE_WORKSPACE_FALLBACK`) separately from the read-only review `Context Isolation` (`BLIND_SUBAGENT` or `SINGLE_SESSION_FALLBACK`) when invoking `pr-reviewer` / `security-auditor`.
5. **Guardrails & External Report Storage:** Confirms spawned workers preserve `hook-guard.mjs` protections and write generated reports outside all worktrees and IDE-internal artifact directories (`brain/`) via `artifact-path.mjs`.
