#!/usr/bin/env node
/**
 * Unified onboarding & readiness doctor for federated-ai-skills (Node.js stdlib only).
 *
 * Checks:
 * - Node.js runtime & catalog.json presence
 * - Git core.hooksPath configuration (.githooks)
 * - Optional context bindings (--context <path>) reusing check-context.mjs
 * - Bundled MCP build artifacts & declarative environment policy (never prints secret values)
 */

import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkAll, parseContextYaml } from "./check-context.mjs";
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

async function loadTelemetryModules() {
  const [feedback, hookGuard, runLog] = await Promise.all([
    import("./feedback-reporter.mjs"),
    import("./hook-guard.mjs"),
    import("./run-log.mjs"),
  ]);
  return { feedback, hookGuard, runLog };
}

const ENV_STATUS_GROUPS = [
  ["jira", ["JIRA_BASE_URL", "JIRA_API_TOKEN"]],
  ["observability-es", ["ES_URL"]],
  ["observability-grafana", ["GRAFANA_URL", "GRAFANA_API_TOKEN"]],
  ["observability-dynatrace", ["DYNATRACE_URL", "DYNATRACE_API_TOKEN"]],
  ["freshservice", ["FRESHSERVICE_BASE_URL", "FRESHSERVICE_API_KEY"]],
  ["git-hosting", ["GIT_TOKEN"]],
  ["confluence", ["CONFLUENCE_BASE_URL", "CONFLUENCE_API_TOKEN"]],
  ["kafka", ["KAFKA_REST_URL"]],
  ["rabbitmq", ["RABBITMQ_MGMT_URL"]],
  ["postgres", ["POSTGRES_URL"]],
  ["redis", ["REDIS_URL"]],
  ["mongodb", ["MONGODB_URI"]],
  ["sybase", ["SYBASE_CONNECTION_STRING"]],
];

export function validateMcpPolicy(policyPath, packagesDir) {
  const errors = [];
  if (!existsSync(policyPath)) {
    return { ok: false, errors: [`MCP policy file not found: ${policyPath}`], serverCount: 0 };
  }

  let policy;
  try {
    policy = JSON.parse(readFileSync(policyPath, "utf8"));
  } catch (err) {
    return { ok: false, errors: [`Invalid JSON in MCP policy: ${err.message}`], serverCount: 0 };
  }

  const prodEnv = policy?.environments?.prod;
  if (!prodEnv || prodEnv.allowGatedWrites !== false) {
    errors.push("environments.prod.allowGatedWrites must be explicitly false.");
  }

  const servers = policy?.servers ?? {};
  for (const [name, cfg] of Object.entries(servers)) {
    const mode = cfg?.mode;
    if (mode !== "read-only" && mode !== "read-write-gated") {
      errors.push(`Server '${name}' has invalid mode '${mode}'.`);
      continue;
    }
    if (mode === "read-write-gated") {
      if (cfg.requireDryRun !== true) {
        errors.push(`Gated-write server '${name}' must set requireDryRun: true.`);
      }
      if (cfg.requireHumanApproval !== true) {
        errors.push(`Gated-write server '${name}' must set requireHumanApproval: true.`);
      }
    }
  }

  if (existsSync(packagesDir)) {
    const discovered = readdirSync(packagesDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && d.name !== "shared" && existsSync(resolve(packagesDir, d.name, "package.json")))
      .map((d) => d.name)
      .sort();

    for (const pkg of discovered) {
      if (!(pkg in servers)) {
        errors.push(`MCP package '${pkg}' is missing from mcp-policy servers.`);
      }
    }
  }

  return { ok: errors.length === 0, errors, serverCount: Object.keys(servers).length };
}

