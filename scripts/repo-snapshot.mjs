#!/usr/bin/env node
/**
 * Compact repository snapshot for onboarding, bootstrap, and hotspot discovery.
 * Zero external dependencies. Replaces 8-12 exploratory ls/read_file calls
 * with a single concise JSON summary.
 *
 * Usage:
 *   node scripts/repo-snapshot.mjs [targetDir] [--hotspot-lines 500] [--top 10]
 */

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { debugFailOpen } from "./shared-utils.mjs";

const IGNORE_DIRS = new Set([".git", "node_modules", "dist", "bin", "obj", "coverage", ".venv", "__pycache__"]);
const SOURCE_EXTS = new Set([".cs", ".vb", ".frm", ".bas", ".cls", ".ctl", ".dsr", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".py", ".java", ".kt", ".kts", ".scala", ".go", ".rs", ".rb", ".php", ".swift", ".dart", ".c", ".cpp", ".cc", ".h", ".hpp"]);
const MANIFEST_NAMES = new Set(["package.json", "pom.xml", "build.gradle", "build.gradle.kts", "go.mod", "pyproject.toml", "requirements.txt", "setup.py", "Cargo.toml", "composer.json", "Gemfile", "pubspec.yaml", "Package.swift", "CMakeLists.txt", "Makefile", "Dockerfile", "Chart.yaml"]);

function walk(dir, { hotspotLines, files, manifests, hotspots }) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (IGNORE_DIRS.has(entry.name)) continue;
      walk(full, { hotspotLines, files, manifests, hotspots });
      continue;
    }
    if (!entry.isFile()) continue;
    files.push(full);
    const lowerName = entry.name.toLowerCase();
    if (
      MANIFEST_NAMES.has(entry.name) ||
      lowerName.endsWith(".csproj") ||
      lowerName.endsWith(".vbproj") ||
      lowerName.endsWith(".sln") ||
      lowerName.endsWith(".vbp") ||
      lowerName.endsWith(".vbg")
    ) {
      manifests.push(full);
    }
    if (SOURCE_EXTS.has(extname(entry.name).toLowerCase())) {
      const lineCount = readFileSync(full, "utf8").split(/\r?\n/).length;
      if (lineCount >= hotspotLines) {
        hotspots.push({ file: full, lines: lineCount });
      }
    }
  }
}

export function buildRepoSnapshot(targetDir = ".", { hotspotLines = 500, top = 10 } = {}) {
  const root = resolve(targetDir);
  if (!existsSync(root)) throw new Error(`Target directory not found: ${root}`);

  const files = [];
  const manifests = [];
  const hotspots = [];
  walk(root, { hotspotLines, files, manifests, hotspots });

  const rel = (p) => relative(root, p).replaceAll("\\", "/");
  const workflowsDir = join(root, ".github", "workflows");
  const ciWorkflows = existsSync(workflowsDir)
    ? readdirSync(workflowsDir).filter((f) => /\.ya?ml$/i.test(f))
    : [];

  let packageScripts = {};
  const pkgJson = join(root, "package.json");
  if (existsSync(pkgJson)) {
    try {
      packageScripts = JSON.parse(readFileSync(pkgJson, "utf8")).scripts ?? {};
    } catch (err) {
      debugFailOpen("repo-snapshot:catch1", err);
      packageScripts = {};
    }
  }

  let defaultBranch = null;
  try {
    const out = execFileSync("git", ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    if (out) defaultBranch = out.replace(/^origin\//, "");
  } catch (err) {
    debugFailOpen("repo-snapshot:defaultBranch", err);
    defaultBranch = null;
  }

  return {
    root,
    defaultBranch,
    totalFiles: files.length,
    manifests: manifests.map(rel).sort(),
    packageScripts,
    ciWorkflows,
    conventions: {
      agentsMd: existsSync(join(root, "AGENTS.md")),
      aiContextYaml: existsSync(join(root, ".ai", "context.yaml")),
      activeStoryMd: existsSync(join(root, ".ai", "active-story.md")),
      editorconfig: existsSync(join(root, ".editorconfig")),
      gitattributes: existsSync(join(root, ".gitattributes")),
      contractsDir: existsSync(join(root, "contracts")),
      adrDir: existsSync(join(root, "docs", "adr")),
    },
    hotspots: hotspots
      .sort((a, b) => b.lines - a.lines)
      .slice(0, top)
      .map((h) => ({ file: rel(h.file), lines: h.lines })),
  };
}

function main(argv = process.argv.slice(2)) {
  const getNum = (flag, fallback) => {
    const i = argv.indexOf(flag);
    const n = i !== -1 ? Number(argv[i + 1]) : fallback;
    return Number.isFinite(n) && n > 0 ? n : fallback;
  };
  const target = argv.find((a) => !a.startsWith("-")) ?? ".";
  const hotspotLines = getNum("--hotspot-lines", 500);
  const top = getNum("--top", 10);
  console.log(JSON.stringify(buildRepoSnapshot(target, { hotspotLines, top }), null, 2));
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main();
