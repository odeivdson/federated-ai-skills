#!/usr/bin/env node
/**
 * Deterministic evidence verifier for critical analysis reports (Node.js stdlib only).
 *
 * Verifies:
 * 1. Context Isolation declaration (BLIND_SUBAGENT | SINGLE_SESSION_FALLBACK)
 * 2. Cited `file:line` references exist inside `--root` and line numbers are in bounds
 * 3. CRITICAL / P0 Critical / HIGH findings are not UNVERIFIED and include Epistemic Status & Falsification Check
 *
 * Usage:
 *   node scripts/verify-evidence.mjs <report-path> [--root <repo-root>]
 */

import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const FILE_LINE_RE = /(?<![A-Za-z0-9_:/\\])([A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*\.[A-Za-z][A-Za-z0-9]*):(\d+)(?:-(\d+))?/g;
const SEVERE_LEVEL_RE = /^`?(?:CRITICAL|P0 Critical|HIGH)`?$/i;
const PLACEHOLDER_PATHS = new Set(["path/to/file", "file/path"]);
const TABLE_SEPARATOR_RE = /^\s*\|(?:\s*:?-{3,}:?\s*\|)+\s*$/;

export function parseArgs(argv) {
  let reportPath = null;
  let rootDir = process.cwd();
  const errors = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--root") {
      const next = argv[i + 1];
      if (!next || next.startsWith("-")) {
        errors.push("Missing value for --root.");
        break;
      }
      rootDir = resolve(next);
      i++;
    } else if (arg.startsWith("-")) {
      errors.push(`Unknown flag: ${arg}`);
    } else if (!reportPath) {
      reportPath = resolve(arg);
    } else {
      errors.push(`Unexpected positional argument: ${arg}`);
    }
  }

  return { reportPath, rootDir, errors };
}

function splitMarkdownRow(line) {
  const normalized = line.replace(/\\\|/g, "\uE000").trim();
  if (!normalized.startsWith("|") || !normalized.endsWith("|")) {
    return null;
  }
  return normalized
    .slice(1, -1)
    .split("|")
    .map((cell) => cell.replace(/\uE000/g, "|").trim());
}

