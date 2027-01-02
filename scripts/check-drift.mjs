#!/usr/bin/env node
/**
 * Deterministic entropy/drift audit ("autoDream" without LLM).
 * Checks version parity, catalog integrity, duplicate entries, and MCP profile alignment.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");

export function runDriftAudit(rootDir = ROOT) {
  const start = Date.now();
  const errors = [];
  const warnings = [];

  const catalogPath = resolve(rootDir, "catalog.json");
  const pkgPath = resolve(rootDir, "package.json");
  const profilesPath = resolve(rootDir, "schemas", "mcp-profiles.json");

  let catalog = null;
  if (!existsSync(catalogPath)) {
    errors.push("Missing catalog.json");
  } else {
    catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
  }

  if (catalog && existsSync(pkgPath)) {
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
    if (pkg.version !== catalog.catalogVersion) {
      errors.push(`Version drift: package.json (${pkg.version}) != catalog.json (${catalog.catalogVersion})`);
    }
  }

  if (catalog) {
    for (const bucket of ["skills", "agents"]) {
      const items = Array.isArray(catalog[bucket]) ? catalog[bucket] : [];
      const seen = new Set();
      for (const item of items) {
        if (!item?.name) continue;
        if (seen.has(item.name)) {
          errors.push(`Duplicate ${bucket} entry in catalog.json: ${item.name}`);
        }
        seen.add(item.name);
        if (item.path && !existsSync(resolve(rootDir, item.path))) {
          errors.push(`Missing ${bucket} file referenced in catalog.json: ${item.path}`);
        }
      }
    }
  }

  if (existsSync(profilesPath)) {
    const profiles = JSON.parse(readFileSync(profilesPath, "utf8"));
    const allServers = new Set();
    for (const [profileName, servers] of Object.entries(profiles.profiles ?? {})) {
      if (!Array.isArray(servers)) {
        errors.push(`MCP profile '${profileName}' must be an array.`);
        continue;
      }
      for (const srv of servers) {
        allServers.add(srv);
        const pkgDir = resolve(rootDir, "mcps", "packages", srv);
        if (!existsSync(pkgDir)) {
          warnings.push(`MCP profile '${profileName}' references missing package dir: mcps/packages/${srv}`);
        }
      }
    }
    for (const srv of Object.keys(profiles.requiredEnvByServer ?? {})) {
      if (!allServers.has(srv)) {
        warnings.push(`requiredEnvByServer entry '${srv}' is not referenced in any MCP profile.`);
      }
    }
  }

  const scriptsDir = resolve(rootDir, "scripts");
  const scriptsReadmePath = resolve(scriptsDir, "README.md");
  if (existsSync(scriptsDir) && existsSync(scriptsReadmePath)) {
    const readmeContent = readFileSync(scriptsReadmePath, "utf8");
    for (const file of readdirSync(scriptsDir)) {
      if (!file.endsWith(".mjs") || file.endsWith(".test.mjs") || file.includes("fixtures")) continue;
      if (!readmeContent.includes(file)) {
        warnings.push(`Unindexed production script missing from scripts/README.md: ${file}`);
      }
    }
  }

  const durationMs = Date.now() - start;
  return {
    ok: errors.length === 0,
    warnings,
    errors,
    durationMs,
    exitCode: errors.length === 0 ? 0 : 1,
  };
}

function main(argv = process.argv.slice(2)) {
  const asJson = argv.includes("--json");
  const result = runDriftAudit(ROOT);
  if (asJson) {
    console.log(JSON.stringify(result, null, 2));
  } else if (result.ok) {
    console.log(`DRIFT AUDIT PASSED: 0 errors, ${result.warnings.length} warning(s) (${result.durationMs}ms).`);
    for (const w of result.warnings) console.warn(`  [WARN] ${w}`);
  } else {
    console.error(`DRIFT AUDIT FAILED: ${result.errors.length} error(s), ${result.warnings.length} warning(s):`);
    for (const e of result.errors) console.error(`  [ERROR] ${e}`);
    for (const w of result.warnings) console.warn(`  [WARN] ${w}`);
  }
  process.exit(result.exitCode);
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  const self = resolve(fileURLToPath(import.meta.url));
  const arg = resolve(process.argv[1]);
  return process.platform === "win32" ? self.toLowerCase() === arg.toLowerCase() : self === arg;
})();
if (isMain) {
  if (process.argv.slice(2).some((a) => a === "--help" || a === "-h")) { console.log("Usage: node scripts/check-drift.mjs [options]"); process.exit(0); }
  main();
}
