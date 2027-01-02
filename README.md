# federated-ai-skills

[![Validate Repository](https://github.com/odeivdson/federated-ai-skills/actions/workflows/ci-validate.yml/badge.svg)](https://github.com/odeivdson/federated-ai-skills/actions/workflows/ci-validate.yml)
![License](https://img.shields.io/badge/License-MIT-blue)
![Layer](https://img.shields.io/badge/Layer-public--core-brightgreen)

**46 skills · 4 agents · 8 MCP servers · 57 scripts · 33 templates · 29 golden evals · 231 automated tests**

A **domain-agnostic, modular catalog of AI Skills, Agents, MCP Servers, and deterministic hooks** for software engineering workflows—usable **100% standalone** in any repository or composed with [`federated-ai-workspace`](https://github.com/odeivdson/federated-ai-workspace), with zero vendor lock-in or internal company leakage.

> **Language Policy:** All catalog artifacts stay strictly in **English**. When working on a target repository, agents respond and write reports in the **developer's language** ([`docs/orchestrator-guardrails.md`](docs/orchestrator-guardrails.md)).

---

## Why This Exists

- **Mechanics vs. Policy:** Reusable engineering workflows live here (`public-core`); local stacks, commands, contracts, and ADRs are injected via `{{NAMESPACE_KEY}}` placeholders (`PROJECT_*`, `CMD_*`, `CTX_*`, `POL_*`).
- **Deterministic Scripts Before Raw Reading:** Zero-dependency Node.js ESM helpers (`ADR-0001`) triage diffs, trace microservices/SQL/BPMN, check contracts/migrations/IaC, and batch-sync Jira before bulky files ever touch the LLM context.
- **Anti-Bias & Safety Enforcement:** Cross-IDE lifecycle hooks (`hook-guard.mjs`) enforce secret protection, out-of-repo report paths, evidence verification, HITL checkpoints, and unranged large-read protection (`large-read-guard`).

```mermaid
flowchart LR
  Dev["Developer Prompt"] --> Orch["engineering-orchestrator"]
  Orch --> Hooks["PreToolUse Hooks<br/>secrets / HITL / large-read"]
  Hooks --> Scripts["Deterministic .mjs Scripts<br/>triage / SQL / flow / contracts"]
  Scripts --> Exec["Lazy-Loaded Skills + MCPs<br/>code / Jira / DB / logs"]
  Exec --> Gate["Stop Gate<br/>verify-evidence + tests"]
  Gate --> Out["Out-of-Repo Reports<br/>+ _runs.jsonl Telemetry"]
```

---

## Repository Map

| Folder | Contents | Index |
| :--- | :--- | :--- |
| **`skills/`** | 46 lazy-loaded engineering skills (planning, implementation, testing, legacy/SQL, Camunda BPMN, SRE/DLQ, audits, RFCs) | [`skills/README.md`](skills/README.md) |
| **`agents/`** | 4 specialized agents: [`engineering-orchestrator`](agents/engineering-orchestrator.md), [`pr-reviewer`](agents/pr-reviewer.md), [`security-auditor`](agents/security-auditor.md), [`context-curator`](agents/context-curator.md) | `agents/*.md` |
| **`scripts/`** | 57 zero-dependency Node.js ESM scripts, cross-IDE Lifecycle Hooks Matrix, and opt-in anonymous feedback | [`scripts/README.md`](scripts/README.md) |
| **`mcps/`** | 8 modular TypeScript MCP servers (Jira/Xray, Observability, MongoDB/Sybase, Freshservice, Git hosting, Confluence, Kafka/RabbitMQ, Postgres/Redis) | [`mcps/README.md`](mcps/README.md) |
| **`templates/`** | 33 standardized templates (PR, Code Review, Audits, RFC, Jira/Xray, `jira-sync-plan.template.json`, interactive HTML report, CI gates) | [`templates/README.md`](templates/README.md) |
| **`docs/`** | [Squad 5-min guide](docs/getting-started-squad.md), [on-demand guardrails §1–§19](docs/orchestrator-guardrails.md), [design & data trade-offs](docs/design-and-data-tradeoffs-guide.md), and [ADRs](docs/adr/README.md) | `docs/` |
| **`examples/evals/`** | 29 golden behavioral regression evals (29/29 offline fixtures, CI-gated) | [`examples/evals/README.md`](examples/evals/README.md) |
| **`schemas/`** | JSON Schemas for `context-contract` and privacy-safe `feedback-event` payloads | `schemas/` |

---

## Quickstart

### Option A: Global Installation (`~`) — Recommended

Installs skills, agents, scripts, templates, and hooks across Antigravity, Gemini CLI, Copilot (VS Code, VS 2026, Rider, CLI), Claude Code, Cursor, Codex, and `~/.agents`:

```bash
# Zero-clone install via npm (once published via OIDC — see #8)
npx federated-ai-skills install --all

# Or install from a cloned repo (all detected/supported IDEs + bundled MCP servers)
node scripts/install-global.mjs --all

# Fast sync (skills, agents, scripts, templates, hooks — skip MCP copy/build)
node scripts/install-global.mjs --all --no-mcps

# Verify health, hook latency, cross-IDE parity, and usage insights
node ~/.agents/scripts/doctor.mjs
node ~/.agents/scripts/doctor.mjs --diagnose-hooks
node ~/.agents/scripts/doctor.mjs --insights

# Pull latest updates into ~
node ~/.agents/federated-update.mjs --apply --build-mcps
```

### Option B: Per-Repository Export

```bash
node scripts/check-context.mjs --context .ai/context.yaml
node scripts/export-ide.mjs --target antigravity --out-dir /path/to/repo --context .ai/context.yaml --include-mcp --include-hooks --strict
```

### Building Bundled MCP Servers

```bash
node mcps/scripts/ensure-ready.mjs   # or: cd mcps && npm install && npm run build && npm test
```

Copy [`mcps/mcp-config.example.json`](mcps/mcp-config.example.json) (or use the auto-generated `~/.agents/mcp-config.json`) in your IDE MCP settings. See [`mcps/README.md`](mcps/README.md) for environment variable setup.

---

## 1-Minute Example

```bash
# Deterministic PR triage (zero tokens spent reading raw diffs)
node ~/.agents/scripts/pr-triage.mjs --base origin/main

# Idempotent Jira Story + subtask batch sync (dry-run default before --apply)
node ~/.agents/scripts/jira-sync.mjs sync --file plan.json

# Consolidated usage, hook latency, MCP registration, and cross-IDE sync parity
node ~/.agents/scripts/doctor.mjs --insights
```

---

## Local Validation

```bash
npm run check                                   # validate, lint, catalog, drift, links, 31 probes, 29 evals & 231 tests
# or via unified CLI:
node scripts/cli.mjs check
```

See [`CONTRIBUTING.md`](CONTRIBUTING.md), [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md), [`SECURITY.md`](SECURITY.md), and [`CHANGELOG.md`](CHANGELOG.md) (roadmap tracked in GitHub Milestones).
Docs: [`docs/architecture.md`](docs/architecture.md) · [`docs/skill-anatomy.md`](docs/skill-anatomy.md) · [`docs/benchmarks.md`](docs/benchmarks.md) · [`docs/troubleshooting.md`](docs/troubleshooting.md) · [`docs/instruction-scoping.md`](docs/instruction-scoping.md) · [`docs/script-output-contract.md`](docs/script-output-contract.md) · [`docs/data-flow-and-privacy.md`](docs/data-flow-and-privacy.md).

---

## Inspiration & License

- Conceptually inspired by **Tech Leads Club** (`agent-skills` and `harness-toolkit`) design ergonomics for modular skills, declarative catalogs, and automated validation.
- Originally authored and released under the [MIT License](LICENSE).
