#!/usr/bin/env node
/**
 * Deterministic component version extractor from repository manifests (zero dependencies).
 * Usage: node scripts/extract-versions.mjs [--base origin/main] [--dir .]
 */

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { debugFailOpen } from "./shared-utils.mjs";


export function extractVersionFromContent(filePath, content) {
  const lower = filePath.toLowerCase();
  const base = basename(filePath);

  if (base === "package.json") {
    try {
      const pkg = JSON.parse(content);
      if (pkg.version) return { name: pkg.name || basename(resolve(filePath, "..")), version: String(pkg.version) };
    } catch (err) {
      debugFailOpen("extract-versions:catch1", err);
      return null;
    }
  }

  if (lower.endsWith(".csproj")) {
    const verMatch = content.match(/<(?:Package)?Version>\s*([^<\s]+)\s*<\/(?:Package)?Version>/i);
    if (!verMatch) return null;
    const nameMatch = content.match(/<(?:AssemblyName|PackageId)>\s*([^<\s]+)\s*<\/(?:AssemblyName|PackageId)>/i);
    return {
      name: nameMatch ? nameMatch[1] : base.replace(/\.csproj$/i, ""),
      version: verMatch[1],
    };
  }

  if (base === "Chart.yaml") {
    const nameMatch = content.match(/^name:\s*([^\s#]+)/m);
    const appVerMatch = content.match(/^appVersion:\s*["']?([^"'\s#]+)["']?/m);
    const chartVerMatch = content.match(/^version:\s*["']?([^"'\s#]+)["']?/m);
    const version = appVerMatch?.[1] ?? chartVerMatch?.[1];
    if (version) {
      return { name: nameMatch?.[1] ?? "helm-chart", version };
    }
  }

  if (base === "Dockerfile") {
    const labelMatch = content.match(/LABEL\s+(?:org\.opencontainers\.image\.)?version=["']?([^"'\s]+)["']?/i);
    const argMatch = content.match(/^ARG\s+(?:APP_)?VERSION=["']?([^"'\s]+)["']?/im);
    const version = labelMatch?.[1] ?? argMatch?.[1];
    if (version) {
      return { name: basename(resolve(filePath, "..")) || "container", version };
    }
  }

  if (base === "go.mod") {
    const modMatch = content.match(/^module\s+([^\s]+)/m);
    const goMatch = content.match(/^go\s+([^\s]+)/m);
    if (modMatch && goMatch) {
      return { name: modMatch[1].split("/").pop() ?? modMatch[1], version: `go-${goMatch[1]}` };
    }
  }

  if (base === "pom.xml") {
    const cleaned = content.replace(/<parent>[\s\S]*?<\/parent>/gi, "");
    const verMatch = cleaned.match(/<version>\s*([^<\s]+)\s*<\/version>/i);
    const artifactMatch = cleaned.match(/<artifactId>\s*([^<\s]+)\s*<\/artifactId>/i);
    if (verMatch) {
      return { name: artifactMatch?.[1] ?? "maven-artifact", version: verMatch[1] };
    }
  }

  if (base === "build.gradle" || base === "build.gradle.kts") {
    const verMatch = content.match(/^\s*version\s*=\s*["']([^"']+)["']/m);
    if (verMatch) {
      return { name: basename(resolve(filePath, "..")) || "gradle-project", version: verMatch[1] };
    }
  }

  if (base === "pyproject.toml") {
    const nameMatch = content.match(/^name\s*=\s*["']([^"']+)["']/m);
    const verMatch = content.match(/^version\s*=\s*["']([^"']+)["']/m);
    if (verMatch) {
      return { name: nameMatch?.[1] ?? "python-package", version: verMatch[1] };
    }
  }

  return null;
}

function readGitFile(repoDir, ref, relPath) {
  try {
    return execFileSync("git", ["show", `${ref}:${relPath}`], { cwd: repoDir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch (err) {
    debugFailOpen("extract-versions:catch2", err);
    return null;
  }
}

export function extractChangedVersions(baseRef = "origin/main", repoDir = process.cwd()) {
  const safeBaseRef = String(baseRef ?? "").trim();
  if (!safeBaseRef || safeBaseRef.startsWith("-") || /[\r\n\0]/.test(safeBaseRef)) {
    throw new Error(`Invalid git baseRef: ${baseRef}`);
  }
  let changedFiles;
  try {
    const out = execFileSync("git", ["diff", "--name-only", `${safeBaseRef}...HEAD`], {
      cwd: repoDir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    changedFiles = out
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
  } catch (err) {
    debugFailOpen("extract-versions:catch3", err);
    changedFiles = [];
  }

  const results = [];
  for (const rel of changedFiles) {
    const full = resolve(repoDir, rel);
    if (!existsSync(full)) continue;
    const currentText = readFileSync(full, "utf8");
    const curr = extractVersionFromContent(rel, currentText);
    if (!curr) continue;

    const prevText = readGitFile(repoDir, baseRef, rel);
    const prev = prevText ? extractVersionFromContent(rel, prevText) : null;
    results.push({
      name: curr.name,
      previousVersion: prev?.version ?? null,
      newVersion: curr.version,
      file: rel.replaceAll("\\", "/"),
    });
  }
  return results;
}

function main() {
  const args = process.argv.slice(2);
  const getArg = (flag, fallback) => {
    const i = args.indexOf(flag);
    return i !== -1 && args[i + 1] ? args[i + 1] : fallback;
  };
  const baseRef = getArg("--base", "origin/main");
  const dir = resolve(getArg("--dir", "."));
  const versions = extractChangedVersions(baseRef, dir);
  console.log(JSON.stringify({ baseRef, count: versions.length, components: versions }, null, 2));
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.slice(2).some((a) => a === "--help" || a === "-h")) { console.log("Usage: node scripts/extract-versions.mjs [--base origin/main] [--dir .]"); process.exit(0); }
  process.exit(main());
}
