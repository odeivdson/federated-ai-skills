import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPTS_DIR = dirname(fileURLToPath(import.meta.url));

const CLI_SCRIPTS = [
  "analyze-sql-proc.mjs",
  "artifact-path.mjs",
  "check-bpmn.mjs",
  "check-context.mjs",
  "check-db-migration.mjs",
  "check-deps.mjs",
  "check-drift.mjs",
  "check-iac.mjs",
  "check-links.mjs",
  "diff-bpmn-summary.mjs",
  "extract-versions.mjs",
  "feedback-reporter.mjs",
  "lint-repo.mjs",
  "log-digest.mjs",
  "parse-test-results-xray.mjs",
  "pr-triage.mjs",
  "prove-change.mjs",
  "run-evals.mjs",
  "scan-god-classes.mjs",
  "spec-context.mjs",
  "spec-drift.mjs",
  "spec-followup.mjs",
  "sync-catalog.mjs",
  "trace-service-flow.mjs",
  "validate-repo.mjs",
  "verify-evidence.mjs",
];

describe("CLI --help / -h contract (#57)", () => {
  it("exits 0 and prints Usage: for all 26 CLI scripts on --help", () => {
    for (const file of CLI_SCRIPTS) {
      const res = spawnSync(process.execPath, [join(SCRIPTS_DIR, file), "--help"], {
        encoding: "utf8",
      });
      assert.equal(res.status, 0, `${file} --help exited ${res.status}: ${res.stderr}`);
      assert.match(res.stdout, /^Usage:/m, `${file} --help missing Usage: line (got: ${res.stdout})`);
    }
  });
});
