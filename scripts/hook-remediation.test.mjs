import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  detectPurposeBuiltToolHint,
  formatRemediation,
  isSafeToRetry,
  loadHookPermissions,
} from "./hook-remediation.mjs";

describe("hook-remediation.mjs", () => {
  it("loads declarative permissions and retry policy schema", () => {
    const policy = loadHookPermissions();
    assert.ok(policy.permissions.deny.length > 0);
    assert.ok(policy.permissions.ask.length > 0);
    assert.ok(policy.retryPolicy.neverAutoRetry.includes("jira-issue-create-or-update"));
  });

  it("formats compact LLM-optimized remediation message", () => {
    const msg = formatRemediation({
      guard: "large-read-guard",
      reason: "File exceeds 400 lines.",
      safeNextCommand: "view_file with StartLine=1 EndLine=120",
    });
    assert.equal(
      msg,
      "[large-read-guard] File exceeds 400 lines. | Next safe action: view_file with StartLine=1 EndLine=120",
    );
  });

  it("detects shell commands where purpose-built tools are safer", () => {
    const catHint = detectPurposeBuiltToolHint("cat server.log");
    assert.ok(catHint);
    assert.match(catHint.message, /purpose-built-tool/);

    const sedHint = detectPurposeBuiltToolHint("sed -i 's/a/b/g' file.txt");
    assert.ok(sedHint);

    const safe = detectPurposeBuiltToolHint("node scripts/validate-repo.mjs");
    assert.equal(safe, null);
  });

  it("enforces fail-safe retry classification", () => {
    assert.equal(isSafeToRetry("idempotent-metadata-fetch"), true);
    assert.equal(isSafeToRetry("jira-issue-create-or-update"), false);
    assert.equal(isSafeToRetry("unknown-mutating-action"), false);
  });
});
