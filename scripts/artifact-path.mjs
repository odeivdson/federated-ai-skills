#!/usr/bin/env node
/**
 * Deterministic cross-platform output path generator for generated reports/artifacts
 * (Markdown, HTML, JSON, logs) so they stay outside target Git working trees
 * and are locally timestamp-versioned.
 *
 * Default base directory (unless overridden by --dir or FEDERATED_ARTIFACTS_DIR):
 *   - Windows: <SystemDrive>\temp\federated-ai-skills
 *   - Linux/macOS: /tmp/federated-ai-skills
 *
 * Output shape:
 *   <base>\<repo>\<YYYYMMDD-HHMMSS>-<slug>.<ext>
 *
 * Usage:
 *   node scripts/artifact-path.mjs <report-name.ext> [--repo <name>] [--dir <base>] [--mkdir]
 *   node scripts/artifact-path.mjs --list [--repo <name>] [--dir <base>] [--limit <n>]
 *   node scripts/artifact-path.mjs --latest [--repo <name>] [--dir <base>]
 */

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { debugFailOpen } from "./shared-utils.mjs";

function pad(n) {
  return String(n).padStart(2, "0");
}

export function formatUtcTimestamp(date = new Date()) {
  return [
    date.getUTCFullYear(),
    pad(date.getUTCMonth() + 1),
    pad(date.getUTCDate()),
    "-",
    pad(date.getUTCHours()),
    pad(date.getUTCMinutes()),
    pad(date.getUTCSeconds()),
  ].join("");
}

function slugify(value) {
  return String(value ?? "report")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "") || "report";
}

export function detectRepoName(cwd = process.cwd()) {
  try {
    const commonDir = execFileSync("git", ["rev-parse", "--git-common-dir"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    if (commonDir) {
      const absCommon = resolve(cwd, commonDir);
      const base = basename(absCommon);
      if (base === ".git") {
        return basename(dirname(absCommon));
      }
      return base.replace(/\.git$/i, "") || basename(cwd);
    }
  } catch (err) {
    debugFailOpen("artifact-path:catch1", err);
    // Not inside a git repository or git unavailable; fall back to directory name.
  }
  return basename(cwd);
}

function defaultBaseDir() {
  return process.env.FEDERATED_ARTIFACTS_DIR?.trim() ||
    (process.platform === "win32"
      ? join(`${process.env.SystemDrive || "C:"}\\`, "temp", "federated-ai-skills")
      : "/tmp/federated-ai-skills");
}

export function resolveArtifactDir({ repo = detectRepoName(), baseDir = defaultBaseDir() } = {}) {
  return join(baseDir, slugify(repo));
}

export function resolveArtifactPath(
  reportName,
  {
    repo = detectRepoName(),
    baseDir = defaultBaseDir(),
    now = new Date(),
  } = {},
) {
  const safeName = slugify(basename(String(reportName ?? "report.md")));
  const stamp = formatUtcTimestamp(now);
  return join(resolveArtifactDir({ repo, baseDir }), `${stamp}-${safeName}`);
}

export function listArtifacts({ repo = detectRepoName(), baseDir = defaultBaseDir(), limit = 20 } = {}) {
  const dir = resolveArtifactDir({ repo, baseDir });
  if (!existsSync(dir)) return [];

  const entries = [];
  for (const name of readdirSync(dir)) {
    if (name.startsWith("_")) continue;
    const fullPath = join(dir, name);
    let stat;
    try {
      stat = statSync(fullPath);
    } catch (err) {
      debugFailOpen("artifact-path:catch2", err);
      continue;
    }
    if (!stat.isFile()) continue;
    entries.push({
      path: fullPath,
      name,
      size: stat.size,
      mtimeMs: stat.mtimeMs,
      mtimeIso: stat.mtime.toISOString(),
    });
  }

  entries.sort((a, b) => b.mtimeMs - a.mtimeMs || b.name.localeCompare(a.name));
  return entries.slice(0, Math.max(0, limit)).map(({ mtimeMs: _mtimeMs, ...rest }) => rest);
}

function main(argv = process.argv.slice(2)) {
  const getArg = (flag) => {
    const i = argv.indexOf(flag);
    return i !== -1 ? argv[i + 1] : undefined;
  };
  const shouldMkdir = argv.includes("--mkdir");
  const isList = argv.includes("--list");
  const isLatest = argv.includes("--latest");
  const repo = getArg("--repo");
  const baseDir = getArg("--dir");
  const limitRaw = getArg("--limit");
  const limit = limitRaw !== undefined ? Number.parseInt(limitRaw, 10) || 20 : 20;

  if (isList || isLatest) {
    const dir = resolveArtifactDir({
      ...(repo ? { repo } : {}),
      ...(baseDir ? { baseDir } : {}),
    });
    const items = listArtifacts({
      ...(repo ? { repo } : {}),
      ...(baseDir ? { baseDir } : {}),
      limit: isLatest ? 1 : limit,
    });
    if (items.length === 0) {
      if (isLatest) {
        console.error(`No reports found in ${dir}`);
        process.exit(1);
      }
      console.log(`No reports found in ${dir}`);
      return;
    }
    for (const item of items) {
      console.log(item.path);
    }
    return;
  }

  const positional = argv.find((a, i) => !a.startsWith("-") && !["--repo", "--dir", "--limit"].includes(argv[i - 1]));

  if (!positional) {
    console.error("Usage: node scripts/artifact-path.mjs <report-name.ext> [--repo <name>] [--dir <base>] [--mkdir] | --list [--limit <n>] | --latest");
    process.exit(1);
  }

  const outPath = resolveArtifactPath(positional, {
    ...(repo ? { repo } : {}),
    ...(baseDir ? { baseDir } : {}),
  });
  if (shouldMkdir) {
    mkdirSync(resolve(outPath, ".."), { recursive: true });
  }
  console.log(outPath);
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  if (process.argv.slice(2).some((a) => a === "--help" || a === "-h")) { console.log("Usage: *   node scripts/artifact-path.mjs <report-name.ext> [--repo <name>] [--dir <base>] [--mkdir]"); process.exit(0); }
  main();
}
