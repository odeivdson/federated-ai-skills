import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { checkSpecDrift, diffSpecScope, parseInScopeFiles } from "./spec-drift.mjs";

const SAMPLE_SPEC = `# Implementation Plan: Example

## 2. Scope & Non-Goals

### In Scope (Target Files / Modules)

| File / Module | Action | Purpose |
| :--- | :--- | :--- |
| \`src/orders/service.ts\` | \`Update\` | Add validation |
| \`src/orders/service.test.ts\` | \`Create\` | Unit tests |
| \`<path/to/file>\` | \`Update\` | Placeholder ignored |

### Non-Goals (Explicitly Out of Scope)

- \`src/billing/invoice.ts\`
`;

describe("spec-drift.mjs", () => {
  it("parses only real file paths from the In Scope table and ignores placeholders/non-goals", () => {
    const files = parseInScopeFiles(SAMPLE_SPEC);
    assert.deepEqual(files, ["src/orders/service.ts", "src/orders/service.test.ts"]);
  });

  it("normalizes slashes and detects extra and missing files", () => {
    const diff = diffSpecScope({
      inScope: ["./src\\orders\\service.ts", "src/orders/service.test.ts"],
      changedFiles: ["src/orders/service.ts", "src/billing/invoice.ts"],
    });
    assert.equal(diff.drifted, true);
    assert.deepEqual(diff.extraFiles, ["src/billing/invoice.ts"]);
    assert.deepEqual(diff.missingFiles, ["src/orders/service.test.ts"]);
  });

  it("reports clean when all changed files are in scope", () => {
    const diff = diffSpecScope({
      inScope: ["src/a.ts", "src/b.ts"],
      changedFiles: ["src/a.ts"],
    });
    assert.equal(diff.drifted, false);
    assert.deepEqual(diff.extraFiles, []);
    assert.deepEqual(diff.missingFiles, ["src/b.ts"]);
  });

  it("checkSpecDrift returns standard contract JSON, supports --strict, and guards --base", () => {
    const missing = checkSpecDrift({ specPath: "/nonexistent/plan.md", changedFiles: [] });
    assert.equal(missing.ok, false);
    assert.equal(missing.exitCode, 1);
    assert.ok(missing.errors.length > 0);

    const tmp = mkdtempSync(join(tmpdir(), "spec-drift-test-"));
    try {
      const specFile = join(tmp, "plan.md");
      writeFileSync(specFile, SAMPLE_SPEC, "utf8");
      const res = checkSpecDrift({
        specPath: specFile,
        changedFiles: ["src/orders/service.ts", "src/extra/file.ts"],
      });
      assert.equal(res.ok, true);
      assert.equal(res.exitCode, 0);
      assert.equal(res.drifted, true);
      assert.deepEqual(res.extraFiles, ["src/extra/file.ts"]);
      assert.ok(res.warnings.length > 0);

      const strictRes = checkSpecDrift({
        specPath: specFile,
        changedFiles: ["src/orders/service.ts", "src/extra/file.ts"],
        strict: true,
      });
      assert.equal(strictRes.drifted, true);
      assert.equal(strictRes.exitCode, 1);

      const badBase = checkSpecDrift({ specPath: specFile, repo: tmp, base: "--output=/tmp/x" });
      assert.equal(badBase.ok, false);
      assert.equal(badBase.exitCode, 1);
      assert.match(badBase.errors[0], /cannot start with '-'/);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("includes untracked non-ignored files when checking a git working tree without --base", () => {
    const tmp = mkdtempSync(join(tmpdir(), "spec-drift-git-"));
    try {
      execFileSync("git", ["init"], { cwd: tmp, stdio: "ignore" });
      execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: tmp, stdio: "ignore" });
      execFileSync("git", ["config", "user.name", "Test"], { cwd: tmp, stdio: "ignore" });
      writeFileSync(join(tmp, "a.ts"), "export const a = 1;\n", "utf8");
      execFileSync("git", ["add", "a.ts"], { cwd: tmp, stdio: "ignore" });
      execFileSync("git", ["commit", "-m", "init"], { cwd: tmp, stdio: "ignore" });

      writeFileSync(join(tmp, "extra.ts"), "export const extra = true;\n", "utf8");
      const specFile = join(tmp, "plan.md");
      writeFileSync(
        specFile,
        "### In Scope\n| File | Action | Purpose |\n| :--- | :--- | :--- |\n| `a.ts` | `Update` | Core |\n",
        "utf8",
      );

      const res = checkSpecDrift({ specPath: specFile, repo: tmp });
      assert.equal(res.ok, true);
      assert.equal(res.drifted, true);
      assert.ok(res.extraFiles.includes("extra.ts"));
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
