import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  appendRunEntry,
  formatSanitizedMetrics,
  getDefaultGlobalRunsPath,
  resolveDefaultRunLogPath,
  summarizeRunLog,
} from "./run-log.mjs";

const RUN_LOG_SCRIPT = fileURLToPath(new URL("./run-log.mjs", import.meta.url));

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "run-log-test-"));
}

describe("run-log", () => {
  it("records JSONL entries and computes per-pipeline and per-repo summaries accurately", () => {
    const tmp = makeTempDir();
    try {
      const logPath = path.join(tmp, ".ai", "runs.jsonl");
      appendRunEntry(
        { pipeline: "pr-reviewer", risk: "HIGH", verdict: "REQUEST_CHANGES", rounds: 2, humanCatch: true, repo: "svc-a" },
        logPath,
      );
      appendRunEntry(
        { pipeline: "pr-reviewer", risk: "LOW", verdict: "APPROVE", rounds: 1, humanCatch: false, repo: "svc-a" },
        logPath,
      );
      appendRunEntry(
        { pipeline: "design-pattern-guide", risk: "MEDIUM", verdict: "ABORTED", rounds: 3, humanCatch: false, repo: "svc-b" },
        logPath,
      );

      const summary = summarizeRunLog(logPath);
      assert.equal(summary.totalRuns, 3);
      assert.deepEqual(summary.byRepo, { "svc-a": 2, "svc-b": 1 });
      assert.deepEqual(summary.byPipeline["pr-reviewer"], {
        runs: 2,
        requestChanges: 1,
        aborted: 0,
        humanCatches: 1,
        avgRounds: 1.5,
      });
      assert.deepEqual(summary.byPipeline["design-pattern-guide"], {
        runs: 1,
        requestChanges: 0,
        aborted: 1,
        humanCatches: 0,
        avgRounds: 3,
      });

      const filtered = summarizeRunLog(logPath, { repo: "SVC-B" });
      assert.equal(filtered.totalRuns, 1);
      assert.deepEqual(filtered.byRepo, { "svc-b": 1 });
      assert.equal(filtered.byPipeline["pr-reviewer"], undefined);
      assert.equal(filtered.byPipeline["design-pattern-guide"].aborted, 1);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("rejects missing pipeline, invalid risk/verdict, and handles missing file", () => {
    const tmp = makeTempDir();
    try {
      const logPath = path.join(tmp, "runs.jsonl");
      assert.deepEqual(summarizeRunLog(logPath), { totalRuns: 0, byPipeline: {}, byRepo: {} });
      assert.throws(() => appendRunEntry({ pipeline: "" }, logPath), /pipeline/i);
      assert.throws(() => appendRunEntry({ pipeline: "pr-reviewer", risk: "EXTREME" }, logPath), /risk/i);
      assert.throws(() => appendRunEntry({ pipeline: "pr-reviewer", verdict: "MAYBE" }, logPath), /verdict/i);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("defaults to out-of-repo _runs.jsonl when .ai/runs.jsonl is absent and prefers .ai/runs.jsonl when present", () => {
    const tmp = makeTempDir();
    const repoDir = path.join(tmp, "sample-repo");
    const artifactsDir = path.join(tmp, "artifacts");
    fs.mkdirSync(repoDir, { recursive: true });
    try {
      const globalPath = resolveDefaultRunLogPath({ cwd: repoDir, baseDir: artifactsDir });
      assert.equal(globalPath, getDefaultGlobalRunsPath(artifactsDir));

      const rec = spawnSync(
        process.execPath,
        [RUN_LOG_SCRIPT, "record", "--pipeline", "legacy-impact-map", "--risk", "HIGH", "--verdict", "PASS", "--rounds", "1"],
        { cwd: repoDir, env: { ...process.env, FEDERATED_ARTIFACTS_DIR: artifactsDir }, encoding: "utf8" },
      );
      assert.equal(rec.status, 0, rec.stderr);
      assert.equal(fs.existsSync(path.join(repoDir, ".ai")), false);
      assert.equal(fs.existsSync(globalPath), true);

      const sum = spawnSync(
        process.execPath,
        [RUN_LOG_SCRIPT, "summary", "--json", "--repo", "sample-repo"],
        { cwd: repoDir, env: { ...process.env, FEDERATED_ARTIFACTS_DIR: artifactsDir }, encoding: "utf8" },
      );
      assert.equal(sum.status, 0, sum.stderr);
      const parsed = JSON.parse(sum.stdout);
      assert.equal(parsed.logPath, globalPath);
      assert.equal(parsed.totalRuns, 1);
      assert.equal(parsed.byRepo["sample-repo"], 1);

      const localPath = path.join(repoDir, ".ai", "runs.jsonl");
      appendRunEntry({ pipeline: "pr-reviewer", risk: "LOW", verdict: "APPROVE", rounds: 1 }, localPath);
      assert.equal(resolveDefaultRunLogPath({ cwd: repoDir, baseDir: artifactsDir }), localPath);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("records, validates, and summarizes optional specOutcome values", () => {
    const tmp = makeTempDir();
    const logPath = path.join(tmp, "_runs.jsonl");
    try {
      appendRunEntry({ pipeline: "spec-to-plan", risk: "MEDIUM", verdict: "APPROVE", specOutcome: "approved_first_try" }, logPath);
      appendRunEntry({ pipeline: "spec-to-plan", risk: "HIGH", verdict: "PASS", specOutcome: "adjusted" }, logPath);
      appendRunEntry({ pipeline: "spec-to-plan", risk: "HIGH", verdict: "PASS", specOutcome: "expanded" }, logPath);
      assert.throws(
        () => appendRunEntry({ pipeline: "spec-to-plan", specOutcome: "invalid_value" }, logPath),
        /specOutcome/i,
      );

      const summary = summarizeRunLog(logPath);
      assert.deepEqual(summary.byPipeline["spec-to-plan"].specOutcomes, {
        approved_first_try: 1,
        adjusted: 1,
        expanded: 1,
      });
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("exports strictly sanitized aggregate metrics in JSONL and CSV without notes or repo paths", () => {
    const tmp = makeTempDir();
    const logPath = path.join(tmp, "_runs.jsonl");
    const outCsv = path.join(tmp, "metrics.csv");
    try {
      appendRunEntry(
        {
          pipeline: "pr-reviewer",
          risk: "HIGH",
          verdict: "REQUEST_CHANGES",
          rounds: 2,
          humanCatch: true,
          repo: "private-repo-name",
          note: "sensitive internal note",
        },
        logPath,
      );
      const summary = summarizeRunLog(logPath);
      const jsonl = formatSanitizedMetrics(summary, "jsonl");
      assert.ok(!jsonl.includes("sensitive internal note"));
      assert.ok(!jsonl.includes("private-repo-name"));
      const row = JSON.parse(jsonl.trim());
      assert.deepEqual(row, {
        pipeline: "pr-reviewer",
        runs: 1,
        avgRounds: 2,
        requestChanges: 1,
        aborted: 0,
        humanCatches: 1,
      });

      const cli = spawnSync(
        process.execPath,
        [RUN_LOG_SCRIPT, "export", "--format", "csv", "--file", logPath, "--out", outCsv],
        { encoding: "utf8" },
      );
      assert.equal(cli.status, 0, cli.stderr);
      const csv = fs.readFileSync(outCsv, "utf8");
      assert.match(csv, /^pipeline,runs,avgRounds,requestChanges,aborted,humanCatches\npr-reviewer,1,2,1,0,1\n$/);
      assert.ok(!csv.includes("sensitive internal note"));
      assert.throws(() => formatSanitizedMetrics(summary, "xml"), /Unsupported export format/i);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

