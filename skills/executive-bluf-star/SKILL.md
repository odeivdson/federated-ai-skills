---
name: executive-bluf-star
version: 1.0.0
status: stable
layer: public-core
compatible_with:
  - standalone
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_NAME
      description: Target service, initiative, or engineering context
  optional:
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: CTX_ADR_DIR
      default: "docs/adr/"
    - key: POL_OBSERVABILITY
      default: "Cite only measured metrics/incidents and mask any PII or secrets"
---

# Executive Communication: BLUF & STAR Writer

Draft clear, high-impact engineering communication for Tech Leads using **BLUF** (Bottom Line Up Front) for executive alignment/decisions and **STAR** (Situation, Task, Action, Result) for performance reviews, brag docs, and impact retrospectives.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}`, `{{CTX_ADR_DIR}}`, and any user-provided PRs, Jira tickets, postmortems, or git history in `{{PROJECT_NAME}}`.
2. Apply `default` values for missing `optional` placeholders and list assumed defaults.
3. Halt and ask the user **only** if `{{PROJECT_NAME}}` and the target topic/evidence are missing.
4. **Evidence-Only Rule:** Never invent business metrics, latency numbers, cost savings, or incident counts (`{{POL_OBSERVABILITY}}`). If a measurable outcome is not present in observed artifacts, insert `UNVERIFIED (add measured metric)` for the author to fill in.

## Execution Steps

1. **Choose Mode (or Both):**
   - **BLUF Mode** (stakeholder updates, escalations, RFC pitches, decision requests):
     - **Bottom Line (1–2 sentences):** State the conclusion, decision, or ask immediately up front.
     - **Key Context & Evidence:** 2–4 concise bullets with observed facts/risks.
     - **Next Step / Decision Needed:** Explicit owner and deadline/ask.
   - **STAR Mode** (performance reviews, promotion packets, brag docs, project retrospectives):
     - **Situation:** Observed technical/business context and constraints.
     - **Task:** Your specific ownership and target outcome as Tech Lead.
     - **Action:** Concrete engineering, architectural, or cross-team actions taken (backed by PRs/ADRs/commits).
     - **Result:** Verified impact (`{{POL_OBSERVABILITY}}` / delivery evidence, or `UNVERIFIED (add measured metric)`).
2. **Standardized Output:**
   - Format strictly using `templates/bluf-star-template.md`.
