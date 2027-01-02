# Data Flow & Privacy (Local-First Architecture)

`federated-ai-skills` is released under the **MIT License** and designed to operate **local-first** with zero required SaaS backend or vendor telemetry.

## 1. What Runs Strictly Locally

| Component | Location / Runtime | Network Access |
| :--- | :--- | :---: |
| Core helper & gate scripts (`scripts/*.mjs`) | Developer machine / CI (`Node >=20`, zero external deps) | **None** |
| IDE lifecycle hooks (`hook-guard.mjs`) | Developer machine (reads tool inputs from IDE stdin) | **None** |
| Evals, drift, link & contract checks | Developer machine / CI | **None** |
| Runtime auto-tuning (`~/.federated-runtime.json`) | User home directory | **None** |
| Local run telemetry (`_runs.jsonl`) & reports | Out-of-repo temp dir (`artifact-path.mjs`) | **None** |

## 2. What Never Leaves the Developer's Machine

- Source code, git diffs, prompts, or conversation histories.
- Local absolute paths, usernames, hostnames, or environment variable values.
- Credentials, API tokens, private keys, or customer PII (`hook-guard.mjs` blocks secret reads/writes).

## 3. Optional Network Surfaces (Explicit Opt-In Only)

| Surface | Trigger | Notes |
| :--- | :--- | :--- |
| Bundled MCP servers (`mcps/packages/*`) | Configured explicitly by user | Read-only by default; writes require `ALLOW_WRITES=true` + dry-run (`Node >=22`). |
| `scripts/jira-sync.mjs` | Manual invocation | Connects only to the user-configured Jira URL; dry-run default. |
| `scripts/check-updates.mjs` / `federated-update.mjs` | Manual invocation | Pulls updates from Git remote. |
| `scripts/feedback-reporter.mjs` | Explicit `--confirm` flag | Strict allowlist schema (`schemas/feedback-event.schema.json`); zero free-form text or PII. |

## 4. Corporate Proxy & Air-Gapped Environments

- **Offline core install:** Clone or extract the verified release tarball (`SHA256SUMS.txt` + `sbom-mcps.cdx.json`) and run `node scripts/install-global.mjs --all --no-mcps` — zero internet access required.
- **Behind an HTTP/HTTPS proxy:** Configure standard `HTTPS_PROXY` / `HTTP_PROXY` / `NO_PROXY` environment variables only if building `mcps/` (`npm ci`) or calling external MCPs.
- **Restricted Windows disks (EDR/AV):** Latency auto-tuning writes `~/.federated-runtime.json` automatically; override anytime with `FEDERATED_HOOK_MODE=fast` or `full`.
- **Server-side enforcement:** Client-side IDE hooks are defense-in-depth; pair them with CI merge gates (`templates/ci-hygiene-gate-*.yml.template`).

See also: [`SECURITY.md`](../SECURITY.md) · [`docs/troubleshooting.md`](troubleshooting.md) · [`mcps/mcp-policy.example.json`](../mcps/mcp-policy.example.json).
