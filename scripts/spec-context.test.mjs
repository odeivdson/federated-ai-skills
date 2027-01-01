import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildSpecContext, classifySpecTier } from "./spec-context.mjs";

describe("spec-context.mjs", () => {
  it("classifies P, M, and G tiers deterministically", () => {
    assert.equal(classifySpecTier({ targetFiles: ["README.md"] }).tier, "P");
    assert.equal(classifySpecTier({ targetFiles: ["src/a.ts", "src/b.ts"] }).tier, "M");
    assert.equal(classifySpecTier({ targetFiles: ["src/a.ts"], hotspots: [{ file: "src/a.ts", lines: 500 }] }).tier, "M");
    assert.equal(classifySpecTier({ targetFiles: ["a.ts", "b.ts", "c.ts", "d.ts"] }).tier, "G");
    assert.equal(classifySpecTier({ targetFiles: ["src/a.ts"], businessRule: true }).tier, "G");
    assert.equal(classifySpecTier({ targetFiles: ["migrations/001.sql"] }).tier, "G");
  });

  it("reuses existing scanners to detect hotspot debt, migration risks, and ignore path traversal", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fed-spec-ctx-"));
    try {
      fs.mkdirSync(path.join(tmp, "src"), { recursive: true });
      fs.mkdirSync(path.join(tmp, "migrations"), { recursive: true });
      fs.writeFileSync(path.join(tmp, "package.json"), JSON.stringify({ name: "demo", scripts: { test: "node --test" } }));
      fs.writeFileSync(path.join(tmp, "src", "big.js"), `${"const x = 1;\n".repeat(450)}`);
      fs.writeFileSync(path.join(tmp, "migrations", "001.sql"), "DROP TABLE legacy_users;\n");

      const res = buildSpecContext({
        repo: tmp,
        files: ["src/big.js", "migrations/001.sql", "../../etc/passwd"],
        timeoutMs: 2000,
      });

      assert.equal(res.ok, true);
      assert.equal(res.exitCode, 0);
      assert.equal(res.tier, "G");
      assert.equal(typeof res.durationMs, "number");
      assert.ok(res.warnings.some((w) => /out-of-repo/i.test(w)));
      assert.ok(!res.targetFiles.some((f) => f.includes("passwd")));
      assert.ok(res.techDebt.some((d) => d.kind === "hotspot" && d.disposition === "follow-up"));
      assert.ok(res.gaps.some((g) => g.kind === "migration-risk" && g.disposition === "fix-now"));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("fails open with timedOut=true when timeout budget is exhausted", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fed-spec-timeout-"));
    try {
      const res = buildSpecContext({ repo: tmp, files: [], timeoutMs: 0 });
      assert.equal(res.ok, true);
      assert.equal(res.timedOut, true);
      assert.ok(res.warnings.length > 0);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