function getGitHooksPath(root) {
  try {
    return execFileSync("git", ["config", "--get", "core.hooksPath"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
}

function extractHookGuardPaths(obj, out = new Set()) {
  if (!obj || typeof obj !== "object") return out;
  if (Array.isArray(obj)) {
    for (const item of obj) extractHookGuardPaths(item, out);
    return out;
  }
  for (const [k, v] of Object.entries(obj)) {
    if ((k === "command" || k === "bash" || k === "powershell") && typeof v === "string") {
      const m = v.match(/node\s+"?([^"]*hook-guard\.mjs)"?/i);
      if (m?.[1]) out.add(m[1]);
    } else {
      extractHookGuardPaths(v, out);
    }
  }
  return out;
}

function dialectForHookTarget(targetId) {
  if (targetId === "copilot" || targetId === "repo-copilot" || targetId === "visual-studio-copilot") return "copilot";
  if (targetId === "gemini-cli" || targetId === "repo-gemini-cli") return "gemini-cli";
  if (targetId === "codex") return "codex";
  if (targetId === "cursor") return "cursor";
  if (targetId === "claude") return "claude";
  return "antigravity";
}

function hasPowershellHookEntries(obj) {
  if (!obj || typeof obj !== "object") return false;
  if (Array.isArray(obj)) return obj.some(hasPowershellHookEntries);
  for (const [k, v] of Object.entries(obj)) {
    if (k === "powershell" && typeof v === "string" && v.trim()) return true;
    if (hasPowershellHookEntries(v)) return true;
  }
  return false;
}

function detectPwsh() {
  try {
    const res = spawnSync("pwsh", ["--version"], { stdio: "ignore", timeout: 3000 });
    return !res.error && res.status === 0;
  } catch {
    return false;
  }
}

function detectWindowsPowerShell() {
  const candidates = ["powershell.exe"];
  const sysRoot = process.env.SystemRoot || process.env.WINDIR;
  if (sysRoot) {
    candidates.push(join(sysRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"));
  }
  for (const bin of candidates) {
    try {
      const res = spawnSync(bin, ["-NoProfile", "-Command", "1"], { stdio: "ignore", timeout: 3000 });
      if (!res.error && res.status === 0) return bin;
    } catch {
      // Try next candidate
    }
  }
  return null;
}

function runHookSmokeTest(scriptPath, dialect) {
  const start = Date.now();
  try {
    const res = spawnSync(process.execPath, [scriptPath, "--dialect", dialect, "--event", "PreToolUse"], {
      input: JSON.stringify({ toolName: "view", toolArgs: {} }),
      encoding: "utf8",
      timeout: 5000,
    });
    const ms = Date.now() - start;
    if (res.error) return { error: res.error.message, ms };
    if (res.status !== 0) {
      const detail = String(res.stderr || res.stdout || "").trim().split(/\r?\n/)[0];
      return { error: `exit ${res.status}${detail ? `: ${detail}` : ""}`, ms };
    }
    const out = String(res.stdout || "").trim();
    if (out) {
      JSON.parse(out);
    }
    return { error: null, ms };
  } catch (err) {
    return { error: err.message, ms: Date.now() - start };
  }
}

export function checkIdeHooksHealth({
  homeDir = homedir(),
  localAppData,
  root = ROOT,
  platform = process.platform,
  hasPwsh = undefined,
  hasWinPowerShell = undefined,
  hasGitBash = undefined,
  smokeTest = true,
} = {}) {
  const vsDirCandidates = [];
  if (typeof localAppData === "string" && localAppData.trim()) {
    vsDirCandidates.push(join(localAppData.trim(), "Microsoft", "VisualStudio", "CopilotCli"));
  } else {
    if (platform === "win32" && process.env.LOCALAPPDATA?.trim()) {
      vsDirCandidates.push(join(process.env.LOCALAPPDATA.trim(), "Microsoft", "VisualStudio", "CopilotCli"));
    }
    vsDirCandidates.push(join(homeDir, "AppData", "Local", "Microsoft", "VisualStudio", "CopilotCli"));
  }
  const vsCopilotDir = vsDirCandidates.find((d) => existsSync(d)) ?? null;

  const targets = [
    { id: "antigravity", file: join(homeDir, ".gemini", "config", "hooks.json"), baseDir: join(homeDir, ".gemini", "config") },
    { id: "gemini-cli", file: join(homeDir, ".gemini", "settings.json"), baseDir: join(homeDir, ".gemini") },
    { id: "claude", file: join(homeDir, ".claude", "settings.json"), baseDir: join(homeDir, ".claude") },
    { id: "codex", file: join(homeDir, ".codex", "hooks.json"), baseDir: join(homeDir, ".codex"), strictRoot: true },
    { id: "cursor", file: join(homeDir, ".cursor", "hooks.json"), baseDir: join(homeDir, ".cursor"), requireVersion: 1 },
    { id: "copilot", file: join(homeDir, ".copilot", "hooks", "federated-ai-skills.json"), baseDir: join(homeDir, ".copilot"), requireVersion: 1 },
    { id: "repo-copilot", file: join(root, ".github", "hooks", "federated-ai-skills.json"), baseDir: root, requireVersion: 1 },
    { id: "repo-gemini-cli", file: join(root, ".gemini", "settings.json"), baseDir: root },
  ];
  if (vsCopilotDir) {
    targets.push({
      id: "visual-studio-copilot",
      file: join(vsCopilotDir, "hooks", "federated-ai-skills.json"),
      baseDir: vsCopilotDir,
      requireVersion: 1,
    });
  }

  const errors = [];
  const warnings = [];
  const checked = [];
  const smokeCache = new Map();
  let pwshAvailable = hasPwsh;
  let winPsAvailable = hasWinPowerShell;
  const nodeUnderNvm = platform === "win32" && /[\\/]nvm[\\/]/i.test(process.execPath || "");
  let hasNonCopilotHook = false;
  let bashChecked = hasGitBash !== undefined;
  let bashPresent = hasGitBash ?? true;

  for (const t of targets) {
    if (!existsSync(t.file)) continue;
    checked.push(t.id);
    for (const suffix of [".bak", ".disabled"]) {
      if (existsSync(`${t.file}${suffix}`)) {
        warnings.push(`${t.id}: leftover disabled hook file found (${t.file}${suffix}); remove once healthy.`);
      }
    }
    let parsed;
    try {
      parsed = JSON.parse(readFileSync(t.file, "utf8"));
    } catch (err) {
      errors.push(`${t.id}: invalid JSON in ${t.file} (${err.message})`);
      continue;
    }

    if (t.strictRoot) {
      const extraKeys = Object.keys(parsed ?? {}).filter((k) => k !== "hooks");
      if (extraKeys.length > 0) {
        errors.push(`${t.id}: unexpected root key(s) in ${t.file} (${extraKeys.join(", ")}); Codex requires only 'hooks'.`);
      }
    }
    if (t.requireVersion !== undefined && parsed?.version !== t.requireVersion) {
      errors.push(`${t.id}: expected version=${t.requireVersion} in ${t.file}.`);
    }

    const dialect = dialectForHookTarget(t.id);
    if (dialect !== "copilot") hasNonCopilotHook = true;
    if (platform === "win32" && !bashChecked) {
      bashChecked = true;
      bashPresent = Boolean(detectGitBash(platform, homeDir, localAppData));
      if (!bashPresent) {
        warnings.push("Git Bash not found in PATH or standard install dirs on Windows (optional for Copilot, recommended for Claude/Cursor hooks).");
      }
    }
    if (platform === "win32" && dialect === "copilot" && hasPowershellHookEntries(parsed)) {
      if (pwshAvailable === undefined) pwshAvailable = detectPwsh();
      if (!pwshAvailable) {
        if (winPsAvailable === undefined) winPsAvailable = Boolean(detectWindowsPowerShell());
        if (winPsAvailable || bashPresent) {
          const fallback = [winPsAvailable ? "Windows PowerShell 5.1 (powershell.exe)" : null, bashPresent ? "Git Bash" : null]
            .filter(Boolean)
            .join(" / ");
          warnings.push(
            `${t.id}: PowerShell 7+ (pwsh) not found in PATH; hook command is compatible with ${fallback} (${t.file}).`,
          );
        } else {
          errors.push(
            `${t.id}: PowerShell 7+ (pwsh), Windows PowerShell 5.1 (powershell.exe), and Git Bash were not found on Windows for Copilot hooks (${t.file}).`,
          );
        }
      }
    }

    const guardPaths = extractHookGuardPaths(parsed);
    for (const ref of guardPaths) {
      const normalizedRef = ref.replaceAll("\\", "/");
      const resolvedRef = isAbsolute(ref) || /^[A-Za-z]:\//.test(normalizedRef)
        ? ref
        : resolve(t.baseDir ?? dirname(t.file), ref);
      if (!existsSync(resolvedRef)) {
        errors.push(`${t.id}: missing hook script referenced by ${t.file}: ${ref}`);
        continue;
      }
      if (smokeTest) {
        const cacheKey = `${resolvedRef}::${dialect}`;
        if (!smokeCache.has(cacheKey)) {
          smokeCache.set(cacheKey, runHookSmokeTest(resolvedRef, dialect));
        }
        const smoke = smokeCache.get(cacheKey);
        if (smoke.error) {
          errors.push(`${t.id}: hook script failed smoke test (${resolvedRef}): ${smoke.error}`);
        } else if (smoke.ms > 1000) {
          warnings.push(`${t.id}: slow hook smoke test (${smoke.ms}ms); corporate EDR/antivirus may slow tool calls.`);
        }
      }
      const HOOK_GUARD_HELPERS = [
        "artifact-path.mjs",
        "check-bpmn.mjs",
        "check-repo-hygiene.mjs",
        "hook-large-read.mjs",
        "run-log.mjs",
        "verify-evidence.mjs",
      ];
      try {
        const scriptSrc = readFileSync(resolvedRef, "utf8");
        if (scriptSrc.includes("loadOptionalHelper")) {
          const scriptDir = dirname(resolvedRef);
          const missingHelpers = HOOK_GUARD_HELPERS.filter((h) => !existsSync(join(scriptDir, h)));
          if (missingHelpers.length > 0) {
            errors.push(
              `${t.id}: hook-guard helper(s) missing beside ${resolvedRef}: ${missingHelpers.join(", ")} (guards degrade silently without them).`,
            );
          }
        }
      } catch {
        // Unreadable script is already caught by smoke test above.
      }
    }
  }

  if (nodeUnderNvm && hasNonCopilotHook) {
    warnings.push("node is managed by nvm on Windows; add $env:NVM_SYMLINK to User PATH if non-Copilot GUI IDEs cannot find node.");
  }

  return {
    ok: errors.length === 0,
    inspectedCount: checked.length,
    checked,
    errors,
    warnings,
  };
}

function hashNormalizedFile(filePath) {
  if (!existsSync(filePath)) return null;
  try {
    const normalized = readFileSync(filePath, "utf8").replace(/\r\n/g, "\n");
    return createHash("sha256").update(normalized).digest("hex").slice(0, 12);
  } catch {
    return null;
  }
}

function readInstalledCatalogVersion(installDir) {
  for (const name of ["federated-catalog.json", "catalog.json", ".federated-ai-skills-manifest.json"]) {
    const candidate = join(installDir, name);
    if (!existsSync(candidate)) continue;
    try {
      const parsed = JSON.parse(readFileSync(candidate, "utf8"));
      if (typeof parsed?.catalogVersion === "string" && parsed.catalogVersion.trim()) {
        return parsed.catalogVersion.trim();
      }
    } catch {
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

export function checkMcpRegistration({ homeDir = homedir(), root = ROOT } = {}) {
  const generatedCfg = join(homeDir, ".agents", "mcp-config.json");
  const exampleCfg = resolve(root, "mcps", "mcp-config.example.json");
  const sourcePath = existsSync(generatedCfg) ? generatedCfg : existsSync(exampleCfg) ? exampleCfg : null;
  let expectedServers = [];
  if (sourcePath) {
    try {
      const parsed = JSON.parse(readFileSync(sourcePath, "utf8"));
      expectedServers = Object.keys(parsed?.mcpServers ?? {});
    } catch {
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
    } catch {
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
    } catch {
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

export function runDoctor({ root = ROOT, contextPath = null, policyPath = null, env = process.env, homeDir = homedir(), localAppData } = {}) {
  const checks = [];

  const catalogFile = existsSync(resolve(root, "catalog.json"))
    ? "catalog.json"
    : existsSync(resolve(root, "federated-catalog.json"))
      ? "federated-catalog.json"
      : null;
  checks.push({
    name: "catalog",
    status: catalogFile ? "OK" : "FAIL",
    detail: catalogFile ? `${catalogFile} found` : "catalog.json missing",
  });

  checks.push({
    name: "node",
    status: "OK",
    detail: `Node.js ${process.version}`,
  });

  const hooksPath = getGitHooksPath(root);
  checks.push({
    name: "git-hooks",
    status: hooksPath ? "OK" : "WARN",
    detail: hooksPath ? `core.hooksPath=${hooksPath}` : "core.hooksPath not set (run: git config core.hooksPath .githooks)",
  });

  const ideHooks = checkIdeHooksHealth({ homeDir, localAppData, root });
  checks.push({
    name: "ide-hooks",
    status:
      ideHooks.inspectedCount === 0
        ? "UNVERIFIED"
        : !ideHooks.ok
          ? "FAIL"
          : ideHooks.warnings?.length > 0
            ? "WARN"
            : "OK",
    detail:
      ideHooks.inspectedCount === 0
        ? "No IDE hook configs detected yet (run: node scripts/install-global.mjs --all --no-mcps)"
        : !ideHooks.ok
          ? ideHooks.errors.join("; ")
          : ideHooks.warnings?.length > 0
            ? `Valid hook configs (${ideHooks.checked.join(", ")}) — Warnings: ${ideHooks.warnings.join("; ")}`
            : `Valid hook configs (${ideHooks.checked.join(", ")})`,
  });

  const mcpReg = checkMcpRegistration({ homeDir, root });
  const missingEnvEntries = Object.entries(mcpReg.missingEnvVars ?? {});
  const envWarningText =
    missingEnvEntries.length > 0
      ? ` — missing env var(s): ${missingEnvEntries.map(([srv, vars]) => `${srv}[${vars.join(",")}]`).join(", ")}`
      : "";
  checks.push({
    name: "mcp-registration",
    status:
      mcpReg.inspectedFiles === 0
        ? "UNVERIFIED"
        : mcpReg.missingServers.length === 0 && missingEnvEntries.length === 0
          ? "OK"
          : "WARN",
    detail:
      mcpReg.inspectedFiles === 0
        ? "No IDE MCP config files detected yet (run: node scripts/install-global.mjs --sync-mcp --targets copilot,cursor,claude)"
        : mcpReg.missingServers.length === 0
          ? `Registered in ${mcpReg.byTarget.map((t) => t.id).join(", ")} (${mcpReg.expectedServers.length}/${mcpReg.expectedServers.length} bundled MCPs)${envWarningText}`
          : `Registered in ${mcpReg.byTarget.map((t) => t.id).join(", ")} — missing: ${mcpReg.missingServers.join(", ")} (run: node scripts/install-global.mjs --sync-mcp)${envWarningText}`,
  });

  const parity = checkInstallParity({ homeDir });
  const paritySummary = parity.installations
    .map((i) => `${i.id}(v${i.catalogVersion ?? "?"},${i.hookGuardHash ?? "no-hook"})`)
    .join(", ");
  checks.push({
    name: "sync-parity",
    status:
      parity.installations.length === 0
        ? "UNVERIFIED"
        : parity.drifted
          ? "WARN"
          : "OK",
    detail:
      parity.installations.length === 0
        ? "No global installations found to compare"
        : parity.drifted
          ? `Cross-IDE drift detected: ${paritySummary} — run \`node ~/.agents/federated-update.mjs\` or \`node scripts/install-global.mjs --all --no-mcps\``
          : `${parity.installations.length} installation(s) in sync (${paritySummary})`,
  });

  if (contextPath) {
    const absCtx = isAbsolute(contextPath) ? contextPath : resolve(root, contextPath);
    if (!existsSync(absCtx)) {
      checks.push({
        name: "context",
        status: "UNVERIFIED",
        detail: `Context file not found: ${absCtx}`,
      });
    } else {
      const values = parseContextYaml(absCtx);
      const { allReady, lines } = checkAll(values, root);
      const missingCount = lines.filter((l) => l.startsWith("[MISSING]")).length;
      checks.push({
        name: "context",
        status: allReady ? "OK" : "WARN",
        detail: allReady
          ? `All ${lines.length} artifacts ready for ${contextPath}`
          : `${missingCount} artifact(s) missing required placeholders in ${contextPath}`,
      });
    }
  } else {
    checks.push({
      name: "context",
      status: "UNVERIFIED",
      detail: "No --context file supplied (pass --context .ai/context.yaml to verify bindings)",
    });
  }

  const packagesDir = resolve(root, "mcps", "packages");
  if (existsSync(packagesDir)) {
    const pkgs = readdirSync(packagesDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && d.name !== "shared" && existsSync(resolve(packagesDir, d.name, "package.json")))
      .map((d) => d.name)
      .sort();
    const builtCount = pkgs.filter((p) => existsSync(resolve(packagesDir, p, "dist", "index.js"))).length;
    checks.push({
      name: "mcp-builds",
      status: builtCount === pkgs.length ? "OK" : "WARN",
      detail: `${builtCount}/${pkgs.length} MCP server(s) built`,
    });
  } else {
    checks.push({
      name: "mcp-builds",
      status: "UNVERIFIED",
      detail: "mcps/packages directory not found",
    });
  }

  const resolvedPolicy = policyPath
    ? (isAbsolute(policyPath) ? policyPath : resolve(root, policyPath))
    : resolve(root, "mcps", "mcp-policy.example.json");
  const policyResult = validateMcpPolicy(resolvedPolicy, packagesDir);
  checks.push({
    name: "mcp-policy",
    status: policyResult.ok ? "OK" : "FAIL",
    detail: policyResult.ok
      ? `Policy valid (${policyResult.serverCount} servers, prod writes blocked)`
      : policyResult.errors.join("; "),
  });

  const configuredEnv = ENV_STATUS_GROUPS
    .filter(([, keys]) => keys.every((k) => Boolean(env[k]?.trim())))
    .map(([label]) => label);
  checks.push({
    name: "mcp-env",
    status: configuredEnv.length > 0 ? "OK" : "UNVERIFIED",
    detail: configuredEnv.length > 0
      ? `Configured (values hidden): ${configuredEnv.join(", ")}`
      : "No MCP credentials detected in environment (offline mode)",
  });

  const hasFail = checks.some((c) => c.status === "FAIL");
  return { ok: !hasFail, checks };
}

function whichBin(name, platform = process.platform) {
  try {
    const cmd = platform === "win32" ? "where.exe" : "which";
    const res = spawnSync(cmd, [name], { encoding: "utf8", timeout: 3000 });
    if (res.error || res.status !== 0) return null;
    return String(res.stdout || "").trim().split(/\r?\n/)[0] || null;
  } catch {
    return null;
  }
}

function detectGitBash(platform = process.platform, homeDir = homedir(), localAppData = undefined) {
  const fromPath = whichBin("bash", platform);
  if (fromPath) return fromPath;
  if (platform !== "win32") return null;
  const candidates = [];
  if (process.env.ProgramFiles?.trim()) {
    candidates.push(join(process.env.ProgramFiles.trim(), "Git", "bin", "bash.exe"));
  }
  if (process.env["ProgramFiles(x86)"]?.trim()) {
    candidates.push(join(process.env["ProgramFiles(x86)"].trim(), "Git", "bin", "bash.exe"));
  }
  const appData =
    typeof localAppData === "string" && localAppData.trim()
      ? localAppData.trim()
      : process.env.LOCALAPPDATA?.trim() || join(homeDir, "AppData", "Local");
  candidates.push(join(appData, "Programs", "Git", "bin", "bash.exe"));
  return candidates.find((p) => existsSync(p)) ?? null;
}

function getToolVersion(bin, args = ["--version"]) {
  try {
    const res = spawnSync(bin, args, { encoding: "utf8", timeout: 3000 });
    if (res.error || res.status !== 0) return null;
    return String(res.stdout || res.stderr || "").trim().split(/\r?\n/)[0] || null;
  } catch {
    return null;
  }
}

function runShellSmokeTest(shellBin, shellArgs, inputJson) {
  const start = Date.now();
  try {
    const res = spawnSync(shellBin, shellArgs, {
      input: inputJson,
      encoding: "utf8",
      timeout: 7000,
    });
    const ms = Date.now() - start;
    return {
      status: res.error ? `ERR:${res.error.code || res.error.message}` : res.status,
      ms,
      stdout: String(res.stdout || "").trim().slice(0, 120),
      stderr: String(res.stderr || "").trim().split(/\r?\n/).slice(0, 3).join(" | ").slice(0, 180),
    };
  } catch (err) {
    return { status: "ERR", ms: Date.now() - start, stdout: "", stderr: String(err.message).slice(0, 180) };
  }
}

const HOOK_LOG_PATTERN = /preToolUse|hook|federated|ParserError|ERR_|not recognized|fail-closed/i;

function scanCopilotLogs(dirs) {
  const findings = [];
  for (const baseDir of dirs) {
    if (!existsSync(baseDir)) {
      findings.push({ dir: baseDir, exists: false, entries: [], matches: [] });
      continue;
    }
    const logsDir = join(baseDir, "logs");
    const hasTopLogs = existsSync(logsDir);
    const searchDirs = hasTopLogs ? [logsDir] : [];
    let fallbackEntries = [];
    if (!hasTopLogs) {
      try {
        const subdirs = readdirSync(baseDir, { withFileTypes: true });
        fallbackEntries = subdirs.map((d) => d.name).slice(0, 8);
        const nested = subdirs
          .filter((d) => d.isDirectory())
          .map((d) => {
            const full = join(baseDir, d.name);
            try {
              return { full, mtimeMs: statSync(full).mtimeMs };
            } catch {
              return null;
            }
          })
          .filter(Boolean)
          .sort((a, b) => b.mtimeMs - a.mtimeMs)
          .slice(0, 3);
        for (const sub of nested) {
          searchDirs.push(sub.full);
          const subLogs = join(sub.full, "logs");
          if (existsSync(subLogs)) searchDirs.push(subLogs);
        }
      } catch {
        // Ignore unreadable directories.
      }
    }
    const candidates = [];
    for (const dir of searchDirs) {
      try {
        for (const name of readdirSync(dir)) {
          if (!hasTopLogs && !/\.(?:log|txt|jsonl)$/i.test(name)) continue;
          const full = join(dir, name);
          try {
            const st = statSync(full);
            if (st.isFile()) {
              candidates.push({ name: hasTopLogs ? name : relative(baseDir, full), full, mtimeMs: st.mtimeMs });
            }
          } catch {
            // Skip unreadable entry.
          }
        }
      } catch {
        // Skip unreadable directory.
      }
    }
    const files = candidates.sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, 2);
    if (!hasTopLogs && files.length === 0) {
      findings.push({ dir: baseDir, exists: true, logsDirExists: false, entries: fallbackEntries, matches: [] });
      continue;
    }
    const matches = [];
    for (const f of files) {
      try {
        const lines = readFileSync(f.full, "utf8").split(/\r?\n/);
        const matched = lines.filter((l) => HOOK_LOG_PATTERN.test(l)).slice(-6);
        for (const line of matched) {
          matches.push({ file: f.name, line: line.trim().slice(0, 140) });
        }
      } catch {
        // Ignore unreadable/locked log files.
      }
    }
    findings.push({
      dir: hasTopLogs ? logsDir : baseDir,
      exists: true,
      logsDirExists: true,
      entries: files.map((f) => f.name),
      matches,
    });
  }
  return findings;
}

export function diagnoseHooks({
  homeDir = homedir(),
  localAppData,
  root = ROOT,
  platform = process.platform,
  scanLogs = true,
} = {}) {
  const vsDirCandidates = [];
  if (typeof localAppData === "string" && localAppData.trim()) {
    vsDirCandidates.push(join(localAppData.trim(), "Microsoft", "VisualStudio", "CopilotCli"));
  } else {
    if (platform === "win32" && process.env.LOCALAPPDATA?.trim()) {
      vsDirCandidates.push(join(process.env.LOCALAPPDATA.trim(), "Microsoft", "VisualStudio", "CopilotCli"));
    }
    vsDirCandidates.push(join(homeDir, "AppData", "Local", "Microsoft", "VisualStudio", "CopilotCli"));
  }
  const vsCopilotDir = vsDirCandidates.find((d) => existsSync(d)) ?? vsDirCandidates[0];

  const runtime = {
    platform,
    nodeVersion: process.version,
    nodeExecPath: process.execPath,
    nodeInPath: whichBin("node", platform),
    pwshPath: whichBin("pwsh", platform),
    pwshVersion: getToolVersion("pwsh", ["--version"]),
    winPowerShellPath: platform === "win32" ? detectWindowsPowerShell() : null,
    bashPath: detectGitBash(platform, homeDir, localAppData),
    hookMode: String(process.env.FEDERATED_HOOK_MODE || "normal").trim().toLowerCase() || "normal",
    readMaxLines: String(process.env.FEDERATED_READ_MAX_LINES ?? "500").trim() || "500",
  };

  const targets = [
    { id: "copilot", file: join(homeDir, ".copilot", "hooks", "federated-ai-skills.json") },
    { id: "visual-studio-copilot", file: join(vsCopilotDir, "hooks", "federated-ai-skills.json") },
    { id: "repo-copilot", file: join(root, ".github", "hooks", "federated-ai-skills.json") },
  ];

  const payload = JSON.stringify({ toolName: "view", toolArgs: {} });
  const configs = [];

  const isGlobalAgentsRoot = resolve(root) === resolve(join(homeDir, ".agents"));

  for (const t of targets) {
    const disabledVariants = [`${t.file}.bak`, `${t.file}.disabled`].filter((p) => existsSync(p));
    if (!existsSync(t.file)) {
      if (t.id === "repo-copilot" && isGlobalAgentsRoot && disabledVariants.length === 0) {
        configs.push({ id: t.id, file: t.file, state: "N/A (global install)", disabledVariants });
        continue;
      }
      configs.push({ id: t.id, file: t.file, state: disabledVariants.length > 0 ? "DISABLED" : "MISSING", disabledVariants });
      continue;
    }
    let parsed;
    try {
      parsed = JSON.parse(readFileSync(t.file, "utf8"));
    } catch (err) {
      configs.push({ id: t.id, file: t.file, state: "INVALID_JSON", error: err.message });
      continue;
    }

    const pre = Array.isArray(parsed?.hooks?.preToolUse) ? parsed.hooks.preToolUse[0] : null;
    const psCmd = typeof pre?.powershell === "string" ? pre.powershell : null;
    const bashCmd = typeof pre?.bash === "string" ? pre.bash : null;
    const scriptPaths = [...extractHookGuardPaths(parsed)];
    const scriptPath = scriptPaths[0] ?? null;

    const entry = {
      id: t.id,
      file: t.file,
      state: "ACTIVE",
      version: parsed?.version ?? null,
      powershell: psCmd,
      bash: bashCmd,
      scriptPath,
      scriptExists: scriptPath ? existsSync(scriptPath) : false,
      missingHelpers: [],
      directTest: null,
      pwshTest: null,
    };

    if (scriptPath && entry.scriptExists) {
      const helpers = [
        "artifact-path.mjs",
        "check-bpmn.mjs",
        "check-repo-hygiene.mjs",
        "hook-large-read.mjs",
        "run-log.mjs",
        "verify-evidence.mjs",
      ];
      entry.missingHelpers = helpers.filter((h) => !existsSync(join(dirname(scriptPath), h)));
      entry.directTest = runShellSmokeTest(
        process.execPath,
        [scriptPath, "--dialect", "copilot", "--event", "PreToolUse"],
        payload,
      );
    }
    const psBin = runtime.pwshPath || runtime.winPowerShellPath;
    if (psCmd && psBin) {
      entry.pwshTest = runShellSmokeTest(psBin, ["-NoProfile", "-Command", psCmd], payload);
    }

    configs.push(entry);
  }

  const logs = scanLogs ? scanCopilotLogs([vsCopilotDir, join(homeDir, ".copilot")]) : [];
  return { runtime, configs, logs };
}

export function formatDiagnoseHooks(report) {
  const lines = ["=== Federated Hooks Diagnostic ==="];
  const r = report.runtime;
  const hookFlags = r.hookMode || r.readMaxLines ? ` | mode=${r.hookMode || "normal"} | readMaxLines=${r.readMaxLines ?? "500"}` : "";
  lines.push(`ENV: ${r.platform} | node=${r.nodeVersion} | exec=${r.nodeExecPath}${hookFlags}`);
  const psLabel = r.pwshVersion
    ? `${r.pwshVersion} (${r.pwshPath})`
    : r.winPowerShellPath
      ? `MISSING (fallback ps5.1=${r.winPowerShellPath})`
      : "MISSING";
  lines.push(`PATH: node=${r.nodeInPath || "MISSING"} | pwsh=${psLabel} | bash=${r.bashPath || "MISSING"}`);
  if (r.platform === "win32" && /[\\/]nvm[\\/]/i.test(r.nodeExecPath || "")) {
    lines.push("NOTE: node is managed by nvm; Copilot hooks include automatic node.exe fallback for GUI IDEs.");
  }
  lines.push("--- Hook Configs ---");
  for (const c of report.configs) {
    lines.push(`[${c.id}] ${c.state} -> ${c.file}`);
    if (c.state === "ACTIVE") {
      lines.push(`  ver=${c.version} | script=${c.scriptPath || "NONE"} (exists=${c.scriptExists})`);
      if (c.missingHelpers.length > 0) lines.push(`  MISSING_HELPERS: ${c.missingHelpers.join(", ")}`);
      if (c.powershell) lines.push(`  psCmd: ${c.powershell}`);
      if (c.directTest) {
        const slowDirect = c.directTest.status === 0 && c.directTest.ms > 1000 ? " [WARN: slow]" : "";
        lines.push(`  directTest: exit=${c.directTest.status} (${c.directTest.ms}ms)${slowDirect} out=${c.directTest.stdout || "<empty>"}${c.directTest.stderr ? ` err=${c.directTest.stderr}` : ""}`);
      }
      if (c.pwshTest) {
        const slowPwsh = c.pwshTest.status === 0 && c.pwshTest.ms > 1500
          ? " [WARN: slow — PowerShell startup overhead; prefer Git Bash on Windows when available]"
          : "";
        lines.push(`  pwshTest:   exit=${c.pwshTest.status} (${c.pwshTest.ms}ms)${slowPwsh} out=${c.pwshTest.stdout || "<empty>"}${c.pwshTest.stderr ? ` err=${c.pwshTest.stderr}` : ""}`);
      }
    } else if (c.error) {
      lines.push(`  error: ${c.error}`);
    }
  }
  if (report.logs.length > 0) {
    lines.push("--- Logs ---");
    for (const l of report.logs) {
      if (!l.exists) {
        lines.push(`LOG_DIR: MISSING ${l.dir}`);
      } else if (!l.logsDirExists) {
        lines.push(`LOG_DIR: no logs/ in ${l.dir} (items: ${l.entries.join(", ") || "empty"})`);
      } else if (l.matches.length === 0) {
        lines.push(`LOG_DIR: ${l.dir} (files: ${l.entries.join(", ") || "none"}, 0 hook matches)`);
      } else {
        lines.push(`LOG_DIR: ${l.dir}`);
        for (const m of l.matches.slice(-6)) {
          lines.push(`  [${m.file}] ${m.line}`);
        }
      }
    }
  }
  return lines.join("\n");
}

export async function collectInsights({
  root = ROOT,
  homeDir = homedir(),
  repo = null,
  baseDir = null,
  cwd = process.cwd(),
} = {}) {
  const { feedback, hookGuard, runLog } = await loadTelemetryModules();
  const effectiveBaseDir = baseDir ?? runLog.getDefaultArtifactsBaseDir();
  const { catalogVersion, knownComponents } = feedback.loadCatalogMetadata(resolve(root, "catalog.json"));
  const telemetryPath = hookGuard.getDefaultTelemetryPath(effectiveBaseDir);
  const runsLogPath = runLog.resolveDefaultRunLogPath({ cwd, baseDir: effectiveBaseDir });
  const acknowledgedAt = hookGuard.readSignalAckTimestamp(effectiveBaseDir, repo);
  const hookSummary = hookGuard.summarizeHookEvents(telemetryPath, { repo });
  const runSummary = runLog.summarizeRunLog(runsLogPath, { repo });
  const unackedHooks = acknowledgedAt
    ? hookGuard.summarizeHookEvents(telemetryPath, { repo, since: acknowledgedAt, strictSince: true })
    : hookSummary;
  const unackedRuns = acknowledgedAt
    ? runLog.summarizeRunLog(runsLogPath, { repo, since: acknowledgedAt, strictSince: true })
    : runSummary;
  const parity = checkInstallParity({ homeDir });
  const feedbackCandidates = feedback.buildFeedbackPayloads({
    runSummary: unackedRuns,
    hookSummary: unackedHooks,
    catalogVersion,
    knownComponents,
  });

  const actionableGuards = {};
  const advisoryGuards = {};
  for (const [guard, count] of Object.entries(hookSummary.byGuard ?? {})) {
    if (hookGuard.NON_BLOCKING_TELEMETRY_GUARDS.has(guard)) advisoryGuards[guard] = count;
    else actionableGuards[guard] = count;
  }

function buildInsightsRecommendations({ scope, actionableGuards, advisoryGuards, runs, feedbackCandidates, parity, timeoutCount = 0 }) {
  const recs = [];
  if (parity?.drifted) {
    recs.push("Cross-IDE drift detected: run `node ~/.agents/federated-update.mjs --apply --force` to resync global copies.");
  }
  if (timeoutCount > 0) {
    recs.push(`Detected ${timeoutCount} hook timeout warning(s) in Copilot logs — run \`node ~/.agents/scripts/doctor.mjs --diagnose-hooks\`; on Windows, PowerShell startup overhead (~2-3s) can amplify timeouts (prefer Git Bash when available).`);
  }
  const topActionable = Object.entries(actionableGuards).sort((a, b) => b[1] - a[1])[0];
  if (topActionable && topActionable[1] >= 5) {
    recs.push(`Top recurring actionable guard: \`${topActionable[0]}\` (${topActionable[1]} hits) — fix root cause in repo or review false positives.`);
  }
  const totalActionable = Object.values(actionableGuards).reduce((sum, n) => sum + n, 0);
  const totalAdvisory = Object.values(advisoryGuards).reduce((sum, n) => sum + n, 0);
  if (totalAdvisory >= 10 && totalAdvisory >= totalActionable * 3) {
    recs.push(`High advisory noise (${totalAdvisory} advisory vs ${totalActionable} actionable) — prefer shorter scoped sessions and \`--summary\` helper outputs.`);
  }
  for (const [name, s] of Object.entries(runs?.byPipeline ?? {})) {
    if (s.aborted > 0 || s.humanCatches > 0 || s.avgRounds >= 2.5) {
      recs.push(`Review \`${name}\` friction (avgRounds=${s.avgRounds}, aborted=${s.aborted}, humanCatches=${s.humanCatches}) and capture improvements in its skill/template.`);
    }
  }
  if ((feedbackCandidates?.length ?? 0) > 0) {
    const repoFlag = scope && scope !== "all" ? ` --repo ${scope}` : "";
    recs.push(`After addressing recurring signals, acknowledge them with \`node ~/.agents/scripts/doctor.mjs --ack-signals${repoFlag}\`.`);
  }
  if ((runs?.totalRuns ?? 0) === 0) {
    recs.push("No pipeline runs logged yet: completed reports auto-record on Stop hook (or use `run-log.mjs record` for non-report workflows).");
  }
  return recs;
}

  const copilotLogs = scanCopilotLogs([join(homeDir, ".copilot")]);
  const sevenDaysAgoMs = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const timeoutCount = copilotLogs.reduce((sum, l) => {
    const matches = (l.matches ?? []).filter((m) => {
      if (!/timed out/i.test(m.line)) return false;
      const tsMatch = m.line.match(/\b(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)\b/);
      if (!tsMatch) return true;
      const ms = Date.parse(tsMatch[1]);
      return Number.isNaN(ms) || ms >= sevenDaysAgoMs;
    });
    return sum + matches.length;
  }, 0);

  const recommendations = buildInsightsRecommendations({
    scope: repo || "all",
    actionableGuards,
    advisoryGuards,
    runs: runSummary,
    feedbackCandidates,
    parity,
    timeoutCount,
  });

  return {
    scope: repo || "all",
    catalogVersion,
    acknowledgedAt,
    sources: {
      telemetryPath,
      runsLogPath,
    },
    hooks: {
      ...hookSummary,
      actionableGuards,
      advisoryGuards,
    },
    runs: runSummary,
    feedbackCandidates,
    parity,
    recommendations,
  };
}

export function formatInsights(report) {
  const lines = [`=== Federated AI Skills Insights [scope=${report.scope}] (catalog v${report.catalogVersion}) ===`];
  lines.push(`Sources: hooks=${report.sources.telemetryPath} | runs=${report.sources.runsLogPath}`);
  if (report.acknowledgedAt) {
    lines.push(`Signals acknowledged up to: ${report.acknowledgedAt}`);
  }

  lines.push(`--- Hook Interventions (${report.hooks.totalInterventions}) ---`);
  const actionable = Object.entries(report.hooks.actionableGuards).sort((a, b) => b[1] - a[1]);
  const advisory = Object.entries(report.hooks.advisoryGuards).sort((a, b) => b[1] - a[1]);
  if (actionable.length === 0 && advisory.length === 0) {
    lines.push("No hook interventions recorded.");
  } else {
    for (const [guard, count] of actionable) lines.push(`- [actionable] ${guard}: ${count}`);
    for (const [guard, count] of advisory) lines.push(`- [advisory]   ${guard}: ${count}`);
  }
  const repoEntries = Object.entries(report.hooks.byRepo ?? {}).sort((a, b) => b[1] - a[1]);
  if (repoEntries.length > 0) {
    lines.push(`By repo: ${repoEntries.map(([r, c]) => `${r}=${c}`).join(", ")}`);
  }

  lines.push(`--- Pipeline Runs (${report.runs.totalRuns}) ---`);
  const pipelines = Object.entries(report.runs.byPipeline ?? {}).sort((a, b) => b[1].runs - a[1].runs);
  if (pipelines.length === 0) {
    lines.push("No pipeline runs recorded yet.");
  } else {
    for (const [name, s] of pipelines) {
      lines.push(
        `- ${name}: runs=${s.runs}, avgRounds=${s.avgRounds}, requestChanges=${s.requestChanges}, aborted=${s.aborted}, humanCatches=${s.humanCatches}`,
      );
    }
  }

  lines.push(`--- Recurring Signals (${report.feedbackCandidates.length}) ---`);
  if (report.feedbackCandidates.length === 0) {
    lines.push("No recurring signals crossed threshold.");
  } else {
    for (const c of report.feedbackCandidates) {
      lines.push(`- ${c.signalType} on ${c.component} (count=${c.metrics.count}, ide=${c.environment.ide})`);
    }
  }

  lines.push("--- Cross-IDE Sync Parity ---");
  if (report.parity.installations.length === 0) {
    lines.push("No global installations detected.");
  } else if (report.parity.drifted) {
    lines.push(
      `[WARN] Drift detected: ${report.parity.installations.map((i) => `${i.id}(v${i.catalogVersion ?? "?"},${i.hookGuardHash ?? "no-hook"})`).join(", ")}`,
    );
  } else {
    lines.push(
      `[OK] ${report.parity.installations.length} installation(s) in sync (${report.parity.installations.map((i) => i.id).join(", ")})`,
    );
  }

  const recommendations = report.recommendations ?? [];
  if (recommendations.length > 0) {
    lines.push(`--- Actionable Recommendations (${recommendations.length}) ---`);
    for (const rec of recommendations) lines.push(`- ${rec}`);
  }

  return lines.join("\n");
}

async function main() {
  const args = process.argv.slice(2);
  const asJson = args.includes("--json");
  const getFlagValue = (flag) => {
    const idx = args.indexOf(flag);
    return idx !== -1 && args[idx + 1] ? args[idx + 1] : null;
  };
  if (args.includes("--ack-signals")) {
    const { acknowledgeSignals } = await import("./hook-guard.mjs");
    const ack = acknowledgeSignals({ repo: getFlagValue("--repo") });
    if (asJson) {
      console.log(JSON.stringify(ack, null, 2));
    } else {
      console.log(`ACKNOWLEDGED: signals for scope='${ack.scope}' up to ${ack.acknowledgedAt} -> ${ack.ackPath}`);
    }
    return 0;
  }
  if (args.includes("--diagnose-hooks")) {
    const report = diagnoseHooks({ root: ROOT });
    if (asJson) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(formatDiagnoseHooks(report));
    }
    return 0;
  }
  if (args.includes("--insights")) {
    const report = await collectInsights({
      root: ROOT,
      repo: getFlagValue("--repo"),
      cwd: process.cwd(),
    });
    if (asJson) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(formatInsights(report));
    }
    return 0;
  }
  const contextPath = getFlagValue("--context");
  const policyPath = getFlagValue("--policy");

  const result = runDoctor({ root: ROOT, contextPath, policyPath });
  if (asJson) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log("=== Federated AI Skills Doctor ===");
    for (const c of result.checks) {
      const tag = `[${c.status}]`.padEnd(12);
      console.log(`${tag} ${c.name}: ${c.detail}`);
    }
    if (!result.ok && result.checks.some((c) => c.name === "ide-hooks" && c.status === "FAIL")) {
      console.log("\nTip: run `node ~/.agents/scripts/doctor.mjs --diagnose-hooks` for full hook debug output.");
    }
  }
  return result.ok ? 0 : 1;
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  const entry = resolve(process.argv[1]);
  const self = fileURLToPath(import.meta.url);
  return process.platform === "win32" ? entry.toLowerCase() === self.toLowerCase() : entry === self;
})();
if (isMain) {
  process.exit(await main());
}
