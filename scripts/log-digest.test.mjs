import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { digestLog } from "./log-digest.mjs";

describe("log-digest", () => {
  it("deduplicates repeated errors and keeps summary lines", () => {
    const raw = [
      "noise line 1",
      "ERROR: connection timeout at 12:00:01",
      "ERROR: connection timeout at 12:00:02",
      "info ok",
      "Tests 12, Passed 10, Failed 2",
    ].join("\n");
    const d = digestLog(raw, { maxErrors: 10, tailLines: 5 });
    assert.equal(d.totalLines, 5);
    assert.equal(d.uniqueErrors, 1);
    assert.equal(d.errorLines.length, 1);
    assert.ok(d.summaryLines.some((s) => s.includes("Tests 12")));
  });
});
