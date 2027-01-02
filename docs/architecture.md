# Architecture Overview

`federated-ai-skills` is organized as four clean, acyclic layers separating **declarative knowledge**, **deterministic local enforcement**, **cross-IDE distribution**, and **optional external integrations**.

## Four-Layer Architecture

```mermaid
flowchart LR
  subgraph L1["1. Declarative (Contracts & Knowledge)"]
    CAT["catalog.json · schemas/"]
    SK["skills/ (46) · agents/ (4)"]
    TPL["templates/ · docs/adr/"]
  end
  subgraph L2["2. Deterministic (Zero-Dep, Node >=20)"]
    VAL["validate-repo.mjs"]
    HOOK["hook-guard.mjs"]
    CLI["cli.mjs · spec-* · check-* · doctor"]
  end
  subgraph L3["3. Cross-IDE Distribution"]
    INST["install-global · manifest · renderers · export-ide"]
  end
  subgraph L4["4. Integrations (TypeScript, Node >=22)"]
    MCP["mcps/packages/ (8 MCPs + shared)"]
  end

  L1 --> L2
  L1 --> L3
  L2 --> L3
  L3 --> L4
```

## End-to-End Workflow

```mermaid
flowchart LR
  C["Context<br/>check-context.mjs"] --> S["Spec<br/>spec-to-plan"]
  S --> E["Slice Execution<br/>fresh session + MUST criteria"]
  E --> H["Hooks<br/>secrets / HITL / large-read"]
  H --> M["Optional MCPs<br/>read-only by default"]
  M --> V["Verify<br/>tests + spec-drift + verify-evidence"]
  V --> R["Release<br/>SBOM + SLSA + SHA256SUMS"]
```

## Key Design Decisions & Contracts

- **Zero external dependencies in root `scripts/*.mjs`:** [`docs/adr/README.md`](adr/README.md) (`ADR-0001`).
- **Standardized JSON output envelopes:** [`docs/script-output-contract.md`](script-output-contract.md) (checked by `scripts/check-json-contract.mjs`).
- **Local-first data flow & privacy guarantees:** [`docs/data-flow-and-privacy.md`](data-flow-and-privacy.md).
- **Instruction scoping & guardrails:** [`docs/instruction-scoping.md`](instruction-scoping.md) · [`docs/orchestrator-guardrails.md`](orchestrator-guardrails.md).
- **Canonical skill contract:** [`docs/skill-anatomy.md`](skill-anatomy.md).

## MCP vs. CLI vs. Skill Decision Matrix (Triple-Packaging Pattern)

Choose the lightest layer that satisfies the task — or package high-value capabilities across multiple layers when both interactive control and deterministic CI reuse matter:

| Surface | Best For | Context Cost | Repository Examples |
| :--- | :--- | :--- | :--- |
| **MCP server (`mcps/`)** | Stateful, continuous control or authenticated external system integration (read-only by default, gated writes) | Tool schemas loaded when server is active | `mcp-jira`, `mcp-observability`, `mcp-git-hosting` |
| **Zero-dep CLI (`scripts/*.mjs`)** | Deterministic, fast, repeatable checks reusable by humans, CI gates, and agents (`--json`) | Zero until invoked; compact stdout/summary | `validate-repo.mjs`, `check-bpmn.mjs`, `diff-contracts.mjs` |
| **Skill (`skills/*/SKILL.md`)** | Load-only-when-needed engineering workflows, review checklists, and domain judgment | Small frontmatter baseline; body loaded on demand | `spec-to-plan`, `db-migration-safety`, `camunda-bpmn-authority` |

