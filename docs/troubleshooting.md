# Troubleshooting & FAQ

## 1. Hooks feel slow or time out on Windows
- **Cause:** PowerShell (`pwsh` / `powershell.exe`) startup combined with real-time antivirus/EDR scanning adds `2–3 s` per invocation.
- **Fix:**
  1. Run `node scripts/doctor.mjs --diagnose-hooks` to measure `pwsh` vs direct `node`.
  2. Latency auto-tuning automatically writes `~/.federated-runtime.json` (editable; malformed JSON falls back safely to defaults). Delete it to reset, or override explicitly with `FEDERATED_HOOK_MODE=fast` / `full`.

## 2. `large-read-guard` blocked a file read
- **Cause:** Unranged reads above `FEDERATED_READ_MAX_LINES` (default `500` lines) waste context tokens.
- **Fix:** Read with explicit `StartLine`/`EndLine` (or `offset`/`limit`), use `node scripts/log-digest.mjs` for logs, or set `FEDERATED_READ_MAX_LINES=0` to disable only this guard.

## 3. PowerShell `Env:` listing blocked by secret guard
- **Fix:** Query **variable names only** (`Get-ChildItem Env: | Where-Object { $_.Name -match 'JIRA' } | Select-Object -ExpandProperty Name`). Value dumps and chained commands remain blocked by design (`SECURITY.md`).

## 4. Cannot run the Jira MCP server in a restricted environment
- **Fix:** Use the zero-dependency REST CLI fallback:
  ```bash
  node scripts/jira-sync.mjs get --issue PROJ-123 --json
  node scripts/jira-sync.mjs meta --project PROJ
  node scripts/jira-sync.mjs validate --file plan.json
  node scripts/jira-sync.mjs sync --file plan.json        # dry-run by default
  ```

## 5. Too many MCP tools cluttering agent context
- **Fix:** Sync a lean profile instead of all 8 servers:
  ```bash
  node scripts/install-global.mjs --sync-mcp --profile core
  ```
  Available profiles live in [`schemas/mcp-profiles.json`](../schemas/mcp-profiles.json) (`core`, `jira`, `backend`, `data`, `ops`, `full`).

## 6. Clean uninstall or reset
```bash
node scripts/cli.mjs uninstall --dir <target-dir> --dry-run
node scripts/cli.mjs uninstall --dir <target-dir>
```
Only files recorded in `.federated-ai-skills-manifest.json` are removed; user configs are untouched.

## 7. Debugging silent fail-open errors (`FEDERATED_DEBUG=1`)
Several scripts catch non-fatal I/O or JSON parse errors silently to stay fail-open (keeping `--json` `stdout` clean). Set `FEDERATED_DEBUG=1` to emit `[federated:debug] <script>:<line>: <message>` diagnostics strictly on `stderr`:
```bash
FEDERATED_DEBUG=1 node scripts/doctor.mjs --json
```
*(PowerShell: `$env:FEDERATED_DEBUG = "1"; node scripts\doctor.mjs --json`)*

## 8. Node.js version requirements (`>=20` core vs. `>=22` MCPs)
- Core zero-dependency scripts and CLI (`scripts/*.mjs`) support **Node.js `>=20`**.
- Optional bundled MCP servers (`mcps/`) require **Node.js `>=22`**. On Node 20, run `node scripts/install-global.mjs --all --no-mcps` or upgrade to Node 22 before building MCPs.

## 9. Report a hook false positive
1. Collect sanitized diagnostics locally (no secrets, paths, or source code):
   ```bash
   node scripts/doctor.mjs --diagnose-hooks
   FEDERATED_DEBUG=1 node scripts/doctor.mjs --json
   ```
2. Strip any repo names or absolute paths from the output.
3. Open a GitHub issue with the guard name, IDE dialect, OS, Node version, and sanitized snippet.

