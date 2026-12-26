import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { formatUtcTimestamp, detectRepoName, listArtifacts, resolveArtifactPath } from "./artifact-path.mjs";

const SCRIPT_PATH = resolve(fileURLToPath(new URL("./artifact-path.mjs", import.meta.url)));

describe("artifact-path", () => {
  it("formats deterministic UTC timestamp YYYYMMDD-HHMMSS", () => {
    const d = new Date("2026-12-25T18:16:12Z");
    assert.equal(formatUtcTimestamp(d), "20261225-181612");
  });

  it("builds timestamped versioned path scoped by repo outside git tree", () => {
    const d = new Date("2026-12-25T18:16:12Z");
    const out = resolveArtifactPath("Order Analysis Report.HTML", {
      repo: "My Core Service",
      baseDir: "/tmp/federated-ai-skills",
      now: d,
    });
    assert.ok(out.includes("my-core-service"));
    assert.ok(out.endsWith("20261225-181612-order-analysis-report.html"));
  });

  it("lists artifacts newest-first, ignores underscore files, and returns empty for missing repo dir", () => {
    const baseDir = mkdtempSync(join(tmpdir(), "artifact-path-test-"));
    try {
      assert.deepEqual(listArtifacts({ repo: "missing-repo", baseDir }), []);

      const repoDir = join(baseDir, "sample-repo");
      mkdirSync(repoDir, { recursive: true });
      const older = join(repoDir, "20261225-100000-audit.md");
      const newer = join(repoDir, "20261225-120000-review.md");
      const ignored = join(repoDir, "_hook-events.jsonl");

      writeFileSync(older, "old", "utf8");
      writeFileSync(newer, "new", "utf8");
      writeFileSync(ignored, "{}\n", "utf8");
      utimesSync(older, new Date("2026-12-25T10:00:00Z"), new Date("2026-12-25T10:00:00Z"));
      utimesSync(newer, new Date("2026-12-25T12:00:00Z"), new Date("2026-12-25T12:00:00Z"));

      const items = listArtifacts({ repo: "sample-repo", baseDir });
      assert.equal(items.length, 2);
      assert.equal(items[0].name, "20261225-120000-review.md");
      assert.equal(items[1].name, "20261225-100000-audit.md");

      const latestOut = execFileSync(process.execPath, [SCRIPT_PATH, "--latest", "--repo", "sample-repo", "--dir", baseDir], {
        encoding: "utf8",
      }).trim();
      assert.equal(latestOut, newer);

      const listOut = execFileSync(process.execPath, [SCRIPT_PATH, "--list", "--repo", "sample-repo", "--dir", baseDir, "--limit", "1"], {
        encoding: "utf8",
      }).trim().split(/\r?\n/);
      assert.deepEqual(listOut, [newer]);
    } finally {
      rmSync(baseDir, { recursive: true, force: true });
    }
  });

  it("resolves main repository name when called from a linked Git worktree", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "artifact-wt-test-"));
    const mainRepo = join(tempRoot, "my-main-repo");
    const linkedWt = join(tempRoot, "my-main-repo-feat-auth");
    const cleanGitEnv = Object.fromEntries(
      Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")),
    );
    try {
      mkdirSync(mainRepo, { recursive: true });
      execFileSync("git", ["init", "-b", "main"], { cwd: mainRepo, env: cleanGitEnv, stdio: "ignore" });
      execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: mainRepo, env: cleanGitEnv, stdio: "ignore" });
      execFileSync("git", ["config", "user.name", "Test User"], { cwd: mainRepo, env: cleanGitEnv, stdio: "ignore" });
      writeFileSync(join(mainRepo, "README.md"), "# test\n", "utf8");
      execFileSync("git", ["add", "README.md"], { cwd: mainRepo, env: cleanGitEnv, stdio: "ignore" });
      execFileSync("git", ["commit", "-m", "init"], { cwd: mainRepo, env: cleanGitEnv, stdio: "ignore" });
      execFileSync("git", ["worktree", "add", "-b", "feat/auth", linkedWt], { cwd: mainRepo, env: cleanGitEnv, stdio: "ignore" });

      assert.equal(detectRepoName(mainRepo), "my-main-repo");
      assert.equal(detectRepoName(linkedWt), "my-main-repo");

      const wtOut = execFileSync(process.execPath, [SCRIPT_PATH, "audit.md", "--dir", tempRoot], {
        cwd: linkedWt,
        env: cleanGitEnv,
        encoding: "utf8",
      }).trim();
      assert.ok(wtOut.includes("my-main-repo"), `expected main repo name in ${wtOut}`);
      assert.ok(!wtOut.includes("my-main-repo-feat-auth"), `did not expect worktree suffix in ${wtOut}`);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
