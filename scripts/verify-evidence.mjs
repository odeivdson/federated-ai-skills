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

import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { debugFailOpen } from "./shared-utils.mjs";


const IGNORE_DIRS = new Set([".git", "node_modules", "dist", "bin", "obj", "coverage", ".venv", "__pycache__", ".vs", ".idea"]);
const MAX_INDEXED_FILES = 15000;
const BACKTICK_FILE_LINE_RE = /`([^`\r\n]+?\.[A-Za-z][A-Za-z0-9]*):(\d+)(?:-(\d+))?`/g;
const FILE_LINE_RE = /(?<![\p{L}\p{N}_:/\\])([\p{L}\p{N}._-]+(?:[\\/][\p{L}\p{N}._-]+)*\.[A-Za-z][A-Za-z0-9]*):(\d+)(?:-(\d+))?/gu;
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

function buildBasenameIndex(realRoot) {
  const index = new Map();
  let count = 0;
  const walk = (dir) => {
    if (count >= MAX_INDEXED_FILES) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch (err) {
      debugFailOpen("verify-evidence:catch1", err);
      return;
    }
    for (const entry of entries) {
      if (count >= MAX_INDEXED_FILES) break;
      if (entry.isDirectory()) {
        if (IGNORE_DIRS.has(entry.name)) continue;
        walk(join(dir, entry.name));
      } else if (entry.isFile()) {
        count += 1;
        const key = entry.name.toLowerCase();
        const rel = relative(realRoot, join(dir, entry.name)).replaceAll("\\", "/");
        const list = index.get(key);
        if (list) list.push(rel);
        else index.set(key, [rel]);
      }
    }
  };
  walk(realRoot);
  return index;
}

export function verifyReport(reportText, rootDir) {
  const errors = [];
  const warnings = [];
  const lineCountCache = new Map();
  let basenameIndex = null;

  let realRoot;
  try {
    realRoot = realpathSync(rootDir);
  } catch (err) {
    debugFailOpen("verify-evidence:catch2", err);
    errors.push(`Root directory not found: ${rootDir}`);
    return { errors, warnings, checkedCitations: 0 };
  }

  if (!/\b(?:BLIND_SUBAGENT|SINGLE_SESSION_FALLBACK)\b/.test(reportText)) {
    errors.push("Missing Context Isolation declaration (BLIND_SUBAGENT or SINGLE_SESSION_FALLBACK).");
  }

  const citations = [];
  const coveredSpans = [];
  let match;
  BACKTICK_FILE_LINE_RE.lastIndex = 0;
  while ((match = BACKTICK_FILE_LINE_RE.exec(reportText)) !== null) {
    const raw = match[1].trim();
    if (!raw || raw.includes("://") || raw.includes("`")) continue;
    // Skip command invocations like `node scripts/foo.mjs:1` if there is a known CLI prefix
    if (/^(?:node|python3?|pwsh|powershell|bash|sh|git)\s+/i.test(raw)) continue;
    citations.push({ relPath: raw, startLine: Number(match[2]), endLine: match[3] ? Number(match[3]) : Number(match[2]) });
    coveredSpans.push([match.index, match.index + match[0].length]);
  }

  FILE_LINE_RE.lastIndex = 0;
  while ((match = FILE_LINE_RE.exec(reportText)) !== null) {
    const pos = match.index;
    if (coveredSpans.some(([s, e]) => pos >= s && pos < e)) continue;
    citations.push({ relPath: match[1], startLine: Number(match[2]), endLine: match[3] ? Number(match[3]) : Number(match[2]) });
  }

  let checkedCitations = 0;
  for (const { relPath, startLine, endLine } of citations) {
    if (PLACEHOLDER_PATHS.has(relPath)) continue;

    checkedCitations++;
    const segments = relPath.split(/[\\/]/);
    if (segments.includes("..")) {
      errors.push(`Path traversal is not allowed in citation: ${relPath}:${startLine}`);
      continue;
    }

    const fullPath = resolve(realRoot, relPath);
    if (!existsSync(fullPath)) {
      if (!basenameIndex) basenameIndex = buildBasenameIndex(realRoot);
      const matches = basenameIndex.get(basename(relPath).toLowerCase()) ?? [];
      const lineSuffix = `${startLine}${endLine !== startLine ? `-${endLine}` : ""}`;
      if (matches.length === 1) {
        errors.push(`Cited file not found: ${relPath}:${lineSuffix} (did you mean \`${matches[0]}:${lineSuffix}\`?)`);
      } else if (matches.length > 1 && matches.length <= 3) {
        errors.push(`Cited file not found: ${relPath}:${lineSuffix} (candidates: ${matches.map((m) => `\`${m}\``).join(", ")})`);
      } else {
        errors.push(`Cited file not found: ${relPath}:${startLine}`);
      }
      continue;
    }

    let realTarget;
    try {
      realTarget = realpathSync(fullPath);
    } catch (err) {
      debugFailOpen("verify-evidence:catch3", err);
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
      errors.push(`Cited line out of bounds: ${relPath}:${startLine}${endLine !== startLine ? `-${endLine}` : ""} (file has ${maxLines} lines).`);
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

function main(argv = process.argv.slice(2)) {
  const start = Date.now();
  const asJson = argv.includes("--json");
  const filtered = argv.filter((a) => a !== "--json");
  const { reportPath, rootDir, errors: argErrors } = parseArgs(filtered);
  if (argErrors.length > 0 || !reportPath) {
    if (asJson) {
      console.log(JSON.stringify({ ok: false, warnings: [], errors: argErrors.length ? argErrors : ["Missing <report-path>."], durationMs: Date.now() - start, exitCode: 2 }, null, 2));
      return 2;
    }
    for (const err of argErrors) {
      console.error(`Argument error: ${err}`);
    }
    console.error("Usage: node scripts/verify-evidence.mjs <report-path> [--root <repo-root>] [--json]");
    return 2;
  }

  if (!existsSync(reportPath) || !statSync(reportPath).isFile()) {
    const msg = `Report file not found or is not a file: ${reportPath}`;
    if (asJson) {
      console.log(JSON.stringify({ ok: false, warnings: [], errors: [msg], durationMs: Date.now() - start, exitCode: 2 }, null, 2));
      return 2;
    }
    console.error(msg);
    return 2;
  }

  const content = readFileSync(reportPath, "utf8");
  const { errors, warnings, checkedCitations } = verifyReport(content, rootDir);
  const exitCode = errors.length > 0 ? 1 : 0;

  if (asJson) {
    console.log(JSON.stringify({ ok: exitCode === 0, warnings, errors, durationMs: Date.now() - start, exitCode, checkedCitations }, null, 2));
    return exitCode;
  }

  for (const w of warnings) {
    console.warn(`WARN: ${w}`);
  }

  if (errors.length > 0) {
    console.error("EVIDENCE VERIFICATION FAILED:");
    for (const err of errors) {
      console.error(`- ${err}`);
    }
    return 1;
  }

  console.log(`EVIDENCE VERIFIED: ${checkedCitations} file:line citation(s) checked, 0 gate violations.`);
  return 0;
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  const entry = resolve(process.argv[1]);
  const self = fileURLToPath(import.meta.url);
  return process.platform === "win32" ? entry.toLowerCase() === self.toLowerCase() : entry === self;
})();
if (isMain) {
  if (process.argv.slice(2).some((a) => a === "--help" || a === "-h")) { console.log("Usage: *   node scripts/verify-evidence.mjs <report-path> [--root <repo-root>]"); process.exit(0); }
  process.exit(main());
}