function isInsideRoot(realRoot, realTarget) {
  const rel = relative(realRoot, realTarget);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

export function verifyReport(reportText, rootDir) {
  const errors = [];
  const warnings = [];
  const lineCountCache = new Map();

  let realRoot;
  try {
    realRoot = realpathSync(rootDir);
  } catch {
    errors.push(`Root directory not found: ${rootDir}`);
    return { errors, warnings, checkedCitations: 0 };
  }

  if (!/\b(?:BLIND_SUBAGENT|SINGLE_SESSION_FALLBACK)\b/.test(reportText)) {
    errors.push("Missing Context Isolation declaration (BLIND_SUBAGENT or SINGLE_SESSION_FALLBACK).");
  }

  let match;
  let checkedCitations = 0;
  FILE_LINE_RE.lastIndex = 0;
  while ((match = FILE_LINE_RE.exec(reportText)) !== null) {
    const relPath = match[1];
    const startLine = Number(match[2]);
    const endLine = match[3] ? Number(match[3]) : startLine;
    if (PLACEHOLDER_PATHS.has(relPath)) continue;

    checkedCitations++;
    const segments = relPath.split("/");
    if (segments.includes("..")) {
      errors.push(`Path traversal is not allowed in citation: ${relPath}:${startLine}`);
      continue;
    }

    const fullPath = resolve(realRoot, relPath);
    if (!existsSync(fullPath)) {
      errors.push(`Cited file not found: ${relPath}:${startLine}`);
      continue;
    }

    let realTarget;
    try {
      realTarget = realpathSync(fullPath);
    } catch {
      errors.push(`Cited file cannot be resolved: ${relPath}:${startLine}`);
      continue;
    }

    if (!isInsideRoot(realRoot, realTarget)) {
      errors.push(`Cited path escapes root directory: ${relPath}:${startLine}`);
      continue;
    }

    if (!statSync(realTarget).isFile()) {
      errors.push(`Cited path is not a file: ${relPath}:${startLine}`);
      continue;
    }

    if (!lineCountCache.has(realTarget)) {
      const lines = readFileSync(realTarget, "utf8").split(/\r?\n/).length;
      lineCountCache.set(realTarget, lines);
    }
    const maxLines = lineCountCache.get(realTarget);
    if (startLine < 1 || endLine < startLine || endLine > maxLines) {
      errors.push(`Cited line out of bounds: ${relPath}:${startLine}${match[3] ? `-${endLine}` : ""} (file has ${maxLines} lines).`);
    }
  }

  if (checkedCitations === 0) {
    warnings.push("No concrete file:line citations were found in the report.");
  }

  const lines = reportText.split(/\r?\n/);
  let activeTable = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (
      activeTable === null &&
      i + 1 < lines.length &&
      TABLE_SEPARATOR_RE.test(lines[i + 1])
    ) {
      const headers = splitMarkdownRow(line);
      if (headers) {
        const severityIdx = headers.findIndex((h) => /^(?:severity|impact)$/i.test(h));
        const isFindingsTable = headers.some((h) =>
          /^(?:epistemic\s*status|falsification(?:\s*check)?|severity|finding|evidence|type)$/i.test(h),
        );
        const epistemicIdx = headers.findIndex((h) => /^epistemic\s*status$/i.test(h));
        const falsificationIdx = headers.findIndex((h) => /^falsification(?:\s*check)?$/i.test(h));
        activeTable = { severityIdx, isFindingsTable, epistemicIdx, falsificationIdx };
        i++; // skip separator line
        continue;
      }
    }

    if (activeTable !== null) {
      const cells = splitMarkdownRow(line);
      if (!cells) {
        activeTable = null;
        continue;
      }

      if (activeTable.severityIdx === -1 || !activeTable.isFindingsTable) continue;
      const severityCell = cells[activeTable.severityIdx] ?? "";
      if (!SEVERE_LEVEL_RE.test(severityCell)) continue;

      if (activeTable.epistemicIdx === -1) {
        errors.push(`Line ${i + 1}: Findings table with severe row is missing an "Epistemic Status" column.`);
        continue;
      }

      const epistemicCell = cells[activeTable.epistemicIdx] ?? "";
      if (
        /\bPROVEN\b/.test(epistemicCell) &&
        /\bOBSERVED_INFERENCE\b/.test(epistemicCell) &&
        /\bUNVERIFIED\b/.test(epistemicCell)
      ) {
        continue; // template placeholder row
      }

      if (/\bUNVERIFIED\b/.test(epistemicCell)) {
        errors.push(`Line ${i + 1}: Severe finding (CRITICAL/P0/HIGH) cannot have Epistemic Status UNVERIFIED.`);
      } else if (!/^(?:`?(?:PROVEN|OBSERVED_INFERENCE)`?)$/.test(epistemicCell)) {
        errors.push(`Line ${i + 1}: Severe finding (CRITICAL/P0/HIGH) is missing Epistemic Status (PROVEN or OBSERVED_INFERENCE).`);
      }

      if (activeTable.falsificationIdx === -1) {
        errors.push(`Line ${i + 1}: Findings table with severe row is missing a "Falsification Check" column.`);
      } else {
        const falsificationCell = cells[activeTable.falsificationIdx] ?? "";
        if (!falsificationCell || falsificationCell === "-") {
          errors.push(`Line ${i + 1}: Severe finding (CRITICAL/P0/HIGH) is missing a Falsification Check.`);
        }
      }
    }
  }

  return { errors, warnings, checkedCitations };
}

function main() {
  const { reportPath, rootDir, errors: argErrors } = parseArgs(process.argv.slice(2));
  if (argErrors.length > 0 || !reportPath) {
    for (const err of argErrors) {
      console.error(`Argument error: ${err}`);
    }
    console.error("Usage: node scripts/verify-evidence.mjs <report-path> [--root <repo-root>]");
    process.exit(2);
  }

  if (!existsSync(reportPath) || !statSync(reportPath).isFile()) {
    console.error(`Report file not found or is not a file: ${reportPath}`);
    process.exit(2);
  }

  const content = readFileSync(reportPath, "utf8");
  const { errors, warnings, checkedCitations } = verifyReport(content, rootDir);

  for (const w of warnings) {
    console.warn(`WARN: ${w}`);
  }

  if (errors.length > 0) {
    console.error("EVIDENCE VERIFICATION FAILED:");
    for (const err of errors) {
      console.error(`- ${err}`);
    }
    process.exit(1);
  }

  console.log(`EVIDENCE VERIFIED: ${checkedCitations} file:line citation(s) checked, 0 gate violations.`);
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main();
}
