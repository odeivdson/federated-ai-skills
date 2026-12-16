# Pipeline State Checkpoint (`.ai/pipeline-state.md`)

> **Purpose:** Externalize working memory to disk so any new or compacted agent session resumes from the exact current step without re-explaining the feature.

| Field | Value |
| :--- | :--- |
| **Feature / Branch** | `<branch-name>` |
| **Jira Story** | `<PROJ-123 or N/A>` |
| **Active Pipeline** | `<e.g., spec-to-plan -> contract-driven-implementation -> test-edge-cases -> pr-reviewer>` |
| **Current Step** | `<step name & status>` |

## 1. Goal & Locked Decisions
- **Goal (1–2 sentences):** `<what is being built or fixed>`
- **Locked Technical Decisions:**
  - `<decision already approved — do not reopen without user request>`

## 2. Step Checklist
- [x] `<completed step + observed artifact>`
- [ ] `<current/next step>`

## 3. Modified Files & Commit Checkpoints
- `<path/to/file>` — `<purpose>`
- **Commits created so far:** `<commit SHA + message, or "None yet">`

## 4. Last Observed Verification
- **Command (`{{CMD_TEST}}` / `{{CMD_BUILD}}`):** `<exact command>`
- **Observed Result:** `<PASS/FAIL + counts, or UNVERIFIED (not run)>`

## 5. Exact Next Action
- `<1–2 concrete sentences describing the immediate next step upon resume>`
