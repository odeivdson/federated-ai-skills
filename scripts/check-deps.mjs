#!/usr/bin/env node
/**
 * Zero-dependency dependency manifest & drift checker.
 *
 * Scans package.json, *.csproj, and pom.xml across one or more repositories to flag
 * wildcard/floating versions (*, latest) and version drift for shared packages across services.
 *
 * Usage:
 *   node scripts/check-deps.mjs --repo <dir> [--repo <dir2> ...] [--json] [--summary]
 *   node scripts/check-deps.mjs [dir...] [--json] [--summary]
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { debugFailOpen } from "./shared-utils.mjs";

const IGNORE_DIRS = new Set(["node_modules", ".git", "bin", "obj", "dist", "coverage"]);

export function parsePackageJsonDeps(content, source) {
  const deps = [];
  let pkg;
  try {
    pkg = JSON.parse(content);
  } catch (err) {
    debugFailOpen("check-deps:catch1", err);
    return deps;
  }
  for (const section of ["dependencies", "devDependencies", "peerDependencies"]) {
    const map = pkg?.[section];
    if (!map || typeof map !== "object") continue;
    for (const [name, version] of Object.entries(map)) {
      deps.push({ ecosystem: "npm", name, version: String(version), source });
    }
  }
  return deps;
}

export function parseCsprojDeps(content, source) {
  const deps = [];
  const re = /<PackageReference\s+[^>]*Include="([^"]+)"[^>]*Version="([^"]+)"/gi;
  let m;
  while ((m = re.exec(content)) !== null) {
    deps.push({ ecosystem: "nuget", name: m[1], version: m[2], source });
  }
  return deps;
}

export function parsePomXmlDeps(content, source) {
  const deps = [];
  const re = /<dependency>([\s\S]*?)<\/dependency>/gi;
  let m;
  while ((m = re.exec(content)) !== null) {
    const g = m[1].match(/<groupId>([^<]+)<\/groupId>/i)?.[1]?.trim();
    const a = m[1].match(/<artifactId>([^<]+)<\/artifactId>/i)?.[1]?.trim();
    const v = m[1].match(/<version>([^<]+)<\/version>/i)?.[1]?.trim();
    if (g && a && v) deps.push({ ecosystem: "maven", name: `${g}:${a}`, version: v, source });
  }
  return deps;
}

function normalizeVer(v) {
  return String(v || "").replace(/^[\^~>=<\s]+/, "").trim();
}

export function analyzeDependencyDrift(deps = []) {
  const floating = [];
  const byPkg = new Map();

  for (const d of deps) {
    const v = d.version.trim();
    if (v === "*" || /^latest$/i.test(v) || v.endsWith(".*")) {
      floating.push(d);
    }
    const key = `${d.ecosystem}:${d.name}`;
    if (!byPkg.has(key)) byPkg.set(key, []);
    byPkg.get(key).push({ version: normalizeVer(v), raw: v, source: d.source });
  }

  const drifts = [];
  for (const [key, entries] of byPkg) {
    const distinct = [...new Set(entries.map((e) => e.version).filter(Boolean))];
    if (distinct.length > 1) {
      drifts.push({
        package: key,
        versions: distinct.sort(),
        occurrences: entries,
      });
    }
  }

  return {
    totalDeps: deps.length,
    floatingCount: floating.length,
    driftCount: drifts.length,
    floating,
    drifts,
  };
}

function walkManifests(dir, rootLabel, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (IGNORE_DIRS.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      walkManifests(full, rootLabel, out);
      continue;
    }
    const rel = `${rootLabel}/${relative(dir, full).replaceAll("\\", "/")}`;
    if (entry.name === "package.json") {
      out.push(...parsePackageJsonDeps(readFileSync(full, "utf8"), rel));
    } else if (entry.name.endsWith(".csproj")) {
      out.push(...parseCsprojDeps(readFileSync(full, "utf8"), rel));
    } else if (entry.name === "pom.xml") {
      out.push(...parsePomXmlDeps(readFileSync(full, "utf8"), rel));
    }
  }
  return out;
}

export function checkDeps(repoDirs) {
  const all = [];
  for (const d of repoDirs) {
    const abs = resolve(d);
    const label = abs.split(/[\\/]/).pop() || d;
    walkManifests(abs, label, all);
  }
  return analyzeDependencyDrift(all);
}

function formatSummary(res) {
  const lines = [
    "# Dependency Drift & Pinning Check",
    `- **Total references:** ${res.totalDeps} | **Floating versions:** ${res.floatingCount} | **Cross-service drifts:** ${res.driftCount}`,
  ];
  if (res.floating.length > 0) {
    lines.push("", "## Floating / Unpinned Versions");
    for (const f of res.floating.slice(0, 30)) {
      lines.push(`- \`${f.ecosystem}:${f.name}\` = \`${f.version}\` (\`${f.source}\`)`);
    }
  }
  if (res.drifts.length > 0) {
    lines.push("", "## Version Drift", "| Package | Versions |", "| :--- | :--- |");
    for (const d of res.drifts.slice(0, 40)) {
      lines.push(`| \`${d.package}\` | ${d.versions.map((v) => `\`${v}\``).join(", ")} |`);
    }
  }
  if (res.floatingCount === 0 && res.driftCount === 0) {
    lines.push("- No floating versions or cross-service drifts detected.");
  }
  return lines.join("\n");
}

function main(argv = process.argv.slice(2)) {
  const asJson = argv.includes("--json");
  const repos = [];
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--repo" && argv[i + 1]) {
      repos.push(argv[i + 1]);
      i += 1;
    } else if (!argv[i].startsWith("--")) {
      repos.push(argv[i]);
    }
  }
  const res = checkDeps(repos.length > 0 ? repos : ["."]);
  console.log(asJson ? JSON.stringify(res, null, 2) : formatSummary(res));
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  const self = resolve(fileURLToPath(import.meta.url));
  const arg = resolve(process.argv[1]);
  return process.platform === "win32" ? self.toLowerCase() === arg.toLowerCase() : self === arg;
})();
if (isMain) {
  if (process.argv.slice(2).some((a) => a === "--help" || a === "-h")) { console.log("Usage: *   node scripts/check-deps.mjs --repo <dir> [--repo <dir2> ...] [--json] [--summary]"); process.exit(0); }
  main();
}
