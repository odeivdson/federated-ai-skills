#!/usr/bin/env node
/**
 * Zero-dependency golden eval suite runner & structural validator.
 *
 * Verifies every behavioral eval under examples/evals/*-eval.md has:
 *   - A valid Target Skill / Target Agent pointing to an existing file in catalog.json
 *   - An Input section (Input Scenario / Input Diff / Input)
 *   - One or more Expected Acceptance Criteria assertions
 *   - A reference in examples/evals/README.md
 *
 * Usage:
 *   node scripts/run-evals.mjs [--summary] [--json] [--dir <evals-dir>]
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");

export function parseEvalFile(content, fileName = "eval.md") {
  const titleMatch = content.match(/^#\s+(.+)$/m);
  const targetMatch = content.match(/^\s*-\s+\*\*(?:Target\s+(?:Skill|Agent)|Skill|Agent):\*\*\s+`([^`]+)`/im);
  const hasInput = /^##\s+(?:Input\b|Scenario\s+Input\b|Sample\b)/im.test(content);

  const lines = String(content || "").split(/\r?\n/);
  const startIdx = lines.findIndex((l) => /^##\s+Expected\s+(?:Acceptance\s+Criteria|Agent\s+Behavior|Output)\b/i.test(l));
  let criteriaCount = 0;
  if (startIdx >= 0) {
    for (let i = startIdx + 1; i < lines.length; i += 1) {
      if (/^##\s+/.test(lines[i])) break;
      if (/^\s*(?:\d+\.|-|\*)\s+\S+/.test(lines[i])) criteriaCount += 1;
    }
  }

  return {
    file: fileName,
    title: titleMatch ? titleMatch[1].trim() : fileName,
    target: targetMatch ? targetMatch[1].trim() : null,
    hasInput,
    criteriaCount,
  };
}

export function runEvalSuite({ root = ROOT, evalsDir = resolve(root, "examples", "evals") } = {}) {
  const catalogPath = resolve(root, "catalog.json");
  const catalogPaths = new Set();
  if (existsSync(catalogPath)) {
    const catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
    for (const group of ["skills", "agents"]) {
      for (const entry of catalog[group] ?? []) {
        if (entry?.path) catalogPaths.add(entry.path.replaceAll("\\", "/"));
      }
    }
  }

  const readmePath = join(evalsDir, "README.md");
  const readmeText = existsSync(readmePath) ? readFileSync(readmePath, "utf8") : "";
  const files = existsSync(evalsDir)
    ? readdirSync(evalsDir).filter((f) => f.endsWith("-eval.md")).sort()
    : [];

  const results = [];
  for (const file of files) {
    const raw = readFileSync(join(evalsDir, file), "utf8");
    const parsed = parseEvalFile(raw, file);
    const errors = [];

    if (!parsed.target) {
      errors.push("Missing Target Skill/Agent metadata.");
    } else {
      const normalizedTarget = parsed.target.replaceAll("\\", "/");
      if (!existsSync(resolve(root, normalizedTarget))) {
        errors.push(`Target file not found: ${normalizedTarget}`);
      }
      if (catalogPaths.size > 0 && !catalogPaths.has(normalizedTarget)) {
        errors.push(`Target not registered in catalog.json: ${normalizedTarget}`);
      }
    }
    if (!parsed.hasInput) errors.push("Missing '## Input ...' section.");
    if (parsed.criteriaCount < 1) errors.push("Missing Expected Acceptance Criteria items.");
    if (readmeText && !readmeText.includes(file)) {
      errors.push(`Not indexed in examples/evals/README.md: ${file}`);
    }

    results.push({
      ...parsed,
      ok: errors.length === 0,
      errors,
    });
  }

  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  const totalCriteria = results.reduce((sum, r) => sum + r.criteriaCount, 0);
  return {
    ok: failed === 0 && results.length > 0,
    total: results.length,
    passed,
    failed,
    totalCriteria,
    results,
  };
}

function formatSummary(suite) {
  const lines = [
    `# Golden Evals Scorecard — ${suite.ok ? "PASS" : "FAIL"}`,
    `- **Evals:** ${suite.passed}/${suite.total} passed | **Criteria:** ${suite.totalCriteria}`,
  ];
  const failures = suite.results.filter((r) => !r.ok);
  if (failures.length > 0) {
    lines.push("", "## Failures");
    for (const f of failures) {
      lines.push(`- \`${f.file}\`: ${f.errors.join("; ")}`);
    }
  }
  return lines.join("\n");
}

export function scoreFixture(fixture) {
  const response = String(fixture?.response ?? "");
  const mustInclude = Array.isArray(fixture?.mustInclude) ? fixture.mustInclude : [];
  const mustNotInclude = Array.isArray(fixture?.mustNotInclude) ? fixture.mustNotInclude : [];
  const errors = [];
  for (const needle of mustInclude) {
    if (!response.toLowerCase().includes(String(needle).toLowerCase())) {
      errors.push(`Fixture missing expected text: "${needle}"`);
    }
  }
  for (const banned of mustNotInclude) {
    if (response.toLowerCase().includes(String(banned).toLowerCase())) {
      errors.push(`Fixture contains forbidden text: "${banned}"`);
    }
  }
  return errors;
}

function main(argv = process.argv.slice(2)) {
  const asJson = argv.includes("--json");
  const dirIdx = argv.indexOf("--dir");
  const fixIdx = argv.indexOf("--fixtures");
  const evalsDir = dirIdx !== -1 && argv[dirIdx + 1] ? resolve(argv[dirIdx + 1]) : resolve(ROOT, "examples", "evals");
  const fixturesDir = fixIdx !== -1 && argv[fixIdx + 1] ? resolve(argv[fixIdx + 1]) : null;
  const suite = runEvalSuite({ root: ROOT, evalsDir });

  if (fixturesDir && existsSync(fixturesDir)) {
    let fixturesChecked = 0;
    for (const r of suite.results) {
      const stem = r.file.replace(/\.md$/i, "");
      const fixPath = join(fixturesDir, `${stem}.fixture.json`);
      if (!existsSync(fixPath)) continue;
      fixturesChecked += 1;
      const fixErrors = scoreFixture(JSON.parse(readFileSync(fixPath, "utf8")));
      if (fixErrors.length > 0) {
        r.errors.push(...fixErrors);
        r.ok = false;
      }
    }
    suite.fixturesChecked = fixturesChecked;
    suite.passed = suite.results.filter((r) => r.ok).length;
    suite.failed = suite.results.length - suite.passed;
    suite.ok = suite.failed === 0 && suite.results.length > 0;
  }

  console.log(asJson ? JSON.stringify(suite, null, 2) : formatSummary(suite));
  process.exit(suite.ok ? 0 : 1);
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  const self = resolve(fileURLToPath(import.meta.url));
  const arg = resolve(process.argv[1]);
  return process.platform === "win32" ? self.toLowerCase() === arg.toLowerCase() : self === arg;
})();
if (isMain) {
  if (process.argv.slice(2).some((a) => a === "--help" || a === "-h")) { console.log("Usage: *   node scripts/run-evals.mjs [--summary] [--json] [--dir <evals-dir>]"); process.exit(0); }
  main();
}
