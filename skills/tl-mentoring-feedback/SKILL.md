---
name: tl-mentoring-feedback
version: 1.0.0
status: stable
layer: public-core
compatible_with:
  - standalone
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_NAME
      description: Repository, squad, or technical context
  optional:
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: PROJECT_ARCH_PATTERN
      default: "Reference repository conventions and real-world engineering practices"
---

# Tech Lead Mentoring & Constructive Feedback

Turn recurring code-review patterns or engineering behaviors into constructive, actionable 1:1 mentoring feedback (SBI: Situation-Behavior-Impact) and a concrete growth plan—without punitive tone.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}` and any observed PRs, diffs, or review findings in `{{PROJECT_NAME}}` (`{{PROJECT_ARCH_PATTERN}}`).
2. Apply `default` values for missing `optional` placeholders and list assumed defaults.
3. Halt and ask the user **only** if `{{PROJECT_NAME}}` and the observed PR/code examples are missing.
4. **Evidence-Only Rule:** Base feedback strictly on observed code/PR examples (`file:line` or commit/PR references); never extrapolate personality traits or unverified intentions.

## Execution Steps

1. **Identify Recurring Themes (Strengths + Growth Areas):**
   - Highlight what is working well first, then group recurring technical gaps (e.g., missing regression tests, over-engineering, skipped error handling, pattern drift).
2. **Draft SBI Feedback:**
   - **Situation:** Specific PR/task context.
   - **Behavior:** Concrete observed code/design choice.
   - **Impact:** Practical effect on maintainability, regression risk, or team velocity.
3. **Actionable 2-Week Growth Plan:**
   - Propose 2–3 concrete habits or pairing exercises (e.g., running `test-edge-cases` or `proactive-app-audit` self-check before opening a PR).
