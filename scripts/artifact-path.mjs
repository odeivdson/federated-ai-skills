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
 *   <base>\<repo>\<YYYY-MM-DD-HHMMSS>-<slug>.<ext>
 *
 * Usage:
 *   node scripts/artifact-path.mjs <report-name.ext> [--repo <name>] [--dir <base>] [--mkdir]
 */

import { mkdirSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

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

export function resolveArtifactPath(
  reportName,
  {
    repo = basename(process.cwd()),
    baseDir = process.env.FEDERATED_ARTIFACTS_DIR?.trim() ||
      (process.platform === "win32"
        ? join(`${process.env.SystemDrive || "C:"}\\`, "temp", "federated-ai-skills")
        : "/tmp/federated-ai-skills"),
    now = new Date(),
  } = {},
) {
  const safeRepo = slugify(repo);
  const safeName = slugify(basename(String(reportName ?? "report.md")));
  const stamp = formatUtcTimestamp(now);
  return join(baseDir, safeRepo, `${stamp}-${safeName}`);
}

function main(argv = process.argv.slice(2)) {
  const getArg = (flag) => {
    const i = argv.indexOf(flag);
    return i !== -1 ? argv[i + 1] : undefined;
  };
  const shouldMkdir = argv.includes("--mkdir");
  const repo = getArg("--repo");
  const baseDir = getArg("--dir");
  const positional = argv.find((a, i) => !a.startsWith("-") && !["--repo", "--dir"].includes(argv[i - 1]));

  if (!positional) {
    console.error("Usage: node scripts/artifact-path.mjs <report-name.ext> [--repo <name>] [--dir <base>] [--mkdir]");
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
if (isMain) main();
