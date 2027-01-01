import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runDriftAudit } from "./check-drift.mjs";

describe("check-drift.mjs", () => {
  it("passes cleanly on the repository root", () => {
    const res = runDriftAudit();
    assert.equal(res.ok, true);
    assert.equal(res.exitCode, 0);
    assert.equal(typeof res.durationMs, "number");
  });

  it("flags package.json vs catalog.json version drift", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fed-drift-test-"));
    try {
      fs.writeFileSync(path.join(tmp, "catalog.json"), JSON.stringify({ catalogVersion: "1.0.0", skills: [], agents: [] }));
      fs.writeFileSync(path.join(tmp, "package.json"), JSON.stringify({ version: "2.0.0" }));
      const res = runDriftAudit(tmp);
      assert.equal(res.ok, false);
      assert.match(res.errors[0], /Version drift/);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
