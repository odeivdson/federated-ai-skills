import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { proveChange } from "./prove-change.mjs";

function makeTempRepo() {
  const root = mkdtempSync(join(tmpdir(), "fais-prove-test-"));
  const run = (args) => execFileSync("git", args, { cwd: root, stdio: "ignore" });
  run(["init", "-b", "main"]);
  run(["config", "user.email", "test@example.com"]);
  run(["config", "user.name", "Test User"]);
  mkdirSync(join(root, "src"), { recursive: true });
  writeFileSync(join(root, "src", "calc.mjs"), "export const total = (price, _qty) => price;\n", "utf8");
  run(["add", "."]);
  run(["commit", "-m", "buggy baseline"]);
  return { root, run };
}

describe("prove-change", () => {
  it("returns PROVED when the new test fails on base and passes after fix", () => {
    const { root, run } = makeTempRepo();
    try {
      run(["checkout", "-b", "fix/qty"]);
      writeFileSync(join(root, "src", "calc.mjs"), "export const total = (price, qty) => price * qty;\n", "utf8");
      writeFileSync(
        join(root, "src", "calc.test.mjs"),
        'import assert from "node:assert/strict";\nimport { total } from "./calc.mjs";\nassert.equal(total(5, 2), 10);\n',
        "utf8",
      );

      const res = proveChange({
        cwd: root,
        testFile: "src/calc.test.mjs",
        cmd: `"${process.execPath}" src/calc.test.mjs`,
        baseRef: "main",
      });
      assert.equal(res.ok, true);
      assert.equal(res.status, "PROVED");
      assert.notEqual(res.beforeExitCode, 0);
      assert.equal(res.afterExitCode, 0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("refuses a weak test that already passes on the unfixed base commit", () => {
    const { root, run } = makeTempRepo();
    try {
      run(["checkout", "-b", "fix/weak"]);
      writeFileSync(
        join(root, "src", "calc.test.mjs"),
        'import assert from "node:assert/strict";\nassert.equal(1, 1);\n',
        "utf8",
      );

      const res = proveChange({
        cwd: root,
        testFile: "src/calc.test.mjs",
        cmd: `"${process.execPath}" src/calc.test.mjs`,
        baseRef: "main",
      });
      assert.equal(res.ok, false);
      assert.equal(res.status, "REFUSED");
      assert.match(res.message, /passes without your change/i);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("rejects path traversal in --test", () => {
    const { root } = makeTempRepo();
    try {
      assert.throws(
        () => proveChange({ cwd: root, testFile: "../outside.test.mjs", cmd: "node test.mjs" }),
        /inside the repository root/i,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("falls back to HEAD~1 when run without --base on a clean main commit", () => {
    const { root, run } = makeTempRepo();
    try {
      writeFileSync(join(root, "src", "calc.mjs"), "export const total = (price, qty) => price * qty;\n", "utf8");
      writeFileSync(
        join(root, "src", "calc.test.mjs"),
        'import assert from "node:assert/strict";\nimport { total } from "./calc.mjs";\nassert.equal(total(5, 2), 10);\n',
        "utf8",
      );
      run(["add", "."]);
      run(["commit", "-m", "fix qty"]);

      const res = proveChange({
        cwd: root,
        testFile: "src/calc.test.mjs",
        cmd: `"${process.execPath}" src/calc.test.mjs`,
      });
      assert.equal(res.ok, true);
      assert.equal(res.baseRef, "HEAD~1");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("refuses exit code 127 on clean worktree instead of treating missing command as a valid red test", () => {
    const { root, run } = makeTempRepo();
    try {
      run(["checkout", "-b", "fix/missing-cmd"]);
      writeFileSync(join(root, "src", "calc.test.mjs"), "// test\n", "utf8");

      const res = proveChange({
        cwd: root,
        testFile: "src/calc.test.mjs",
        cmd: "nonexistent_fais_test_runner_xyz",
        baseRef: "main",
      });
      assert.equal(res.ok, false);
      assert.equal(res.status, "REFUSED");
      if (process.platform === "win32") {
        assert.notEqual(res.beforeExitCode, 0);
      } else {
        assert.equal(res.beforeExitCode, 127);
      }
      assert.match(res.message, /command not found/i);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("refuses and returns exitCode 124 when a --cmd exceeds timeoutMs", () => {
    const { root, run } = makeTempRepo();
    try {
      run(["checkout", "-b", "fix/timeout"]);
      writeFileSync(join(root, "src", "calc.test.mjs"), "// slow test\n", "utf8");

      const res = proveChange({
        cwd: root,
        testFile: "src/calc.test.mjs",
        cmd: `"${process.execPath}" -e "setTimeout(() => {}, 1000)"`,
        baseRef: "main",
        timeoutMs: 250,
      });
      assert.equal(res.ok, false);
      assert.equal(res.status, "REFUSED");
      assert.equal(res.beforeExitCode, 124);
      assert.match(res.beforeTail || "", /timed out/i);
    } finally {
      try {
        rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
      } catch {
        // Best-effort cleanup on Windows when a timed-out child process still holds the dir handle.
      }
    }
  });
});
