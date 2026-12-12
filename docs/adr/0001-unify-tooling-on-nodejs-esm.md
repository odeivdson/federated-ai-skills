# ADR-0001: Unify Repository Governance & Harness Tooling on Node.js ESM

- **Status:** Accepted
- **Date:** 2026-12-12
- **Authors:** Deivdson Oliveira

## Context

Originally, repository governance scripts (`validate-repo`, `check-context`, `export-ide`) were written in Python while the bundled MCP servers (`mcps/`) were written in Node.js/TypeScript. Requiring engineering squads whose primary stack is **JavaScript/TypeScript and C#** to maintain a separate Python runtime increases onboarding friction and slows adoption.

## Decision

We will unify all repository governance, context-checking, and IDE-export tooling onto **zero-dependency Node.js ESM (`*.mjs`)** scripts using built-in `node:fs`, `node:path`, `node:test`, and `node:assert/strict`—removing Python as a runtime requirement for `federated-ai-skills`.

## Alternatives Considered

- **Keep Python for scripts + Node.js for MCPs:** Rejected due to dual-runtime friction in local setups and CI pipelines.
- **Compile scripts with TypeScript:** Unnecessary build step for small CLI utilities; plain Node.js ESM (`.mjs`) executes immediately after `git clone` with zero `npm install` required for governance checks.

## Consequences

- **Positive:** Single runtime (`Node.js 22+`) across skills validation, context binding, IDE export, and MCP servers; faster onboarding for JS/TS and C# squads.
- **Negative:** Frontmatter/YAML parsing in `.mjs` remains tailored to the `context-contract.schema.json` subset rather than full arbitrary YAML.
