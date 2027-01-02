/**
 * Install parity and MCP registration checks extracted from scripts/doctor.mjs
 * (zero external dependencies).
 */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { debugFailOpen } from "./shared-utils.mjs";


const DEFAULT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export function hashNormalizedFile(filePath) {
  if (!existsSync(filePath)) return null;
  try {
    const normalized = readFileSync(filePath, "utf8").replace(/\r\n/g, "\n");
    return createHash("sha256").update(normalized).digest("hex").slice(0, 12);
  } catch (err) {
    debugFailOpen("doctor-checks:18", err);
    return null;
  }
}

export function readInstalledCatalogVersion(installDir) {
  for (const name of ["federated-catalog.json", "catalog.json", ".federated-ai-skills-manifest.json"]) {
    const candidate = join(installDir, name);
    if (!existsSync(candidate)) continue;
    try {
      const parsed = JSON.parse(readFileSync(candidate, "utf8"));
      if (typeof parsed?.catalogVersion === "string" && parsed.catalogVersion.trim()) {
        return parsed.catalogVersion.trim();
      }
    } catch (err) {
      debugFailOpen("doctor-checks:32", err);
      // Ignore malformed candidate and continue fallback chain.
    }
  }
  return null;
}

export function checkInstallParity({ homeDir = homedir() } = {}) {
  const surfaces = [
    { id: "universal", dir: join(homeDir, ".agents") },
    { id: "copilot", dir: join(homeDir, ".copilot") },
    { id: "antigravity", dir: join(homeDir, ".gemini", "config") },
    { id: "claude", dir: join(homeDir, ".claude") },
    { id: "cursor", dir: join(homeDir, ".cursor") },
    { id: "codex", dir: join(homeDir, ".codex") },
  ];

  const installations = [];
  for (const s of surfaces) {
    const hookGuardPath = join(s.dir, "scripts", "hook-guard.mjs");
    const hookGuardHash = hashNormalizedFile(hookGuardPath);
    const catalogVersion = readInstalledCatalogVersion(s.dir);
    if (!hookGuardHash && !catalogVersion) continue;
    installations.push({
      id: s.id,
      dir: s.dir,
      catalogVersion,
      hookGuardHash,
    });
  }

  const distinctHashes = new Set(installations.map((i) => i.hookGuardHash).filter(Boolean));
  const distinctVersions = new Set(installations.map((i) => i.catalogVersion).filter(Boolean));
  const drifted = installations.length >= 2 && (distinctHashes.size > 1 || distinctVersions.size > 1);

  return {
    ok: !drifted,
    drifted,
    installations,
    distinctHashes: [...distinctHashes],
    distinctVersions: [...distinctVersions],
  };
}

export function checkMcpRegistration({ homeDir = homedir(), root = DEFAULT_ROOT } = {}) {
  const generatedCfg = join(homeDir, ".agents", "mcp-config.json");
  const exampleCfg = resolve(root, "mcps", "mcp-config.example.json");
  const sourcePath = existsSync(generatedCfg) ? generatedCfg : existsSync(exampleCfg) ? exampleCfg : null;
  let expectedServers = [];
  if (sourcePath) {
    try {
      const parsed = JSON.parse(readFileSync(sourcePath, "utf8"));
      expectedServers = Object.keys(parsed?.mcpServers ?? {});
    } catch (err) {
      debugFailOpen("doctor-checks:85", err);
      expectedServers = [];
    }
  }

  const candidates = [
    { id: "copilot", file: join(homeDir, ".copilot", "mcp-config.json"), key: "mcpServers" },
    { id: "cursor", file: join(homeDir, ".cursor", "mcp.json"), key: "mcpServers" },
    { id: "claude", file: join(homeDir, ".claude.json"), key: "mcpServers" },
    { id: "repo-mcp", file: resolve(root, ".mcp.json"), key: "mcpServers" },
    { id: "vscode-mcp", file: resolve(root, ".vscode", "mcp.json"), key: "servers" },
  ];

  const byTarget = [];
  const registeredSet = new Set();
  for (const c of candidates) {
    if (!existsSync(c.file)) continue;
    try {
      const parsed = JSON.parse(readFileSync(c.file, "utf8"));
      const servers = Object.keys(parsed?.[c.key] ?? {});
      for (const s of servers) registeredSet.add(s);
      byTarget.push({ id: c.id, file: c.file, servers });
    } catch (err) {
      debugFailOpen("doctor-checks:107", err);
      byTarget.push({ id: c.id, file: c.file, servers: [], invalidJson: true });
    }
  }

  const env = process.env;
  let requiredEnvByServer = {};
  const profilesPath = resolve(root, "schemas", "mcp-profiles.json");
  if (existsSync(profilesPath)) {
    try {
      const parsed = JSON.parse(readFileSync(profilesPath, "utf8"));
      requiredEnvByServer = parsed?.requiredEnvByServer ?? {};
    } catch (err) {
      debugFailOpen("doctor-checks:119", err);
      requiredEnvByServer = {};
    }
  }

  const registeredServers = [...registeredSet].sort();
  const missingServers = expectedServers.filter((s) => !registeredSet.has(s));
  const missingEnvVars = {};
  for (const server of registeredServers) {
    const req = requiredEnvByServer[server];
    if (!Array.isArray(req)) continue;
    const missing = req.filter((name) => !env[name]);
    if (missing.length > 0) {
      missingEnvVars[server] = missing;
    }
  }

  return {
    sourcePath,
    expectedServers,
    inspectedFiles: byTarget.length,
    byTarget,
    registeredServers,
    missingServers,
    missingEnvVars,
  };
}

