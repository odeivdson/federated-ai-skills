---
name: tech-debt-business-case
version: 1.0.0
status: stable
layer: public-core
compatible_with:
  - standalone
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_NAME
      description: Target service or product area
  optional:
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: CTX_DOMAIN_RULES
      default: "Ground risk assessments in observed code, incidents, or audit findings"
    - key: POL_OBSERVABILITY
      default: "Reference observed incident/error/latency signals if available"
---

# Tech Debt Business Case & Sprint Prioritizer

Translate technical debt, `proactive-app-audit` findings, and `god-class-decomposition` candidates into objective business-impact cases ready for Product Owner and management prioritization.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}` and any audit findings, incident/postmortem notes, or code hotspots in `{{PROJECT_NAME}}`.
2. Apply `default` values for missing `optional` placeholders and list assumed defaults.
3. Halt and ask the user **only** if `{{PROJECT_NAME}}` or the technical debt evidence is missing.
4. **Evidence-Only Rule:** Never invent revenue loss, SLA breaches, or incident counts; cite only observed `file:line` hotspots, `{{POL_OBSERVABILITY}}` metrics, or Jira/postmortem evidence (`UNVERIFIED` if not measured).

## Execution Steps

1. **Map Technical Debt to Business Risk:**
   - Group technical items by concrete impact dimension: **Outage/Regression Risk**, **Delivery Lead-Time Drag**, **Security/Compliance Exposure**, or **Cloud/DB Cost (FinOps)**.
2. **Rank by Impact-to-Effort Leverage:**
   - Order items descending by risk reduction / velocity gain vs. engineering effort (`Quick Win` vs. `Strategic`).
3. **Draft Sprint-Ready Proposal:**
   - Produce an executive comparison table + ready-to-create Jira Epic/Story drafts (Problem, Business Risk of Inaction, Acceptance Criteria, Rollout Safety) so PO/Stakeholders can slot them into the roadmap.
