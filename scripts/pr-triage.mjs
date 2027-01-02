#!/usr/bin/env node
/**
 * Deterministic PR risk & blast-radius triage (zero external dependencies).
 * Emits a compact JSON summary so agents determine LOW/MEDIUM/HIGH tier
 * before reading full diffs or files.
 *
 * Usage:
 *   node scripts/pr-triage.mjs [--base <ref>] [--json]
 */

import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const CONTRACT_RE = /(?:^|\/)(?:contracts?|openapi|asyncapi|schemas?)\/|(?:\.proto|\.avsc|openapi\.ya?ml|asyncapi\.ya?ml)$/i;
const MIGRATION_RE = /(?:^|\/)(?:migrations?|ddl|liquibase|flyway)\/|\.sql$/i;
const BPMN_RE = /\.(?:bpmn|dmn|form)$/i;
const AUTH_WORDS = new Set([
  "auth",
  "authn",
  "authz",
  "authentication",
  "authorization",
  "oauth",
  "oauth2",
  "jwt",
  "iam",
  "rbac",
  "security",
  "permission",
  "permissions",
  "token",
  "tokens",
  "secret",
  "secrets",
  "login",
  "session",
  "sessions",
]);
const DESIGN_TOKEN_RE = /(?:^|\/)design[-_]?tokens?(?:$|\/|\.)/i;
const OAUTH_CAMEL_RE = /oauth2?/i;
const DOC_ONLY_RE = /\.(?:md|txt|rst|adoc)$/i;
const TEST_RE = /(?:\.test\.|\.spec\.|Tests?\.cs$|_test\.go$|test_.*\.py$|(?:^|\/)tests?\/)/i;
const GENERATED_RE = /(?:^|\/)(?:package-lock\.json|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|poetry\.lock|packages\.lock\.json|dist\/|coverage\/|build\/)|(?:\.min\.js|\.min\.css|\.map|\.snap|\.generated\.\w+)$/i;
const SUPPRESSION_RE = /\[ExcludeFromCodeCoverage\]|\/\*\s*(?:istanbul|c8)\s+ignore\b|#\s*pragma:\s*no\s+cover\b|\bNOSONAR\b/i;

function isAuthSensitivePath(filePath) {
  if (DESIGN_TOKEN_RE.test(filePath)) return false;
  const sanitized = String(filePath || "").replace(/cancellationtoken/gi, "");
  if (OAUTH_CAMEL_RE.test(sanitized)) return true;
  const parts = sanitized
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .toLowerCase()
    .split(/[/\\._-]+/)
    .filter(Boolean);
  return parts.some((p) => AUTH_WORDS.has(p));
}

