import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs, verifyReport } from "./verify-evidence.mjs";

function withTempWorkspace(fn) {
  const dir = mkdtempSync(join(tmpdir(), "verify-evidence-test-"));
  try {
    mkdirSync(join(dir, "src"), { recursive: true });
    writeFileSync(join(dir, "README.md"), "# Sample\nline 2\nline 3\n", "utf8");
    writeFileSync(join(dir, "src", "app.js"), "const a = 1;\nconst b = 2;\nconst c = 3;\n", "utf8");
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("verifyReport passes valid HIGH-risk code review report without false positives on metadata tables", () => {
  withTempWorkspace((dir) => {
    const report = `# Code Review Report

| Field | Value |
| :--- | :--- |
| **Risk Tier** | \`HIGH\` |
| **Context Isolation** | \`BLIND_SUBAGENT\` |

## Findings

| Severity | Epistemic Status | Dimension | Location (\`file:line\`) | Evidence & Finding | Falsification Check | Remediation |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| \`CRITICAL\` | \`PROVEN\` | \`Contracts\` | \`src/app.js:1-2\` | Confirmed issue; secondary caller is UNVERIFIED. | Checked README.md:2 and src/app.js:3. | Fix it. |
`;

    const result = verifyReport(report, dir);
    assert.deepEqual(result.errors, []);
    assert.equal(result.checkedCitations, 3);
  });
});

test("verifyReport rejects UNVERIFIED severe finding even if PROVEN appears in Evidence text", () => {
  withTempWorkspace((dir) => {
    const report = `Context Isolation: SINGLE_SESSION_FALLBACK

| Severity | Epistemic Status | Dimension | Location | Evidence & Finding | Falsification Check | Remediation |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| \`HIGH\` | \`UNVERIFIED\` | \`Security\` | \`src/app.js:1\` | Mentions PROVEN in prose to bypass check. | Checked caller. | Fix it. |
`;

    const result = verifyReport(report, dir);
    assert.ok(result.errors.some((e) => e.includes("cannot have Epistemic Status UNVERIFIED")));
  });
});

test("verifyReport rejects missing Context Isolation and out-of-bounds citations", () => {
  withTempWorkspace((dir) => {
    const report = `See src/app.js:99 and missing/file.js:1.`;
    const result = verifyReport(report, dir);
    assert.ok(result.errors.some((e) => e.includes("Missing Context Isolation")));
    assert.ok(result.errors.some((e) => e.includes("Cited line out of bounds: src/app.js:99")));
    assert.ok(result.errors.some((e) => e.includes("Cited file not found: missing/file.js:1")));
  });
});

test("verifyReport blocks path traversal citations outside rootDir", () => {
  withTempWorkspace((dir) => {
    const report = `Context Isolation: BLIND_SUBAGENT\n\nChecked ../../outside.txt:1 and src/../../secret.json:2.`;
    const result = verifyReport(report, dir);
    assert.equal(result.errors.filter((e) => e.includes("Path traversal is not allowed")).length, 2);
  });
});

test("parseArgs reports missing --root value and unknown flags", () => {
  const missingRoot = parseArgs(["report.md", "--root"]);
  assert.ok(missingRoot.errors.some((e) => e.includes("Missing value for --root")));

  const unknownFlag = parseArgs(["report.md", "--bogus"]);
  assert.ok(unknownFlag.errors.some((e) => e.includes("Unknown flag: --bogus")));
});

test("verifyReport ignores HIGH rows inside non-findings Mapped Opportunities tables", () => {
  withTempWorkspace((dir) => {
    const report = `Context Isolation: BLIND_SUBAGENT

Checked src/app.js:1.

## Mapped Opportunities

| Rank | Impact | Category | Location | Observed Baseline & Opportunity | Expected Benefit | Recommended Skill / Action |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | \`HIGH\` | \`Performance\` | \`src/app.js:2\` | Cache lookup | Lower latency | Profile first |
`;
    const result = verifyReport(report, dir);
    assert.deepEqual(result.errors, []);
  });
});

test("verifyReport resolves backticked citations with spaces and Unicode accents", () => {
  const dir = mkdtempSync(join(tmpdir(), "verify-ev-unicode-"));
  try {
    const fileName = "Order Flow - Approval Café.bpmn";
    writeFileSync(join(dir, fileName), "<definitions>\n  <process id=\"p1\" />\n</definitions>\n", "utf8");
    const report = `# Camunda Audit\n\nContext Isolation: \`SINGLE_SESSION_FALLBACK\`\n\nSee \`${fileName}:2\`.\n`;
    const result = verifyReport(report, dir);
    assert.deepEqual(result.errors, []);
    assert.equal(result.checkedCitations, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("verifyReport suggests exact repo-relative path when a short basename citation is not found at root", () => {
  const dir = mkdtempSync(join(tmpdir(), "verify-ev-hint-"));
  try {
    mkdirSync(join(dir, "src", "domain", "utils"), { recursive: true });
    mkdirSync(join(dir, "ModA"), { recursive: true });
    mkdirSync(join(dir, "ModB"), { recursive: true });
    writeFileSync(join(dir, "src", "domain", "utils", "ReportFormatter.cs"), "line1\nline2\n", "utf8");
    writeFileSync(join(dir, "ModA", "Helper.cs"), "line1\n", "utf8");
    writeFileSync(join(dir, "ModB", "Helper.cs"), "line1\n", "utf8");

    const report = `# Audit\n\nContext Isolation: BLIND_SUBAGENT\n\nSee \`ReportFormatter.cs:2\` and \`Helper.cs:1\`.\n`;
    const result = verifyReport(report, dir);
    assert.equal(result.errors.length, 2);
    assert.match(result.errors[0], /did you mean `src\/domain\/utils\/ReportFormatter\.cs:2`/);
    assert.match(result.errors[1], /candidates:.*`ModA\/Helper\.cs`.*`ModB\/Helper\.cs`/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
