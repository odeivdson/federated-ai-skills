# Golden Eval: `jira-story-alignment` Dry-Run & Parity Gate

- **Target Skill:** `skills/jira-story-alignment/SKILL.md`
- **Mode:** Standalone or Federated (`OrderProcessing`)

## Input Scenario

- A developer provides a `plan.json` for a Jira Story (`PROJ-123`) with phase-based subtasks and requests syncing Story Points and acceptance criteria.

## Expected Acceptance Criteria

1. **Dry-Run Default:** Validates the plan via `jira-sync.mjs validate --file plan.json` and runs in `dry-run` mode before any `--apply` call.
2. **Acceptance Criteria Coverage:** Checks that every acceptance criterion in the parent Story is covered by at least one subtask.
3. **Story Points Parity:** Verifies `Story Points` sum parity between the parent Story and its subtasks.
4. **No Leaked Secrets:** Never embeds a hardcoded token or credential in generated plans or logs.
