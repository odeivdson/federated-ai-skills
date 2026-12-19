# Contributing to `federated-ai-skills`

Thank you for helping keep this catalog clean, modular, and domain-agnostic.

## Core Principles

1. **Atomic Pull Requests:** Submit **one skill or one agent per PR**.
2. **Zero Internal Context:** Never include company names, internal queues/topics, private URLs, local file paths, credentials, or domain-specific regulatory rules.
3. **Strict Mechanics vs. Policy Separation:** Define *how* engineering workflows execute; bind *what* applies locally via the official `{{NAMESPACE_KEY}}` taxonomy.
4. **Official Placeholders Only:** Every placeholder used in `SKILL.md` or `agents/*.md` must belong to `schemas/context-contract.schema.json` and be declared in that file's `context_contract`.
5. **Neutral Examples:** Use generic examples only (`OrderProcessing`, `InventoryReservation`, `CatalogSearch`, `NotificationDispatch`).

## Local Validation Before Committing

Run the zero-dependency Node.js ESM validator and unit tests before opening a PR:

```bash
node --test scripts/*.test.mjs
node scripts/validate-repo.mjs
node scripts/lint-repo.mjs
node scripts/sync-catalog.mjs --check
npm --prefix mcps run typecheck
```

Enable the repository's lightweight pre-commit hook to catch syntax, lint, catalog, and sanitization issues automatically before commit:

```bash
git config core.hooksPath .githooks
```

To test against custom blocked terms locally:

```bash
FORBIDDEN_TERMS_REGEX="term1|term2" node scripts/validate-repo.mjs
```
