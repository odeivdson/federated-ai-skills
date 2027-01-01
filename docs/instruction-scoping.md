# Hierarchical Instruction Scoping

`federated-ai-skills` follows a **4-tier instruction scoping model** so global rules stay lean while project- and directory-specific constraints remain explicit without duplicating the entire catalog.

## Precedence Order (lowest → highest)

| Tier | Scope | Location Example | Purpose |
| :---: | :--- | :--- | :--- |
| 1 | **Organization / Core** | `federated-ai-skills` catalog (`~/.agents/`) | Cross-project quality gates, security invariants, zero-dep script standards. |
| 2 | **User** | `~/.copilot/`, `~/.cursor/`, `~/.claude/` | Personal IDE preferences, active MCP profile (`--profile core`). |
| 3 | **Project** | `<repo>/AGENTS.md` or `<repo>/CLAUDE.md` | Stack conventions, build/test commands, domain terminology. |
| 4 | **Directory Override** | `<repo>/<subdir>/AGENTS.md` | Narrow constraints for a specific package (e.g. `mcps/` TypeScript rules vs root zero-dep `.mjs`). |

## Conflict Resolution Rules

1. **Deny always wins** — a lower-level override may *tighten* rules, never disable `SECURITY.md` or `schemas/hook-permissions.json` `deny` invariants.
2. **More specific scope wins on style/workflow** — directory `AGENTS.md` overrides project `AGENTS.md` on coding conventions and test commands.
3. **Keep each tier compact** — target `<= 200` lines per always-loaded index file; move deep reference tables into `docs/` or `skills/` loaded on demand.
4. **No secret values** — instruction files may name required environment variables (e.g. `JIRA_BASE_URL`), never their values.

## Retry Safety Policy

See [`schemas/hook-permissions.json`](../schemas/hook-permissions.json):
- **Safe to auto-retry:** read-only timeouts, idempotent metadata fetches, validation after argument fixes.
- **Never auto-retry:** Jira writes, DB mutations/migrations, file deletes/overwrites, external notifications/webhooks, deploys, permission changes.
