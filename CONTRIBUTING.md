# Contributing

Thank you for contributing to `federated-ai-skills`. Keep changes minimal, domain-agnostic, and strictly in **English**.

## Quick Checklist

1. **Follow the Contract & Skill Anatomy:** New or edited skills/agents must conform to [`schemas/context-contract.schema.json`](schemas/context-contract.schema.json) and [`docs/skill-anatomy.md`](docs/skill-anatomy.md) (use `skills/skill-scaffolder/SKILL.md` for new artifacts).
2. **Keep Prompts Lean:** Put deep playbooks in `skills/<name>/references/*.md` and link them explicitly from `SKILL.md` (the validator flags orphan references and oversized files).
3. **Enable Local Pre-Commit Hook (once per clone):**
   ```bash
   git config core.hooksPath .githooks
   ```
4. **Sync Versions & Validate Locally:**
   ```bash
   node scripts/sync-catalog.mjs --write --bump   # when bumping catalog versions
   npm run check                                   # validate, lint, catalog, drift, links, contract, evals, tests
   ```
5. **Atomic Conventional Commits:** One logical change per commit; never commit secrets, internal company URLs, or raw PII.

See [`README.md`](README.md) for architecture and installation details.
