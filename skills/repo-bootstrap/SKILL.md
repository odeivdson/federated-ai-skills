---
name: repo-bootstrap
version: 1.2.0
status: stable
layer: public-core
compatible_with:
  - standalone
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_NAME
      description: Target repository name (inferred from root or manifest)
  optional:
    - key: PROJECT_STACK
      default: "Infer from repo manifests"
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: CTX_CONTRACTS_DIR
      default: "contracts/"
    - key: CTX_ADR_DIR
      default: "docs/adr/"
---

# Repository Bootstrap

Inspect an unfamiliar or newly onboarded repository and generate an accurate `.ai/context.yaml` and `AGENTS.md` from observed manifests, scripts, and directory structure.

## Context Resolution Protocol

1. Inspect the repository root of `{{PROJECT_NAME}}` (manifests, CI workflows, existing `{{CTX_INSTRUCTIONS_FILE}}`, `{{CTX_CONTRACTS_DIR}}`, `{{CTX_ADR_DIR}}`).
2. Apply `default` values for missing `optional` placeholders and list assumed defaults.
3. **Never** invent build/test commands, queues, or architectural rules not observed in repository files; mark unknown values as `TODO` for human confirmation.

## Execution Steps

1. **Repository Discovery:**
   - Run `node scripts/repo-snapshot.mjs` (or `~/.agents/scripts/repo-snapshot.mjs` outside this repo) first to gather stack manifests, scripts, CI workflows, convention flags, and oversized hotspots in one compact JSON call.
   - Detect `{{PROJECT_STACK}}` from manifests (`package.json`, `*.csproj`, `pom.xml`, `pyproject.toml`, `go.mod`, `Dockerfile`).
   - Extract exact build, lint, and test commands from `scripts` or CI workflows.
   - Check whether `.editorconfig`, `.gitattributes`, and linter/formatter configs exist.
2. **Draft Local Context, Instructions & Hygiene Baseline:**
   - Propose `.ai/context.yaml` as flat `KEY: "value"` pairs grouped into two commented sections:
     - `# Official federated-ai-skills context contract` — use exact official keys from `schemas/context-contract.schema.json`: `PROJECT_NAME`, `PROJECT_STACK`, `PROJECT_ARCH_PATTERN`, `CMD_BUILD`, `CMD_TEST`, `CMD_LINT`, `CTX_INSTRUCTIONS_FILE`, `CTX_DOMAIN_RULES`, `CTX_CONTRACTS_DIR`, `CTX_ADR_DIR`, `POL_SECURITY_CHECKLIST`, `POL_OBSERVABILITY`, `POL_PR_CHECKLIST`. Never invent aliases like `BUILD_COMMAND`, `TEST_COMMAND`, `LINT_COMMAND`, `CONTRACTS_DIR`, or `ADR_DIR`.
     - `# Custom project metadata (optional, ignored by check-context.mjs)` — repo-specific fields such as `REPO_STAGE`, `DEFAULT_BASE_BRANCH`, `COMMIT_CONVENTION`, `OPENAPI_CONTRACT`, `JIRA_PROJECT`.
   - `examples/federated-workspace/workspace.context.example.yaml` is optional reference only (it may not exist when running from a global install).
   - Draft a concise `{{CTX_INSTRUCTIONS_FILE}}` grounded in observed repository files.
   - If `.editorconfig` or `.gitattributes` are missing, propose stack-appropriate defaults from `templates/editorconfig.template` and `templates/gitattributes.template` without overwriting existing conventions.
3. **Human Checkpoint & Verification:**
   - Present the drafted files for user approval before writing, then validate with `node scripts/check-context.mjs --context .ai/context.yaml --agents AGENTS.md` (or `~/.agents/scripts/check-context.mjs` outside this repo; `%USERPROFILE%\.agents\scripts\check-context.mjs` in Windows `cmd.exe`).
