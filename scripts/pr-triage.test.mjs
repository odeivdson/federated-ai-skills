import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { triageDiff } from "./pr-triage.mjs";

describe("pr-triage", () => {
  it("classifies docs-only diffs as LOW risk", () => {
    const res = triageDiff({ files: ["README.md", "docs/guide.md"], diffText: "+hello" });
    assert.equal(res.riskTier, "LOW");
    assert.deepEqual(res.triggers, []);
    assert.deepEqual(res.recommendedSubagents, ["pr-reviewer"]);
  });

  it("classifies isolated source + test changes as MEDIUM", () => {
    const res = triageDiff({ files: ["src/calc.ts", "src/calc.test.ts"], diffText: "+return a + b;" });
    assert.equal(res.riskTier, "MEDIUM");
    assert.deepEqual(res.triggers, []);
  });

  it("classifies contracts, BPMN, and coverage suppressions as HIGH with targeted subagents", () => {
    const res = triageDiff({
      files: ["contracts/order.openapi.yaml", "workflows/order.bpmn", "src/auth.ts"],
      diffText: "+// NOSONAR\n",
    });
    assert.equal(res.riskTier, "HIGH");
    assert.ok(res.triggers.includes("contracts"));
    assert.ok(res.triggers.includes("camunda-bpmn"));
    assert.ok(res.triggers.includes("auth-security"));
    assert.ok(res.triggers.includes("coverage-suppression"));
    assert.ok(res.recommendedSubagents.includes("security-auditor"));
    assert.ok(res.recommendedSubagents.includes("contract-evolution-check"));
    assert.ok(res.recommendedSubagents.includes("camunda-bpmn-authority"));
  });

  it("excludes generated/lockfiles into ignoredGeneratedFiles without inflating risk", () => {
    const res = triageDiff({ files: ["package-lock.json", "dist/bundle.min.js", "README.md"], diffText: "+x" });
    assert.equal(res.riskTier, "LOW");
    assert.deepEqual(res.ignoredGeneratedFiles, ["package-lock.json", "dist/bundle.min.js"]);
    assert.equal(res.fileCount, 1);
  });

  it("escalates to HIGH when test lines are removed or total changed lines exceed 400", () => {
    const removedRes = triageDiff({
      files: ["src/calc.ts", "src/calc.test.ts"],
      diffText: [
        "diff --git a/src/calc.test.ts b/src/calc.test.ts",
        "--- a/src/calc.test.ts",
        "+++ b/src/calc.test.ts",
        "-assert.equal(calc(2), 4);",
      ].join("\n"),
    });
    assert.equal(removedRes.riskTier, "HIGH");
    assert.equal(removedRes.removedTestLines, 1);
    assert.ok(removedRes.triggers.includes("removed-test-lines"));

    const bigDiff = Array.from({ length: 405 }, (_, i) => `+line ${i}`).join("\n");
    const bigRes = triageDiff({ files: ["src/a.ts", "src/a.test.ts"], diffText: bigDiff });
    assert.equal(bigRes.riskTier, "HIGH");
    assert.equal(bigRes.reviewStrategy, "DIFF_FIRST_SCOPED");
    assert.equal(bigRes.changedLines, 405);
    assert.ok(bigRes.triggers.includes("large-diff"));
  });

  it("avoids false-positive auth-security escalation on docs, tests, and generic filenames", () => {
    const docRes = triageDiff({ files: ["docs/security.md", "docs/auth-guide.md"], diffText: "+note" });
    assert.equal(docRes.riskTier, "LOW");
    assert.deepEqual(docRes.touchedAuth, []);

    const genericRes = triageDiff({
      files: ["src/author.ts", "src/tokenizer.ts", "src/design-tokens.css", "src/auth.test.ts"],
      diffText: "+const x = 1;",
    });
    assert.equal(genericRes.riskTier, "MEDIUM");
    assert.deepEqual(genericRes.touchedAuth, []);

    const realAuthRes = triageDiff({
      files: ["src/AuthService.ts", "src/OAuth2Client.cs", "src/AuthService.test.ts"],
      diffText: "+validate();",
    });
    assert.equal(realAuthRes.riskTier, "HIGH");
    assert.deepEqual(realAuthRes.touchedAuth, ["src/AuthService.ts", "src/OAuth2Client.cs"]);
  });

  it("ignores CancellationToken in auth triage while still flagging real auth token files and exposing securityFiles", () => {
    const cancelRes = triageDiff({
      files: ["src/CancellationTokenExtensions.cs", "src/OrderService.cs"],
      diffText: "+return ct;",
    });
    assert.equal(cancelRes.riskTier, "MEDIUM");
    assert.deepEqual(cancelRes.touchedAuth, []);
    assert.deepEqual(cancelRes.securityFiles, []);
    assert.ok(!cancelRes.recommendedSubagents.includes("security-auditor"));

    const realAuthRes = triageDiff({
      files: ["src/JwtTokenHandler.cs", "contracts/orders.openapi.yaml", "src/OrderService.cs"],
      diffText: "+validate()",
    });
    assert.equal(realAuthRes.riskTier, "HIGH");
    assert.deepEqual(realAuthRes.securityFiles, ["src/JwtTokenHandler.cs", "contracts/orders.openapi.yaml"]);
    assert.ok(realAuthRes.recommendedSubagents.includes("security-auditor"));
  });

  it("ranks source files by changed lines in topChangedFiles excluding docs, tests, and generated files", () => {
    const diffText = [
      "diff --git a/src/small.cs b/src/small.cs",
      "+line1",
      "diff --git a/src/hotspot.cs b/src/hotspot.cs",
      "+line1",
      "+line2",
      "-line3",
      "diff --git a/src/hotspot.test.cs b/src/hotspot.test.cs",
      "+t1",
      "+t2",
      "+t3",
      "+t4",
      "diff --git a/README.md b/README.md",
      "+doc1",
      "+doc2",
    ].join("\n");
    const res = triageDiff({
      files: ["src/small.cs", "src/hotspot.cs", "src/hotspot.test.cs", "README.md"],
      diffText,
    });
    assert.deepEqual(res.topChangedFiles, [
      { file: "src/hotspot.cs", changedLines: 3 },
      { file: "src/small.cs", changedLines: 1 },
    ]);
  });
});
