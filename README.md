# federated-ai-skills

[![Validate Repository](https://github.com/odeivdson/federated-ai-skills/actions/workflows/ci-validate.yml/badge.svg)](https://github.com/odeivdson/federated-ai-skills/actions/workflows/ci-validate.yml)
![License](https://img.shields.io/badge/License-MIT-blue)
![Layer](https://img.shields.io/badge/Layer-public--core-brightgreen)

A **domain-agnostic, modular catalog of AI Skills and Agents** built for software engineering workflows—designed to compose natively with [`federated-ai-workspace`](https://github.com/odeivdson/federated-ai-workspace) without vendor lock-in or internal company context leakage.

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

### Agents (`agents/*.md`)

| Agent | Purpose | Status |
| :--- | :--- | :--- |
| [`pr-reviewer`](agents/pr-reviewer.md) | Reviews diffs for contract safety, coupling, security, observability, and test coverage | `stable` |
| [`context-curator`](agents/context-curator.md) | Extracts recurring architectural learnings into `{{CTX_INSTRUCTIONS_FILE}}` or ADRs without noise | `stable` |

---

## Quickstart: Integrating with `federated-ai-workspace`

1. **Attach `federated-ai-skills` to your workspace** (as a Git submodule, sibling directory, or synced folder):
   ```bash
   git submodule add https://github.com/odeivdson/federated-ai-skills.git .ai/skills
   ```
2. **Create your local context binding** at `.ai/workspace.context.yaml` using [`examples/federated-workspace/workspace.context.example.yaml`](examples/federated-workspace/workspace.context.example.yaml) as a starting point.
3. **Reference the skills/agents** from your workspace `AGENTS.md`:
   - Skills resolve `required` and `optional` placeholders automatically from `.ai/workspace.context.yaml` and `AGENTS.md`, listing assumed defaults at the start of every run.

---

## Local Validation

Validate frontmatter schemas, official placeholders, `catalog.json` consistency, and context-leak sanitization with zero external dependencies:

```bash
python3 scripts/validate-repo.py
```

---

## Inspiration & References

- Conceptually inspired by the **Tech Leads Club** (`agent-skills` and `harness-toolkit`) design ergonomics for modular skills, declarative catalogs, and automated repository validation.
- All skills, agents, schemas, and validation scripts in this repository are originally authored and released under the [MIT License](LICENSE).
