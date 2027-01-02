#!/usr/bin/env node
/**
 * Zero-dependency JSON output contract checker aligned with docs/script-output-contract.md.
 * Executes contract-enforcing scripts in read-only mode against a temporary fixture
 * and verifies required envelope fields: { ok, warnings, errors, durationMs, exitCode }.
 *
 * Usage:
 *   node scripts/check-json-contract.mjs [--strict-json] [--json]
 */
import { spawn } from "node:child_process";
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

function runProbeAsync(probe) {
  return new Promise((res) => {
    const child = spawn(process.execPath, probe.args, {
      stdio: ["ignore", "pipe", "pipe"],
      ...(probe.env ? { env: probe.env } : {}),
    });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill();
        res({ status: 124, stdout, stderr: `${stderr}\n[timed out after 10000ms]` });
      }
    }, 10000);
    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("error", (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        res({ status: 1, stdout, stderr: err.message });
      }
    });
    child.on("close", (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        res({ status: code ?? 1, stdout, stderr });
      }
    });
  });
}

export async function runJsonContractChecks({ scriptsDir = SCRIPTS_DIR, concurrency = 6 } = {}) {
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
    const sqlPath = join(tmp, "sp_demo.sql");
    writeFileSync(sqlPath, "CREATE PROCEDURE dbo.sp_demo AS SELECT 1 FROM dbo.orders;\n", "utf8");
    const jiraPlanPath = join(tmp, "plan.json");
    writeFileSync(jiraPlanPath, JSON.stringify({ parentKey: "PROJ-1", subtasks: [{ summary: "Task 1", storyPoints: 1 }] }), "utf8");
    const bpmnPath = join(tmp, "demo.bpmn");
    writeFileSync(
      bpmnPath,
      '<?xml version="1.0"?><bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"><bpmn:process id="p1"><bpmn:startEvent id="s1"/><bpmn:endEvent id="e1"/></bpmn:process></bpmn:definitions>',
      "utf8",
    );
    const migPath = join(tmp, "001.sql");
    writeFileSync(migPath, "CREATE TABLE t (id INT PRIMARY KEY);\n", "utf8");
    const c1Path = join(tmp, "c1.json");
    const c2Path = join(tmp, "c2.json");
    writeFileSync(c1Path, JSON.stringify({ openapi: "3.0.0", paths: { "/a": { get: {} } } }), "utf8");
    writeFileSync(c2Path, JSON.stringify({ openapi: "3.0.0", paths: { "/a": { get: {} }, "/b": { get: {} } } }), "utf8");
    const runLogPath = join(tmp, "runs.jsonl");
    writeFileSync(runLogPath, "", "utf8");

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
      {
        name: "check-drift.mjs",
        args: [join(scriptsDir, "check-drift.mjs"), "--json"],
      },
      {
        name: "check-links.mjs",
        args: [join(scriptsDir, "check-links.mjs"), "--json"],
      },
      {
        name: "pr-triage.mjs (domain JSON)",
        args: [join(scriptsDir, "pr-triage.mjs"), "--base", "HEAD", "--json"],
        requiredKeys: ["riskTier", "reviewStrategy", "fileCount", "changedLines"],
        skipEnvelope: true,
      },
      {
        name: "repo-snapshot.mjs (domain JSON)",
        args: [join(scriptsDir, "repo-snapshot.mjs"), "--repo", tmp, "--json"],
        requiredKeys: ["root", "totalFiles", "manifests", "conventions"],
        skipEnvelope: true,
      },
      {
        name: "doctor.mjs (domain JSON)",
        args: [join(scriptsDir, "doctor.mjs"), "--json"],
        requiredKeys: ["ok", "checks"],
        skipEnvelope: true,
        allowNonZeroExit: true,
      },
      {
        name: "analyze-sql-proc.mjs (domain JSON)",
        args: [join(scriptsDir, "analyze-sql-proc.mjs"), sqlPath, "--json"],
        requiredKeys: ["dialect", "declaredProcs", "tablesRead", "tablesWritten", "warnings"],
        skipEnvelope: true,
      },
      {
        name: "trace-service-flow.mjs (domain JSON)",
        args: [join(scriptsDir, "trace-service-flow.mjs"), "--repo", tmp, "--json"],
        requiredKeys: ["services", "edges", "cycles", "orphanChannels"],
        skipEnvelope: true,
      },
      {
        name: "jira-sync.mjs validate (domain JSON)",
        args: [join(scriptsDir, "jira-sync.mjs"), "validate", "--file", jiraPlanPath, "--json"],
        requiredKeys: ["ok", "errors", "warnings", "stats"],
        skipEnvelope: true,
      },
      {
        name: "check-bpmn.mjs (domain JSON)",
        args: [join(scriptsDir, "check-bpmn.mjs"), bpmnPath, "--json"],
        requiredKeys: ["file", "platform", "errors", "warnings", "stats"],
        skipEnvelope: true,
      },
      {
        name: "check-db-migration.mjs (domain JSON)",
        args: [join(scriptsDir, "check-db-migration.mjs"), migPath, "--json"],
        requiredKeys: ["ok", "filesScanned", "highCount", "mediumCount", "findings"],
        skipEnvelope: true,
      },
      {
        name: "check-deps.mjs (domain JSON)",
        args: [join(scriptsDir, "check-deps.mjs"), "--repo", tmp, "--json"],
        requiredKeys: ["totalDeps", "floatingCount", "driftCount", "floating", "drifts"],
        skipEnvelope: true,
      },
      {
        name: "check-iac.mjs (domain JSON)",
        args: [join(scriptsDir, "check-iac.mjs"), "--repo", tmp, "--json"],
        requiredKeys: ["ok", "filesScanned", "highCount", "mediumCount", "findings"],
        skipEnvelope: true,
      },
      {
        name: "check-repo-hygiene.mjs (domain JSON)",
        args: [join(scriptsDir, "check-repo-hygiene.mjs"), "--repo", tmp, "--json"],
        requiredKeys: ["root", "mode", "filesScanned", "errors", "warnings", "findings"],
        skipEnvelope: true,
      },
      {
        name: "diff-contracts.mjs (domain JSON)",
        args: [join(scriptsDir, "diff-contracts.mjs"), "--before", c1Path, "--after", c2Path, "--json"],
        requiredKeys: ["ok", "compatibility", "breakingCount", "additiveCount", "changes"],
        skipEnvelope: true,
      },
      {
        name: "run-evals.mjs (domain JSON)",
        args: [join(scriptsDir, "run-evals.mjs"), "--fixtures", join(scriptsDir, "..", "examples", "evals", "fixtures"), "--json"],
        requiredKeys: ["ok", "total", "passed", "failed", "totalCriteria", "results", "fixturesChecked"],
        skipEnvelope: true,
      },
      {
        name: "run-log.mjs summary (domain JSON)",
        args: [join(scriptsDir, "run-log.mjs"), "summary", "--file", runLogPath, "--json"],
        requiredKeys: ["logPath", "totalRuns", "byPipeline", "byRepo"],
        skipEnvelope: true,
      },
      {
        name: "scan-god-classes.mjs (domain JSON)",
        args: [join(scriptsDir, "scan-god-classes.mjs"), "--repo", tmp, "--json"],
        requiredKeys: ["filesScanned", "minLines", "hotspotCount", "hotspots"],
        skipEnvelope: true,
      },
      {
        name: "check-updates.mjs (offline domain JSON)",
        args: [join(scriptsDir, "check-updates.mjs"), "--check-only", "--json"],
        env: { ...process.env, FEDERATED_SKILLS_REMOTE: "https://127.0.0.1:1/repo.git" },
        requiredKeys: ["status"],
        skipEnvelope: true,
      },
      {
        name: "diff-bpmn-summary.mjs (domain JSON)",
        args: [join(scriptsDir, "diff-bpmn-summary.mjs"), bpmnPath, bpmnPath, "--json"],
        requiredKeys: ["visualOnly", "executionChanges", "visualChangeCount"],
        skipEnvelope: true,
      },
      {
        name: "feedback-reporter.mjs preview (domain JSON)",
        args: [join(scriptsDir, "feedback-reporter.mjs"), "preview", "--json"],
        requiredKeys: ["catalogVersion", "candidates"],
        skipEnvelope: true,
      },
      {
        name: "prove-change.mjs (error domain JSON)",
        args: [join(scriptsDir, "prove-change.mjs"), "--test", "nonexistent.test.mjs", "--cmd", "node -e 0", "--json"],
        expectExitCode: 1,
        requiredKeys: ["ok", "status", "message"],
        skipEnvelope: true,
      },
      {
        name: "validate-repo.mjs",
        args: [join(scriptsDir, "validate-repo.mjs"), "--json"],
      },
      {
        name: "lint-repo.mjs",
        args: [join(scriptsDir, "lint-repo.mjs"), "--json"],
      },
      {
        name: "sync-catalog.mjs",
        args: [join(scriptsDir, "sync-catalog.mjs"), "--check", "--json"],
      },
      {
        name: "verify-evidence.mjs (missing file envelope)",
        args: [join(scriptsDir, "verify-evidence.mjs"), join(tmp, "missing-report.md"), "--json"],
        expectExitCode: 2,
        allowNonZeroExit: true,
      },
      {
        name: "check-context.mjs",
        args: [join(scriptsDir, "check-context.mjs"), "--json"],
        allowNonZeroExit: true,
      },
    ];

    const probeResults = new Array(probes.length);
    let nextIdx = 0;

    async function worker() {
      while (nextIdx < probes.length) {
        const idx = nextIdx++;
        const probe = probes[idx];
        const proc = await runProbeAsync(probe);
        const rawOut = probe.expectExitCode === 1 ? proc.stderr || proc.stdout : proc.stdout;
        let parsed = null;
        let probeErrors = [];
        try {
          parsed = JSON.parse(String(rawOut || "").trim());
          if (probe.skipEnvelope) {
            if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
              probeErrors.push("Output must be a JSON object.");
            } else {
              for (const key of probe.requiredKeys || []) {
                if (!(key in parsed)) {
                  probeErrors.push(`Missing required domain key: ${key}`);
                }
              }
            }
          } else {
            probeErrors = validateJsonContractEnvelope(parsed);
          }
        } catch (err) {
          probeErrors = [`Invalid JSON output: ${err instanceof Error ? err.message : String(err)}`];
        }
        if (!probe.allowNonZeroExit) {
          if (probe.expectExitCode !== undefined && proc.status !== probe.expectExitCode) {
            probeErrors.push(`Expected exit code ${probe.expectExitCode}, got ${proc.status}`);
          } else if (probe.expectExitCode === undefined && proc.status !== 0) {
            probeErrors.push(`Expected exit code 0, got ${proc.status}`);
          }
        }
        probeResults[idx] = { name: probe.name, ok: probeErrors.length === 0, errors: probeErrors };
      }
    }

    const workers = Array.from({ length: Math.min(concurrency, probes.length) }, () => worker());
    await Promise.all(workers);

    for (const r of probeResults) {
      results.push(r);
      for (const e of r.errors) allErrors.push(`${r.name}: ${e}`);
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

async function main(argv = process.argv.slice(2)) {
  const res = await runJsonContractChecks();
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
  process.exit(await main());
}
