---
name: skill-scaffolder
version: 1.0.0
status: stable
layer: public-core
compatible_with:
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_NAME
      description: Repository name (typically federated-ai-skills)
    - key: CMD_TEST
      description: Validation command (e.g., python3 scripts/validate-repo.py)
  optional:
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: POL_PR_CHECKLIST
      default: "One skill or agent per PR, zero internal context, official placeholders only"
---

# Skill Scaffolder

Create new modular skills or agents that strictly conform to the `context-contract.schema.json` specification and official placeholder taxonomy.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}` and `catalog.json` in `{{PROJECT_NAME}}`.
2. Apply `default` values for missing `optional` placeholders and state them at the top of your response.
3. Halt and ask the user **only** if `{{PROJECT_NAME}}` or `{{CMD_TEST}}` cannot be resolved.
4. **Never** introduce custom `{{...}}` placeholders outside the official taxonomy (`PROJECT_*`, `CMD_*`, `CTX_*`, `POL_*`).

## Execution Steps

1. **Validate Scope & Naming:**
   - Confirm kebab-case naming (`^[a-z0-9]+(-[a-z0-9]+)*$`) and single-responsibility scope.
   - Target path: `skills/<name>/SKILL.md` for a skill, or `agents/<name>.md` for an agent.
2. **Generate Compliant Artifact:**
   - Include valid YAML frontmatter (`name`, `version: 1.0.0`, `status: draft|stable`, `layer: public-core`, `compatible_with`, `context_contract`).
   - Declare every official placeholder (`PROJECT_*`, `CMD_*`, `CTX_*`, `POL_*`) used in the body inside `context_contract.required` or `context_contract.optional`.
   - Include the **Context Resolution Protocol** section and neutral examples only (`OrderProcessing`, `InventoryReservation`, `CatalogSearch`, `NotificationDispatch`).
3. **Register & Validate:**
   - Add the new entry to `catalog.json`.
   - Verify `{{POL_PR_CHECKLIST}}` and run `{{CMD_TEST}}` to confirm schema, placeholder, and sanitization checks pass.
