import assert from "node:assert/strict";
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

  it("checkSpecDrift returns standard contract JSON and handles missing spec file", () => {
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
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
