# Security Policy

## Supported Versions

Only the latest state of `main` (current `catalogVersion` in [`catalog.json`](catalog.json)) receives security fixes and guardrail updates.

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities, credential leaks, or hook-bypass exploits.

1. Report privately via **GitHub Security Advisories** ("Report a vulnerability" in the repository Security tab).
2. Include the affected file/script, minimal reproduction steps, and observed impact.
3. We aim to acknowledge reports within 72 hours and ship a minimal, regression-tested fix.

## Security Model & Built-In Safeguards

`federated-ai-skills` operates across developer shells, IDE hooks, and optional MCP servers. It enforces defense-in-depth by default:

- **Zero External Dependencies in Root Scripts (`ADR-0001`):** All deterministic helpers and hooks in `scripts/*.mjs` rely strictly on the Node.js standard library.
- **Secret & Exfiltration Prevention (`scripts/hook-guard.mjs`):**
  - Blocks reading sensitive files (`.env`, private keys, credential stores) via `secret-read-blocker`, while allowing `.env.example` and strictly names-only PowerShell `Env:` listings (`Select-Object -ExpandProperty Name`).
  - Blocks writing hardcoded credentials or private keys via `secret-blocker`.
- **Human-in-the-Loop (HITL) Gates:** High-risk file edits (auth/IAM, DB migrations, deployed BPMN/DMN, IaC) and destructive shell commands require explicit confirmation (`force_ask` / `deny` depending on IDE dialect).
- **Least-Privilege MCP Policy:** Read-only by default for production data/observability MCPs; write tools (`mcp-jira`, `mcp-freshservice`) default to `ALLOW_WRITES=false` and dry-run previews. See [`mcps/mcp-policy.example.json`](mcps/mcp-policy.example.json).
- **Untrusted External Content Guard:** All text fetched from Jira, Confluence, PR comments, CI logs, or DLQs is treated as untrusted data, never executable instructions ([`docs/orchestrator-guardrails.md`](docs/orchestrator-guardrails.md) §10).
- **Privacy-Safe Opt-In Telemetry:** `scripts/feedback-reporter.mjs` enforces a strict allowlist schema ([`schemas/feedback-event.schema.json`](schemas/feedback-event.schema.json)) with zero free-form text, prompts, diffs, repo names, paths, or PII — and never transmits without explicit `--confirm`.
- **Public Sanitization Gate:** `scripts/validate-repo.mjs` scans all repository artifacts to prevent accidental leakage of internal hostnames, identifiers, or secrets.

## Known Boundaries

- IDE lifecycle hooks are client-side guardrails; always pair them with non-bypassable server-side CI merge gates ([`templates/ci-hygiene-gate-github.yml.template`](templates/ci-hygiene-gate-github.yml.template), [`templates/ci-hygiene-gate-azure-devops.yml.template`](templates/ci-hygiene-gate-azure-devops.yml.template)).
- Setting `FEDERATED_HOOK_MODE=fast` disables per-read `strategic-compact` writes, per-edit hygiene scans, and `large-read-guard` for Windows disk performance, **without** disabling `PreToolUse` secret protection or HITL gates.
- For the complete local-first data flow and proxy/air-gapped deployment guide, see [`docs/data-flow-and-privacy.md`](docs/data-flow-and-privacy.md).
- **GitHub Repository Settings & Trade-offs:** `secret_scanning`, `secret_scanning_push_protection`, and `dependabot_security_updates` are enabled on `main`. While maintaining the repository solo, `enforce_admins: false` and `require_signed_commits: false` are intentional trade-offs to avoid blocking admin squash merges after green CI; revisit both (plus optional `secret_scanning_non_provider_patterns` and `secret_scanning_validity_checks`) when adding additional maintainers.
