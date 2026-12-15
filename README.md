# federated-ai-skills

[![Validate Repository](https://github.com/odeivdson/federated-ai-skills/actions/workflows/ci-validate.yml/badge.svg)](https://github.com/odeivdson/federated-ai-skills/actions/workflows/ci-validate.yml)
![License](https://img.shields.io/badge/License-MIT-blue)
![Layer](https://img.shields.io/badge/Layer-public--core-brightgreen)

A **domain-agnostic, modular catalog of AI Skills and Agents** built for software engineering workflows—usable **100% standalone** in any single repository or composed natively with [`federated-ai-workspace`](https://github.com/odeivdson/federated-ai-workspace), without vendor lock-in or internal company context leakage.

---

## Architecture: Mechanics vs. Policy

`federated-ai-skills` enforces a strict separation between **reusable engineering mechanics** and **local domain policy**:

- **Public Core (`federated-ai-skills`):** Defines *how* to plan from specs, implement by contract, test edge cases, map legacy impact, review PRs, and curate architectural memory.
- **Local Workspace (`federated-ai-workspace`):** Supplies *what* applies locally (stacks, commands, contracts, ADRs, security/observability rules) via the official `{{NAMESPACE_KEY}}` placeholder taxonomy (`PROJECT_*`, `CMD_*`, `CTX_*`, `POL_*`).

---

## Catalog

### Skills (`skills/*/SKILL.md`)

| Skill | Purpose | Status |
| :--- | :--- | :--- |
| [`spec-to-plan`](skills/spec-to-plan/SKILL.md) | Transforms requirements and contracts into an incremental, verifiable engineering plan | `stable` |
| [`contract-driven-implementation`](skills/contract-driven-implementation/SKILL.md) | Implements changes strictly guided by input/output contracts and automated verification | `stable` |
| [`test-edge-cases`](skills/test-edge-cases/SKILL.md) | Generates unit and integration tests targeting failures, concurrency, idempotency, and boundaries | `stable` |
| [`legacy-impact-map`](skills/legacy-impact-map/SKILL.md) | Maps dependencies, couplings, side effects, and regression risks before refactoring | `stable` |
| [`skill-scaffolder`](skills/skill-scaffolder/SKILL.md) | Scaffolds new skills and agents compliant with `context-contract.schema.json` | `stable` |
| [`dlq-incident-triage`](skills/dlq-incident-triage/SKILL.md) | Diagnoses Dead-Letter Queue incidents, isolates poison pills, and checks idempotency before redrive | `stable` |
| [`adr-writer`](skills/adr-writer/SKILL.md) | Authors concise ADRs with Context, Decision, Alternatives Considered, Consequences, and FinOps | `stable` |
| [`contract-evolution-check`](skills/contract-evolution-check/SKILL.md) | Detects breaking vs. additive API/event schema changes before merge | `stable` |
| [`observability-instrumentation`](skills/observability-instrumentation/SKILL.md) | Adds structured logs, `correlationId` propagation, and metrics without PII leaks | `stable` |
| [`jira-story-alignment`](skills/jira-story-alignment/SKILL.md) | Validates branch/PR alignment against Jira Story criteria and Xray test coverage | `stable` |
| [`feature-kickoff`](skills/feature-kickoff/SKILL.md) | Reads Jira Epic/Story and drafts technical notes, subtasks, and Xray test cases | `stable` |
| [`incident-root-cause`](skills/incident-root-cause/SKILL.md) | Correlates Grafana, Dynatrace, Kibana, and read-only DB state for root-cause analysis | `stable` |
| [`change-request-prep`](skills/change-request-prep/SKILL.md) | Prepares concise Freshservice Change Requests (Executive Summary, versions, tasks, rollback) | `stable` |

### Agents (`agents/*.md`)

| Agent | Purpose | Status |
| :--- | :--- | :--- |
| [`pr-reviewer`](agents/pr-reviewer.md) | Reviews diffs for contract safety, coupling, security, observability, and test coverage | `stable` |
| [`context-curator`](agents/context-curator.md) | Extracts recurring architectural learnings into `{{CTX_INSTRUCTIONS_FILE}}` or ADRs without noise | `stable` |
| [`engineering-orchestrator`](agents/engineering-orchestrator.md) | Routes tasks via `catalog.json` to the right skill pipeline with lazy loading and checkpoints | `stable` |

### MCP Servers (`mcps/packages/*`)

One `git clone` also includes modular **Node.js / TypeScript MCP servers** so local AI agents connect directly to your delivery & runtime tools:

| MCP Server | Mode | Capabilities |
| --- | --- | --- |
| [`@dev-context-mcps/mcp-jira`](mcps/packages/mcp-jira/README.md) | Read + Gated Writes | Read Epics/Stories/Subtasks, validate branch-to-story alignment, CRUD issues, and **Xray** tests/executions |
| [`@dev-context-mcps/mcp-observability`](mcps/packages/mcp-observability/README.md) | Read-Only | Query **Kibana/Elasticsearch** logs, **Grafana** dashboards/alerts, and **Dynatrace** problems/metrics |
| [`@dev-context-mcps/mcp-data-readonly`](mcps/packages/mcp-data-readonly/README.md) | Read-Only | Schema sampling & bounded queries for **MongoDB** and **Sybase** (ODBC) |
| [`@dev-context-mcps/mcp-freshservice`](mcps/packages/mcp-freshservice/README.md) | Read + Gated Writes | Query Change Requests/assets/windows and prepare **Freshservice** GMUDs with `dryRun` gate |

```bash
# Build & test all bundled MCP servers (or run `node mcps/scripts/ensure-ready.mjs` from repo root)
cd mcps
npm install
npm run build
npm test
```

Copy [`mcps/mcp-config.example.json`](mcps/mcp-config.example.json) into your IDE MCP configuration to register all four servers. Skills and agents automatically check MCP readiness (`node mcps/scripts/ensure-ready.mjs`) when external tools are needed.

---

## Quickstart: Standalone or Federated

### Option A: Standalone (Single Repository — No Workspace Required)

1. Copy [`examples/federated-workspace/workspace.context.example.yaml`](examples/federated-workspace/workspace.context.example.yaml) to `.ai/context.yaml` in your repository and verify required bindings:
   ```bash
   node scripts/check-context.mjs --context .ai/context.yaml
   ```
2. Export resolved instructions (and optional `.mcp.json`) directly into your IDE format (`copilot`, `cursor`, `antigravity`, `claude`, or `codex`):
   ```bash
   node scripts/export-ide.mjs --target copilot --out-dir /path/to/your-repo --context .ai/context.yaml --include-mcp --strict
   ```

Standardized Jira, Xray, PR, and Code Review templates are available in [`templates/`](templates/README.md).

### Option B: Federated Multi-Repo (`federated-ai-workspace`)

1. Attach `federated-ai-skills` to your workspace:
   ```bash
   git submodule add https://github.com/odeivdson/federated-ai-skills.git .ai/skills
   ```
2. Create `.ai/workspace.context.yaml` from [`examples/federated-workspace/workspace.context.example.yaml`](examples/federated-workspace/workspace.context.example.yaml) and validate bindings:
   ```bash
   node .ai/skills/scripts/check-context.mjs --context .ai/workspace.context.yaml
   ```

### Option C: Global User-Home Installation (`~`)

Install skills, agents, and bundled MCP servers globally into your home directory (`~/.gemini/config`, `~/.copilot`, `~/.claude`, `~/.cursor`, `~/.codex`, and `~/.agents`):

```bash
# 1. Full one-command installation (all supported IDEs + copy & build MCPs into ~/.agents/mcps)
node scripts/install-global.mjs --all

# Or preview discovered tools first
node scripts/install-global.mjs --dry-run

# Or install only specific IDEs (creates missing IDE folders automatically) + build MCPs
node scripts/install-global.mjs --targets copilot,claude --build-mcps

# 2. Configure MCP credentials and verify connectivity
#    Generated MCP config with resolved paths: ~/.agents/mcp-config.json (use --print-mcp to print)
node ~/.agents/mcps/scripts/doctor.mjs

# 3. Check git for newer versions and update ~ (including MCP rebuild)
node ~/.agents/federated-update.mjs --apply --build-mcps
```

---

## Local Validation & Golden Evals

Validate schemas, official placeholders, `catalog.json`, harness scripts, and context-leak sanitization:

```bash
node --test scripts/*.test.mjs
node scripts/validate-repo.mjs
```

Behavioral regression scenarios for `pr-reviewer` and `dlq-incident-triage` live in [`examples/evals/`](examples/evals/README.md). Architectural decisions are recorded in [`docs/adr/`](docs/adr/README.md) (see [ADR-0001: Unify Tooling on Node.js ESM](docs/adr/0001-unify-tooling-on-nodejs-esm.md)).

---

## Inspiration & References

- Conceptually inspired by the **Tech Leads Club** (`agent-skills` and `harness-toolkit`) design ergonomics for modular skills, declarative catalogs, and automated repository validation.
- All skills, agents, schemas, and validation scripts in this repository are originally authored and released under the [MIT License](LICENSE).
