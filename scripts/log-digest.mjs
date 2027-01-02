#!/usr/bin/env node
/**
 * Deterministic log compactor for build/test/CI output (zero external dependencies).
 * Keeps only summary lines, deduplicated error/failure lines, and a bounded tail
 * so agents avoid ingesting thousands of lines of noisy terminal output.
 *
 * Usage:
 *   node scripts/log-digest.mjs <log-file> [--max-errors 25] [--tail 15]
 *   <command> | node scripts/log-digest.mjs --stdin
 */

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ERROR_LINE_RE = /(?:\berror\b|\bfail(?:ed|ure)?\b|\bexception\b|\bERR!|✖|FAIL\b|fatal:|AssertionError|TypeError|ReferenceError)/i;
const SUMMARY_LINE_RE = /(?:tests?\s+\d+|pass\s+\d+|fail\s+\d+|passed|failed|skipped|errors=|warnings=|VALIDATION (?:PASSED|FAILED)|LINT (?:PASSED|FAILED)|Build succeeded|Build FAILED|Duration:)/i;

export function digestLog(rawText, { maxErrors = 25, tailLines = 15 } = {}) {
  const lines = String(rawText ?? "").split(/\r?\n/);
  const seenErrors = new Set();
  const errorLines = [];
  const summaryLines = [];

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;

    const isSummary = SUMMARY_LINE_RE.test(trimmed);
    if (isSummary && summaryLines.length < 20) {
      summaryLines.push(trimmed.slice(0, 240));
    }

    if (!isSummary && ERROR_LINE_RE.test(trimmed)) {
      const normalized = trimmed.replace(/\d+ms|\d{2}:\d{2}:\d{2}/g, "<t>").slice(0, 240);
      if (!seenErrors.has(normalized)) {
        seenErrors.add(normalized);
        if (errorLines.length < maxErrors) {
          errorLines.push(`L${i + 1}: ${trimmed.slice(0, 240)}`);
        }
      }
    }
  }

  const nonEmpty = lines.filter((l) => l.trim().length > 0);
  const tail = nonEmpty.slice(-tailLines).map((l) => l.slice(0, 240));

  return {
    totalLines: lines.length,
    uniqueErrors: seenErrors.size,
    summaryLines,
    errorLines,
    tail,
  };
}

function formatDigest(d) {
  const out = [`LOG DIGEST: ${d.totalLines} lines scanned, ${d.uniqueErrors} unique error/failure line(s).`];
  if (d.summaryLines.length > 0) {
    out.push("SUMMARY:");
    for (const s of d.summaryLines) out.push(`  ${s}`);
  }
  if (d.errorLines.length > 0) {
    out.push("ERRORS (deduplicated):");
    for (const e of d.errorLines) out.push(`  ${e}`);
  }
  if (d.tail.length > 0 && d.errorLines.length === 0) {
    out.push("TAIL:");
    for (const t of d.tail) out.push(`  ${t}`);
  }
  return out.join("\n");
}

function main(argv = process.argv.slice(2)) {
  const getNum = (flag, fallback) => {
    const i = argv.indexOf(flag);
    const n = i !== -1 ? Number(argv[i + 1]) : fallback;
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  };
  const maxErrors = getNum("--max-errors", 25);
  const tailLines = getNum("--tail", 15);
  const useStdin = argv.includes("--stdin");
  const fileArg = argv.find((a) => !a.startsWith("-"));

  let content = "";
  if (useStdin || !fileArg) {
    content = readFileSync(0, "utf8");
  } else {
    const abs = resolve(fileArg);
    if (!existsSync(abs)) {
      console.error(`Log file not found: ${abs}`);
      process.exit(1);
    }
    content = readFileSync(abs, "utf8");
  }

  const d = digestLog(content, { maxErrors, tailLines });
  console.log(formatDigest(d));
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  if (process.argv.slice(2).some((a) => a === "--help" || a === "-h")) { console.log("Usage: *   node scripts/log-digest.mjs <log-file> [--max-errors 25] [--tail 15]"); process.exit(0); }
  main();
}