/**
 * Advisory Skill ROI / Pruning report combining always-on frontmatter token cost
 * (#28) with observed invocation counts (#9).
 */
export function computeSkillRoiReport({ skills = [], usageBySkill = {}, minBaselineTokens = 100 } = {}) {
  const entries = [];
  const pruneCandidates = [];
  let totalFrontmatterTokens = 0;

  for (const s of skills) {
    const name = String(s?.name || s?.file || "").trim();
    if (!name) continue;
    const estimatedFrontmatterTokens = Number.isFinite(s?.frontmatterTokens) ? s.frontmatterTokens : 0;
    const recentInvocations = Number.isFinite(usageBySkill[name]) ? usageBySkill[name] : 0;
    totalFrontmatterTokens += estimatedFrontmatterTokens;
    const candidate = recentInvocations === 0 && estimatedFrontmatterTokens >= minBaselineTokens;
    const row = { skill: name, estimatedFrontmatterTokens, recentInvocations, pruneCandidate: candidate };
    entries.push(row);
    if (candidate) pruneCandidates.push(row);
  }

  pruneCandidates.sort((a, b) => b.estimatedFrontmatterTokens - a.estimatedFrontmatterTokens);
  return {
    totalSkills: entries.length,
    totalFrontmatterTokens,
    pruneCandidates,
    entries,
  };
}

/**
 * Offline, CI-safe weekly update nudge reading only a local cache timestamp (#71).
 */
export function checkWeeklyUpdateNudge({
  cachePath = join(homedir(), ".agents", ".last-update-check"),
  nowMs = Date.now(),
  maxAgeMs = 7 * 24 * 60 * 60 * 1000,
  env = process.env,
} = {}) {
  if (env.CI === "true" || env.CI === "1") {
    return { shouldNudge: false, reason: "ci", message: null };
  }
  if (!existsSync(cachePath)) {
    return {
      shouldNudge: true,
      reason: "never_checked",
      message: "Tip: run `node ~/.agents/federated-update.mjs --check-only` to check for skill/script updates.",
    };
  }
  try {
    const raw = readFileSync(cachePath, "utf8").trim();
    const lastMs = Date.parse(raw) || Number(raw);
    if (Number.isFinite(lastMs) && nowMs - lastMs < maxAgeMs) {
      return { shouldNudge: false, reason: "recent", message: null };
    }
  } catch (err) {
    debugFailOpen("doctor-checks:weeklyUpdateNudge", err);
  }
  return {
    shouldNudge: true,
    reason: "stale",
    message: "Tip: it has been >7 days since the last update check — run `node ~/.agents/federated-update.mjs --check-only`.",
  };
}

/**
 * Advisory check comparing installed skill directories under ~/.agents/skills
 * against catalog.json to detect orphan/stale directories after upgrades (#111).
 */
export function checkOrphanSkills({
  skillsDir = join(homedir(), ".agents", "skills"),
  catalogPath = join(DEFAULT_ROOT, "catalog.json"),
} = {}) {
  const resolvedCatalogPath = existsSync(catalogPath)
    ? catalogPath
    : join(dirname(catalogPath), "federated-catalog.json");
  if (!existsSync(skillsDir) || !existsSync(resolvedCatalogPath)) {
    return { ok: true, orphans: [], expectedCount: 0, installedCount: 0 };
  }
  let expected = new Set();
  try {
    const parsed = JSON.parse(readFileSync(resolvedCatalogPath, "utf8"));
    for (const s of parsed?.skills ?? []) {
      if (typeof s?.name === "string" && s.name.trim()) expected.add(s.name.trim());
    }
  } catch (err) {
    debugFailOpen("doctor-checks:orphanSkills", err);
    return { ok: true, orphans: [], expectedCount: 0, installedCount: 0 };
  }
  const installed = readdirSync(skillsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith("."))
    .map((d) => d.name)
    .sort();
  const orphans = installed.filter((name) => !expected.has(name));
  return {
    ok: orphans.length === 0,
    orphans,
    expectedCount: expected.size,
    installedCount: installed.length,
  };
}

const isDirectRun = process.argv[1] && resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (isDirectRun) {
  console.error("Internal helper module. Run: node scripts/doctor.mjs");
  process.exit(1);
}
