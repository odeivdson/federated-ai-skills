#!/usr/bin/env node
/**
 * Zero-dependency deterministic Spec Drift Check.
 * Compares the "In Scope" file list of an approved implementation plan
 * against `git diff --name-only` (or an explicit --changed list) with zero LLM tokens.
 *
 * Usage:
 *   node scripts/spec-drift.mjs --spec <plan.md> [--repo <dir>] [--base <git-ref>] [--changed a,b] [--strict] [--json]
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { debugFailOpen } from "./shared-utils.mjs";

const PLACEHOLDER_RE = /^<[^>]+>$/;
const TABLE_SEP_RE = /^\s*:?-+:?\s*$/;

export function normalizeRepoPath(raw) {
  return String(raw || "")
    .trim()
    .replaceAll("\\", "/")
    .replace(/^\.\//, "")
    .replace(/\/+/g, "/");
}

/**
 * Extract target file paths from the `### In Scope` markdown table.
 */
export function parseInScopeFiles(specMarkdown) {
  const lines = String(specMarkdown || "").split(/\r?\n/);
  let inSection = false;
  const files = [];
  const seen = new Set();

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^#{2,4}\s+In\s+Scope\b/i.test(trimmed)) {
      inSection = true;
      continue;
    }
    if (inSection && /^#{1,4}\s+/.test(trimmed)) {
      break;
    }
    if (!inSection || !trimmed.startsWith("|")) {
      continue;
    }

    const cells = trimmed
      .split("|")
      .slice(1, -1)
      .map((c) => c.trim());
    if (cells.length === 0) continue;

    const firstCell = cells[0];
    if (TABLE_SEP_RE.test(firstCell)) continue;
    if (/^file\b/i.test(firstCell)) continue;

    const backtickMatch = firstCell.match(/`([^`]+)`/);
    const candidate = (backtickMatch ? backtickMatch[1] : firstCell).trim();
    if (!candidate || PLACEHOLDER_RE.test(candidate)) continue;
    if (/<[^>]+>/.test(candidate)) continue;

    const normalized = normalizeRepoPath(candidate);
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      files.push(normalized);
    }
  }

  return files;
}

/**
 * Compare approved In Scope paths with actually changed files.
 */
export function diffSpecScope({ inScope = [], changedFiles = [] } = {}) {
  const normInScope = [...new Set(inScope.map(normalizeRepoPath).filter(Boolean))];
  const normChanged = [...new Set(changedFiles.map(normalizeRepoPath).filter(Boolean))];
  const scopeSet = new Set(normInScope);
  const changedSet = new Set(normChanged);

  const extraFiles = normChanged.filter((f) => !scopeSet.has(f));
  const missingFiles = normInScope.filter((f) => !changedSet.has(f));

  return {
    inScope: normInScope,
    changedFiles: normChanged,
    extraFiles,
    missingFiles,
    drifted: extraFiles.length > 0,
  };
}

function readGitChangedFiles(repoDir, baseRef = null) {
  if (baseRef && String(baseRef).startsWith("-")) {
    throw new Error(`Invalid --base ref (cannot start with '-'): ${baseRef}`);
  }
  const args = baseRef
    ? ["diff", "--name-only", baseRef]
    : ["diff", "--name-only", "HEAD"];
  let tracked = [];
  try {
    const out = execFileSync("git", args, {
      cwd: repoDir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 5000,
    });
    tracked = out
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
  } catch (err) {
    debugFailOpen("spec-drift:catch1", err);
    if (!baseRef) {
      const out = execFileSync("git", ["diff", "--name-only"], {
        cwd: repoDir,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 5000,
      });
      tracked = out
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
    } else {
      throw new Error(`Failed to run git diff --name-only ${baseRef}`);
    }
  }

  if (baseRef) {
    return tracked;
  }

  let untracked = [];
  try {
    const out = execFileSync("git", ["ls-files", "--others", "--exclude-standard"], {
      cwd: repoDir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 5000,
    });
    untracked = out
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
  } catch (err) {
    debugFailOpen("spec-drift:catch2", err);
    untracked = [];
  }

  return [...new Set([...tracked, ...untracked])];
}

export function checkSpecDrift({
  specPath,
  repo = ".",
  base = null,
  changedFiles = null,
  strict = false,
} = {}) {
  const start = Date.now();
  const warnings = [];
  const errors = [];

  if (!specPath) {
    errors.push("Missing required --spec <path> argument.");
    return {
      ok: false,
      warnings,
      errors,
      durationMs: Date.now() - start,
      exitCode: 1,
      specPath: null,
      drifted: false,
      inScope: [],
      changedFiles: [],
      extraFiles: [],
      missingFiles: [],
    };
  }

  const absSpec = resolve(specPath);
  if (!existsSync(absSpec)) {
    errors.push(`Spec file not found: ${absSpec}`);
    return {
      ok: false,
      warnings,
      errors,
      durationMs: Date.now() - start,
      exitCode: 1,
      specPath: absSpec,
      drifted: false,
      inScope: [],
      changedFiles: [],
      extraFiles: [],
      missingFiles: [],
    };
  }

  const markdown = readFileSync(absSpec, "utf8");
  const inScope = parseInScopeFiles(markdown);
  if (inScope.length === 0) {
    warnings.push("No files parsed from 'In Scope' table in spec.");
  }

  let actualChanged;
  if (Array.isArray(changedFiles)) {
    actualChanged = changedFiles;
  } else {
    try {
      actualChanged = readGitChangedFiles(resolve(repo), base);
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
      return {
        ok: false,
        warnings,
        errors,
        durationMs: Date.now() - start,
        exitCode: 1,
        specPath: absSpec,
        drifted: false,
        inScope,
        changedFiles: [],
        extraFiles: [],
        missingFiles: [],
      };
    }
  }

  const diff = diffSpecScope({ inScope, changedFiles: actualChanged });
  if (diff.drifted) {
    warnings.push(
      `Spec drift detected: ${diff.extraFiles.length} file(s) changed outside approved 'In Scope'.`,
    );
  }

  const exitCode = errors.length > 0 || (strict && diff.drifted) ? 1 : 0;
  return {
    ok: errors.length === 0,
    warnings,
    errors,
    durationMs: Date.now() - start,
    exitCode,
    specPath: absSpec,
    ...diff,
  };
}

function formatText(res) {
  const lines = [
    `# Spec Drift Check — ${res.drifted ? "DRIFT DETECTED" : "IN SCOPE"} (${res.durationMs}ms)`,
    `- **Spec:** ${res.specPath ?? "N/A"}`,
    `- **Approved In Scope:** ${res.inScope.length} | **Changed:** ${res.changedFiles.length}`,
  ];
  if (res.extraFiles.length > 0) {
    lines.push("", `## Extra Files (outside approved In Scope: ${res.extraFiles.length})`);
    for (const f of res.extraFiles) lines.push(`- ${f}`);
  }
  if (res.missingFiles.length > 0) {
    lines.push("", `## Not Yet Modified (from In Scope: ${res.missingFiles.length})`);
    for (const f of res.missingFiles) lines.push(`- ${f}`);
  }
  for (const w of res.warnings) lines.push(`- [WARN] ${w}`);
  for (const e of res.errors) lines.push(`- [ERROR] ${e}`);
  return lines.join("\n");
}

function getFlag(args, flag) {
  const idx = args.indexOf(flag);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : null;
}

function main(argv = process.argv.slice(2)) {
  const specPath = getFlag(argv, "--spec");
  const repo = getFlag(argv, "--repo") ?? ".";
  const base = getFlag(argv, "--base");
  const strict = argv.includes("--strict");
  const changedArg = getFlag(argv, "--changed");
  const changedFiles = changedArg
    ? changedArg.split(",").map((s) => s.trim()).filter(Boolean)
    : null;
  const asJson = argv.includes("--json");

  const res = checkSpecDrift({ specPath, repo, base, changedFiles, strict });
  if (asJson) {
    console.log(JSON.stringify(res, null, 2));
  } else {
    console.log(formatText(res));
  }
  return res.exitCode;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.slice(2).some((a) => a === "--help" || a === "-h")) { console.log("Usage: *   node scripts/spec-drift.mjs --spec <plan.md> [--repo <dir>] [--base <git-ref>] [--changed a,b] [--strict] [--json]"); process.exit(0); }
  process.exit(main());
}
