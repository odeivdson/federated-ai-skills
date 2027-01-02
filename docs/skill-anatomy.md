# Skill Anatomy (Canonical Contract)

Every skill under `skills/<name>/SKILL.md` follows this compact contract so skills stay **portable, low-token, verifiable, and non-duplicated**.

## 1. Frontmatter & Progressive Disclosure

- Keep YAML frontmatter minimal (`name`, `description`, `version`, `status`, `context_contract`).
- **Always-on routing budget:** target **~100 tokens** per skill `description` (every installed skill's metadata loads in *every* session).
- **On-demand body:** keep `SKILL.md` focused (typically `<= ~2,000–5,000` tokens); move deep playbooks, schemas, or examples into `skills/<name>/references/*.md` and link them explicitly.
- **Optional XML delimiters:** for larger bodies, simple tags (e.g., `<rules>`, `<examples>`, `<data>`) help separate instructions from data/examples.
- **Optional cross-CLI metadata:** use concise compatibility notes when a skill targets specific runtimes (`claude`, `codex`, `copilot`, `gemini`, `cursor`, `generic`).

## 2. Recommended `SKILL.md` Sections

| Section | Purpose |
| :--- | :--- |
| **Overview** | What the skill does and why it exists (2–3 lines). |
| **When to Use** | Clear trigger conditions and when *not* to use it. |
| **Process** | Ordered, actionable steps with exact commands (`MUST` over `should`). |
| **Common Rationalizations** | Short table of excuses agents use to skip steps + direct rebuttals. |
| **Red Flags** | Signals the skill is being misapplied or drifted. |
| **Verification** | Concrete exit criteria and evidence required before finishing. |

## 3. Portability & Governance Rules

- **Write the procedure, not the workaround:** never hardcode a specific model name, model version, or single-vendor private tool name inside a portable `SKILL.md`.
- **Avoid duplication:** link shared contracts/templates instead of copying prose across skills.
- **Transcript review during evals:** run `node scripts/run-evals.mjs --fixtures examples/evals/fixtures` **and** inspect execution transcripts when authoring or changing a skill to catch shortcuts synthetic pass/fail checks miss.

## 4. Validation

Run `npm run check` (covers `validate-repo.mjs`, `lint-repo.mjs`, `sync-catalog.mjs --check`, `check-drift.mjs`, `check-links.mjs`, `check-json-contract.mjs`, `run-evals.mjs`, and all unit tests).

## 5. Rejected / Deferred Skill Proposals Ledger

Record declined or overlapping skill proposals here to prevent duplicate work:

| Date | Proposal | Overlap / Reason | Evidence / Link |
| :--- | :--- | :--- | :--- |
| _YYYY-MM-DD_ | _Short name_ | _Duplicate of existing skill / low ROI / vendor-specific_ | _Issue or PR link_ |

## 6. Vendor / Stack Skill Overlays & Doc-to-Skill Workflow

- **Core catalog vs. optional overlays:** keep this repository focused on portable, high-trust engineering workflows. Layer vendor- or framework-specific skills (e.g., official framework docs converted to `SKILL.md`) in a separate local or squad repository alongside `~/.agents/skills/` rather than bloating the core catalog.
- **Doc-to-skill conflict check:** before adopting a skill generated from internal runbooks/ADRs, verify: (1) no overlapping trigger with existing skills, (2) zero contradiction with `AGENTS.md` or safety guardrails, (3) sanitized paths/secrets (`node scripts/validate-repo.mjs --scan-file <path>`), and (4) `description` fits the routing budget (`~100` tokens).


