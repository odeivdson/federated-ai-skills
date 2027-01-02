#!/usr/bin/env node
/**
 * Sync catalog.json artifact versions (skills, agents, mcps) from source files.
 * Usage: node scripts/sync-catalog.mjs [--check | --write]
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CATALOG_PATH, findSkillAndAgentFiles, parseFrontmatter, ROOT } from "./validate-repo.mjs";

function bumpPatch(version) {
  const parts = String(version ?? "1.0.0").split(".").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return version;
  return `${parts[0]}.${parts[1]}.${parts[2] + 1}`;
}

export function syncCatalog({ root = ROOT, catalogPath = CATALOG_PATH, write = false, bump = false } = {}) {
  const catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
  const artifactMap = new Map();

  for (const { path } of findSkillAndAgentFiles(root)) {
    const rel = relative(root, path).replaceAll("\\", "/");
    const { fm } = parseFrontmatter(readFileSync(path, "utf8"));
    artifactMap.set(rel, { version: fm.version, status: fm.status });
  }

  const updates = [];
  for (const section of ["skills", "agents"]) {
    for (const entry of catalog[section] ?? []) {
      const meta = artifactMap.get(entry.path);
      if (meta && (entry.version !== meta.version || entry.status !== meta.status)) {
        updates.push({ section, name: entry.name, from: entry.version, to: meta.version });
        entry.version = meta.version;
        entry.status = meta.status;
      }
    }
  }

  for (const entry of catalog.mcps ?? []) {
    const pkgPath = resolve(root, entry.path, "package.json");
    if (!existsSync(pkgPath)) continue;
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
    if (pkg.version && entry.version !== pkg.version) {
      updates.push({ section: "mcps", name: entry.name, from: entry.version, to: pkg.version });
      entry.version = pkg.version;
    }
  }

  let nextCatalogVersion = catalog.catalogVersion;
  if (write && updates.length > 0) {
    if (bump && catalog.catalogVersion) {
      nextCatalogVersion = bumpPatch(catalog.catalogVersion);
      catalog.catalogVersion = nextCatalogVersion;
    }
    writeFileSync(catalogPath, `${JSON.stringify(catalog, null, 2)}\n`, "utf8");
  }

  return { inSync: updates.length === 0, updates, catalogVersion: nextCatalogVersion };
}

function main(argv = process.argv.slice(2)) {
  const start = Date.now();
  const asJson = argv.includes("--json");
  const write = argv.includes("--write");
  const bump = argv.includes("--bump");
  const check = argv.includes("--check") || !write;
  const res = syncCatalog({ write, bump });
  const exitCode = res.inSync || write || !check ? 0 : 1;

  if (asJson) {
    const errors = exitCode === 0 ? [] : res.updates.map((u) => `[${u.section}] ${u.name}: ${u.from} -> ${u.to}`);
    console.log(JSON.stringify({ ok: exitCode === 0, warnings: [], errors, durationMs: Date.now() - start, exitCode, ...res }, null, 2));
    return exitCode;
  }

  if (res.inSync) {
    console.log("catalog.json is already in sync.");
    return 0;
  }

  for (const u of res.updates) {
    console.log(`[${u.section}] ${u.name}: ${u.from} -> ${u.to}`);
  }
  if (write) {
    console.log(`Updated ${res.updates.length} entry(ies) in catalog.json.`);
    return 0;
  }
  return check ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.slice(2).some((a) => a === "--help" || a === "-h")) { console.log("Usage: node scripts/sync-catalog.mjs [--check | --write]"); process.exit(0); }
  process.exit(main());
}
