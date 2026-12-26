---
name: orca-worktree-orchestration
version: 1.0.1
status: stable
layer: public-core
compatible_with:
  - standalone
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_STACK
      description: Primary language, framework, and runtime of the target repository
  optional:
    - key: CMD_TEST
      default: "Run the repository's existing automated test suite"
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: CTX_CONTRACTS_DIR
      default: "contracts/"
    - key: POL_PR_CHECKLIST
      default: "Tests pass, contracts preserved, and zero hardcoded secrets"
---

# Orca Worktree Orchestration

Bridge `engineering-orchestrator` with **Orca (`orca.dev`)** so concurrent file-modifying tasks run in isolated Git worktrees without branch, staging, or file collisions—while preserving zero-dependency standalone fallback when Orca is unavailable.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}` and inspect active contracts in `{{CTX_CONTRACTS_DIR}}` before splitting parallel implementation work.
2. Apply `default` values for missing `optional` placeholders and list assumed defaults.
3. Halt and ask the user **only** if `{{PROJECT_STACK}}` cannot be resolved or safely inferred.
4. **Never** treat Orca as a mandatory runtime dependency; fall back cleanly to single-workspace execution when unavailable.

## Runtime Detection & Graceful Fallback

Check both the binary name and a **live Orca runtime** before using orchestration commands:

1. **Resolve the CLI binary:**
   - Check `orca` (macOS, Windows, default) and **`orca-ide`** (Linux, where GNOME Orca owns `/usr/bin/orca`).
   - Use `orca-dev` only when `ORCA_DEV_REPO_ROOT` is explicitly set.
2. **Verify active runtime & managed worktree:**
   - Run `<orca-bin> status --json` — it must succeed (Orca desktop/server running, with Orchestration enabled under `Settings → Experimental`).
   - Run `<orca-bin> worktree current --json` — confirm the calling terminal is inside an Orca-managed Git worktree (`--worktree new-child` fails with `selector_not_found` from unmanaged terminals).
3. **Version-matched flag discovery (anti-drift):**
   - Run `<orca-bin> skills get orchestration --full` (when supported) to match the installed binary's exact flags rather than relying on static documentation.
4. **Graceful fallback:**
   - If the binary is missing, `status --json` fails, Orchestration is disabled, or the workspace is unmanaged:
     - For **2+ independent write/implementation tasks**, use the intermediate **`GIT_WORKTREE_ISOLATED`** fallback below (native `git worktree add`).
     - For a **single task**, fall back directly to standard single-workspace execution and report `SINGLE_WORKSPACE_FALLBACK` explicitly.

## Native Git Worktree Fallback (`GIT_WORKTREE_ISOLATED`)

When Orca is unavailable but 2+ independent write tasks benefit from physical isolation (works natively in **VS Code**, **JetBrains/Rider**, and **Visual Studio**):

1. **Cost Guard (Especially Visual Studio / .NET):**
   - Only create extra worktrees for **2+ independent write tasks** (or a long-running parallel review branch). Each worktree duplicates build artifacts (`bin/`, `obj/`, `node_modules/`) and requires `dotnet restore` / dependency restore in Visual Studio—stay in the main workspace for single tasks.
2. **Create Sibling Worktrees Outside the Main Repo:**
   ```bash
   git worktree add -b feat/<slug> ../<repo>-wt-<slug>
   ```
   - `artifact-path.mjs` automatically resolves the main repository name via `git rev-parse --git-common-dir`, so generated reports stay grouped under the same `<repo>` folder.
3. **Open in the Developer's IDE (Optional):**
   - **VS Code:** `code ../<repo>-wt-<slug>`
   - **JetBrains / Rider:** `rider ../<repo>-wt-<slug>` (or `idea` / `webstorm`)
   - **Visual Studio:** `devenv ../<repo>-wt-<slug>/<Solution>.sln`
4. **Integrate & Clean Up:**
   - After merging/cherry-picking and verifying `{{CMD_TEST}}`, remove temporary worktrees so disk and branch lists stay clean:
     ```bash
     git worktree remove ../<repo>-wt-<slug>
     ```

## Parallel Dispatch Protocol

Use this workflow when running with an active Orca runtime (`ORCA_WORKTREE`) and two or more **independent write/implementation tasks** can run safely in parallel:

1. **Freeze Shared Contracts First:**
   - Confirm shared schemas/APIs in `{{CTX_CONTRACTS_DIR}}` are agreed before spawning write workers. Pause for human confirmation if a contract change is breaking.
2. **Create Run & Task DAG:**
   - Register the run: `<orca-bin> orchestration run-create --objective "<objective>" --json`.
   - Register tasks with explicit dependencies: `<orca-bin> orchestration task-create --spec "<task>" [--deps '["<taskId>"]'] --json`.
3. **Spawn Isolated Workers:**
   - Check available agent CLIs (`<orca-bin> agent list` / configured IDs such as `claude`, `codex`, `gemini`, or `cursor`).
   - Start one supervised worker per independent task in its own child worktree:
     ```bash
     <orca-bin> orchestration worker-start --task <taskId> --worktree new-child --agent <cli> --json
     ```
   - Pass `--setup run` when the child worktree needs project setup hooks before edits.
4. **Monitor & Enforce HITL Decision Gates:**
   - Wait for completion/escalations with `<orca-bin> orchestration check --wait`. (Treat a wait timeout as a checkpoint, not a worker failure.)
   - For high-risk boundaries (migrations, auth, public contracts), attach blocking decision gates via `<orca-bin> orchestration gate-create --task <taskId> --reason "<reason>"` and resolve only after verification via `gate-resolve`.
5. **Release Cleanly (No Leaked Terminals):**
   - Release finished workers with `<orca-bin> orchestration worker-release` and inspect output via `<orca-bin> orchestration worker-read` instead of keeping completed terminals open.
6. **Integrate & Verify:**
   - The coordinator owns merging/cherry-picking worker branches (workers do not auto-merge).
   - Run `{{CMD_TEST}}` on the integrated diff, then dispatch `pr-reviewer` and `security-auditor` (`{{POL_PR_CHECKLIST}}`).

## Guardrails & External Report Storage

- Every spawned worker **must** preserve `hook-guard.mjs` protections (zero secret reads or env dumps, zero theater tests, HITL gates on high-risk domains) and `{{POL_PR_CHECKLIST}}`.
- Generated reports, audits, reviews, and impact maps **must** be written outside all Git worktrees and IDE-internal artifact directories (e.g., Antigravity `brain/`) using `artifact-path.mjs` (`<SystemDrive>\temp\federated-ai-skills\<repo>\` on Windows, `/tmp/federated-ai-skills/<repo>/` on Linux/macOS).

## Output Summary Requirements

- State execution mode explicitly: `ORCA_WORKTREE`, `GIT_WORKTREE_ISOLATED`, or `SINGLE_WORKSPACE_FALLBACK` (with reason if fallen back).
- List Run ID, Task IDs, assigned agent CLIs, and merge order when `ORCA_WORKTREE` is used; list created/removed worktree paths when `GIT_WORKTREE_ISOLATED` is used.
- Include observed `{{CMD_TEST}}` results and any pending HITL gates or `UNVERIFIED` items.
