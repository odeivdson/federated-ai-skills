#!/usr/bin/env node
/**
 * Zero-dependency JSON output contract checker aligned with docs/script-output-contract.md.
 * Executes contract-enforcing scripts in read-only mode against a temporary fixture
 * and verifies required envelope fields: { ok, warnings, errors, durationMs, exitCode }.
 *
 * Usage:
 *   node scripts/check-json-contract.mjs [--strict-json] [--json]
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPTS_DIR = dirname(fileURLToPath(import.meta.url));

/**
 * Validate a parsed JSON object against docs/script-output-contract.md.
 */
export function validateJsonContractEnvelope(payload) {
  const errors = [];
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return ["Output must be a JSON object."];
  }
  if (typeof payload.ok !== "boolean") errors.push("Missing or non-boolean field: ok");
  if (!Array.isArray(payload.warnings)) errors.push("Missing or non-array field: warnings");
  if (!Array.isArray(payload.errors)) errors.push("Missing or non-array field: errors");
  if (typeof payload.durationMs !== "number" || !Number.isFinite(payload.durationMs) || payload.durationMs < 0) {
    errors.push("Missing or invalid numeric field: durationMs");
  }
  if (typeof payload.exitCode !== "number" || !Number.isInteger(payload.exitCode)) {
    errors.push("Missing or invalid integer field: exitCode");
  }
  return errors;
}

export function runJsonContractChecks({ scriptsDir = SCRIPTS_DIR } = {}) {
  const start = Date.now();
  const tmp = mkdtempSync(join(tmpdir(), "fais-contract-"));
  const results = [];
  const allErrors = [];

  try {
    const specPath = join(tmp, "plan.md");
    writeFileSync(
      specPath,
      [
        "# Sample Plan",
        "### In Scope",
        "| File | Action | Purpose |",
        "| :--- | :--- | :--- |",
        "| `a.js` | `Update` | Core |",
        "### Gaps",
        "- [ ] **Follow-up (out of scope):** `src/orders/legacy.ts:10` HIGH — extract helper",
      ].join("\n"),
      "utf8",
    );
    writeFileSync(join(tmp, "a.js"), "export const a = 1;\n", "utf8");

    const probes = [
      {
        name: "spec-context.mjs",
        args: [join(scriptsDir, "spec-context.mjs"), "--repo", tmp, "--files", "a.js", "--timeout-ms", "500", "--json"],
      },
      {
        name: "spec-drift.mjs",
        args: [join(scriptsDir, "spec-drift.mjs"), "--spec", specPath, "--changed", "a.js", "--json"],
      },
      {
        name: "spec-followup.mjs (issue-preview)",
        args: [join(scriptsDir, "spec-followup.mjs"), "issue-preview", "--spec", specPath, "--provider", "github", "--json"],
      },
      {
        name: "spec-followup.mjs (jira-plan)",
        args: [join(scriptsDir, "spec-followup.mjs"), "jira-plan", "--spec", specPath, "--parent", "PROJ-1", "--json"],
      },
      {
        name: "spec-followup.mjs (error envelope)",
        args: [join(scriptsDir, "spec-followup.mjs"), "issue-preview", "--spec", join(tmp, "missing.md"), "--json"],
        expectExitCode: 1,
      },
    ];

    for (const probe of probes) {
      const proc = spawnSync(process.execPath, probe.args, {
        encoding: "utf8",
        timeout: 10000,
      });
      const rawOut = probe.expectExitCode === 1 ? proc.stderr || proc.stdout : proc.stdout;
      let parsed = null;
      let probeErrors = [];
      try {
        parsed = JSON.parse(String(rawOut || "").trim());
        probeErrors = validateJsonContractEnvelope(parsed);
      } catch (err) {
        probeErrors = [`Invalid JSON output: ${err instanceof Error ? err.message : String(err)}`];
      }
      if (probe.expectExitCode !== undefined && proc.status !== probe.expectExitCode) {
        probeErrors.push(`Expected exit code ${probe.expectExitCode}, got ${proc.status}`);
      } else if (probe.expectExitCode === undefined && proc.status !== 0) {
        probeErrors.push(`Expected exit code 0, got ${proc.status}`);
      }
      results.push({ name: probe.name, ok: probeErrors.length === 0, errors: probeErrors });
      for (const e of probeErrors) allErrors.push(`${probe.name}: ${e}`);
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }

  return {
    ok: allErrors.length === 0,
    warnings: [],
    errors: allErrors,
    durationMs: Date.now() - start,
    exitCode: allErrors.length === 0 ? 0 : 1,
    checkedCount: results.length,
    results,
  };
}

function main(argv = process.argv.slice(2)) {
  const res = runJsonContractChecks();
  if (argv.includes("--json")) {
    console.log(JSON.stringify(res, null, 2));
  } else if (res.ok) {
    console.log(`JSON CONTRACT PASSED: ${res.checkedCount}/${res.checkedCount} probe(s) verified (${res.durationMs}ms).`);
  } else {
    console.error(`JSON CONTRACT FAILED (${res.errors.length} error(s)):`);
    for (const e of res.errors) console.error(`- ${e}`);
  }
  return res.exitCode;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main());
}