export function triageDiff({ files = [], diffText = "" } = {}) {
  const allFiles = files.filter(Boolean).map((f) => f.replaceAll("\\", "/"));
  const ignoredGeneratedFiles = allFiles.filter((f) => GENERATED_RE.test(f));
  const cleanFiles = allFiles.filter((f) => !GENERATED_RE.test(f));
  const touchedContracts = cleanFiles.filter((f) => CONTRACT_RE.test(f));
  const touchedMigrations = cleanFiles.filter((f) => MIGRATION_RE.test(f));
  const touchedBpmn = cleanFiles.filter((f) => BPMN_RE.test(f));
  const touchedTests = cleanFiles.filter((f) => TEST_RE.test(f));
  const sourceFiles = cleanFiles.filter((f) => !DOC_ONLY_RE.test(f) && !TEST_RE.test(f));
  const touchedAuth = sourceFiles.filter((f) => isAuthSensitivePath(f));
  const securityFiles = [...new Set([...touchedAuth, ...touchedContracts])];

  const diffLines = diffText.split(/\r?\n/);
  const addedLines = [];
  const perFileChanges = new Map();
  const bumpFile = (file) => {
    if (!file || GENERATED_RE.test(file) || DOC_ONLY_RE.test(file) || TEST_RE.test(file)) return;
    perFileChanges.set(file, (perFileChanges.get(file) ?? 0) + 1);
  };
  let removedLinesCount = 0;
  let removedTestLines = 0;
  let currentFile = "";
  for (const l of diffLines) {
    if (l.startsWith("diff --git ")) {
      const m = l.match(/\sb\/(.+)$/);
      if (m?.[1]) currentFile = m[1].replaceAll("\\", "/");
      continue;
    }
    if (l.startsWith("--- ")) {
      const m = l.match(/^---\s+(?:a\/)?(.+)$/);
      if (m?.[1] && m[1] !== "/dev/null") currentFile = m[1].replaceAll("\\", "/");
      continue;
    }
    if (l.startsWith("+++ ")) {
      const m = l.match(/^\+\+\+\s+(?:b\/)?(.+)$/);
      if (m?.[1] && m[1] !== "/dev/null") currentFile = m[1].replaceAll("\\", "/");
      continue;
    }
    if (l.startsWith("+") && !l.startsWith("+++")) {
      addedLines.push(l.slice(1));
      bumpFile(currentFile);
    } else if (l.startsWith("-") && !l.startsWith("---")) {
      removedLinesCount += 1;
      bumpFile(currentFile);
      if (currentFile && TEST_RE.test(currentFile) && !GENERATED_RE.test(currentFile)) {
        removedTestLines += 1;
      }
    }
  }
  const changedLines = addedLines.length + removedLinesCount;
  const topChangedFiles = [...perFileChanges.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 8)
    .map(([file, lines]) => ({ file, changedLines: lines }));

  const suppressionsInDiff = addedLines.filter((l) => SUPPRESSION_RE.test(l)).length;
  const triggers = [];

  if (touchedContracts.length > 0) triggers.push("contracts");
  if (touchedMigrations.length > 0) triggers.push("db-migrations");
  if (touchedBpmn.length > 0) triggers.push("camunda-bpmn");
  if (touchedAuth.length > 0) triggers.push("auth-security");
  if (suppressionsInDiff > 0) triggers.push("coverage-suppression");
  if (removedTestLines > 0) triggers.push("removed-test-lines");
  if (sourceFiles.length > 0 && touchedTests.length === 0) triggers.push("source-without-tests");
  if (cleanFiles.length >= 12 || changedLines > 400) triggers.push("large-diff");

  const highTriggers = new Set([
    "contracts",
    "db-migrations",
    "camunda-bpmn",
    "auth-security",
    "coverage-suppression",
    "removed-test-lines",
    "large-diff",
  ]);
  let riskTier = "LOW";
  if (triggers.some((t) => highTriggers.has(t))) {
    riskTier = "HIGH";
  } else if (sourceFiles.length > 0) {
    riskTier = "MEDIUM";
  }

  const reviewStrategy = triggers.includes("large-diff") ? "DIFF_FIRST_SCOPED" : "FULL_FILES";

  return {
    riskTier,
    reviewStrategy,
    fileCount: cleanFiles.length,
    sourceCount: sourceFiles.length,
    testCount: touchedTests.length,
    changedLines,
    removedTestLines,
    triggers,
    touchedContracts,
    touchedMigrations,
    touchedBpmn,
    touchedAuth,
    securityFiles,
    topChangedFiles,
    ignoredGeneratedFiles,
    suppressionsInDiff,
    recommendedSubagents:
      riskTier === "HIGH"
        ? [
            "pr-reviewer",
            ...(securityFiles.length > 0 ? ["security-auditor"] : []),
            ...(touchedContracts.length > 0 ? ["contract-evolution-check"] : []),
            ...(touchedBpmn.length > 0 ? ["camunda-bpmn-authority"] : []),
          ]
        : ["pr-reviewer"],
  };
}

function main(argv = process.argv.slice(2)) {
  const baseIdx = argv.indexOf("--base");
  const baseRef = baseIdx !== -1 ? argv[baseIdx + 1] : null;
  if (baseRef && (baseRef.startsWith("-") || /[\r\n\0]/.test(baseRef))) {
    console.error("Invalid --base ref.");
    process.exit(1);
  }
  const diffRange = baseRef ? [`${baseRef}...HEAD`] : ["HEAD"];
  const namesRaw = execFileSync("git", ["diff", "--name-only", ...diffRange], { encoding: "utf8" });
  const diffText = execFileSync("git", ["diff", "-U0", ...diffRange], { encoding: "utf8" });
  const files = namesRaw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const report = triageDiff({ files, diffText });
  console.log(JSON.stringify(report, null, 2));
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  if (process.argv.slice(2).some((a) => a === "--help" || a === "-h")) { console.log("Usage: *   node scripts/pr-triage.mjs [--base <ref>] [--json]"); process.exit(0); }
  main();
}
