import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { appendRunEntry, summarizeRunLog } from "./run-log.mjs";

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "run-log-test-"));
}

describe("run-log", () => {
  it("records JSONL entries and computes per-pipeline summary accurately", () => {
    const tmp = makeTempDir();
    try {
      const logPath = path.join(tmp, ".ai", "runs.jsonl");
      appendRunEntry(
        { pipeline: "pr-reviewer", risk: "HIGH", verdict: "REQUEST_CHANGES", rounds: 2, humanCatch: true },
        logPath,
      );
      appendRunEntry(
        { pipeline: "pr-reviewer", risk: "LOW", verdict: "APPROVE", rounds: 1, humanCatch: false },
        logPath,
      );
      appendRunEntry(
        { pipeline: "design-pattern-guide", risk: "MEDIUM", verdict: "ABORTED", rounds: 3, humanCatch: false },
        logPath,
      );

      const summary = summarizeRunLog(logPath);
      assert.equal(summary.totalRuns, 3);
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
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("rejects missing pipeline, invalid risk/verdict, and handles missing file", () => {
    const tmp = makeTempDir();
    try {
      const logPath = path.join(tmp, "runs.jsonl");
      assert.deepEqual(summarizeRunLog(logPath), { totalRuns: 0, byPipeline: {} });
      assert.throws(() => appendRunEntry({ pipeline: "" }, logPath), /pipeline/i);
      assert.throws(() => appendRunEntry({ pipeline: "pr-reviewer", risk: "EXTREME" }, logPath), /risk/i);
      assert.throws(() => appendRunEntry({ pipeline: "pr-reviewer", verdict: "MAYBE" }, logPath), /verdict/i);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
