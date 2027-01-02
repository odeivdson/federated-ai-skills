#!/usr/bin/env node
/**
 * Zero-dependency God-Class / oversized-module hotspot scanner.
 *
 * Scans source files (C#, VB.NET/VB6, TS/JS, Java, Python, Go) for oversized files (>500 lines),
 * constructor dependency fan-in, method count, and long methods — without reading 2k-line files into context.
 *
 * Usage:
 *   node scripts/scan-god-classes.mjs [dir] [--min-lines 400] [--top 20] [--json] [--summary]
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const CODE_EXTS = new Set([".cs", ".vb", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".java", ".kt", ".kts", ".scala", ".py", ".go", ".rs", ".rb", ".php", ".swift", ".dart", ".c", ".cpp", ".cc"]);
const IGNORE_DIRS = new Set(["node_modules", ".git", "bin", "obj", "dist", "build", "coverage", ".vs", "vendor"]);

export function analyzeSourceHotspot(content, filePath, { minLines = 400 } = {}) {
  const lines = String(content || "").split(/\r?\n/);
  const lineCount = lines.length;
  if (lineCount < minLines) return null;

  const classMatches = content.match(/\b(?:class|interface|struct|record)\s+[A-Za-z_]\w*/g) || [];
  const methodMatches =
    content.match(/(?:^\s*(?:public|private|protected|internal|async|def|func)\b[^\n{;]{0,120}\([^)]*\))/gm) || [];

  // Approximate constructor dependency count (C#/TS/Java)
  let maxCtorDeps = 0;
  const ctorRe = /\b(?:constructor|[A-Z][A-Za-z0-9_]*)\s*\(([^)]{0,800})\)/g;
  let m;
  while ((m = ctorRe.exec(content)) !== null) {
    const params = m[1].trim();
    if (!params) continue;
    const count = params.split(",").filter((p) => p.trim().length > 0).length;
    if (count > maxCtorDeps) maxCtorDeps = count;
  }

  return {
    file: filePath,
    lines: lineCount,
    classes: classMatches.length,
    methods: methodMatches.length,
    maxCtorDeps,
    risk: lineCount >= 1000 ? "HIGH" : lineCount >= 700 ? "MEDIUM" : "LOW",
  };
}

function collectCodeFiles(dir, out = []) {
  if (!existsSync(dir)) return out;
  const st = statSync(dir);
  if (st.isFile()) {
    if (CODE_EXTS.has(extname(dir).toLowerCase())) out.push(dir);
    return out;
  }
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (IGNORE_DIRS.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) collectCodeFiles(full, out);
    else if (CODE_EXTS.has(extname(entry.name).toLowerCase())) out.push(full);
  }
  return out;
}

export function scanGodClasses(rootDir, { minLines = 400, top = 20 } = {}) {
  const absRoot = resolve(rootDir);
  const files = collectCodeFiles(absRoot);
  const hotspots = [];
  for (const f of files) {
    const rel = relative(absRoot, f).replaceAll("\\", "/") || f;
    const hit = analyzeSourceHotspot(readFileSync(f, "utf8"), rel, { minLines });
    if (hit) hotspots.push(hit);
  }
  hotspots.sort((a, b) => b.lines - a.lines);
  return {
    filesScanned: files.length,
    minLines,
    hotspotCount: hotspots.length,
    hotspots: hotspots.slice(0, top),
  };
}

function getNumFlag(args, flag, fallback) {
  const i = args.indexOf(flag);
  const n = i !== -1 ? Number(args[i + 1]) : NaN;
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function formatSummary(res) {
  const lines = [
    `# God-Class Hotspot Scan`,
    `- **Files scanned:** ${res.filesScanned} | **Hotspots (>=${res.minLines} lines):** ${res.hotspotCount}`,
  ];
  if (res.hotspots.length === 0) {
    lines.push("- No oversized source files detected.");
    return lines.join("\n");
  }
  lines.push("", "| Risk | Lines | Classes | Methods | Max Params | File |", "| :--- | :---: | :---: | :---: | :---: | :--- |");
  for (const h of res.hotspots) {
    lines.push(`| ${h.risk} | ${h.lines} | ${h.classes} | ${h.methods} | ${h.maxCtorDeps} | \`${h.file}\` |`);
  }
  return lines.join("\n");
}

function main(argv = process.argv.slice(2)) {
  const asJson = argv.includes("--json");
  const minLines = getNumFlag(argv, "--min-lines", 400);
  const top = getNumFlag(argv, "--top", 20);
  const dir = argv.find((a) => !a.startsWith("--") && String(minLines) !== a && String(top) !== a) || ".";
  const res = scanGodClasses(dir, { minLines, top });
  console.log(asJson ? JSON.stringify(res, null, 2) : formatSummary(res));
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  const self = resolve(fileURLToPath(import.meta.url));
  const arg = resolve(process.argv[1]);
  return process.platform === "win32" ? self.toLowerCase() === arg.toLowerCase() : self === arg;
})();
if (isMain) {
  if (process.argv.slice(2).some((a) => a === "--help" || a === "-h")) { console.log("Usage: *   node scripts/scan-god-classes.mjs [dir] [--min-lines 400] [--top 20] [--json] [--summary]"); process.exit(0); }
  main();
}
