#!/usr/bin/env node
/**
 * Auto-discover installed AI coding tools in the user's home directory (~)
 * and perform a clean global installation of federated-ai-skills & agents.
 *
 * Supported tools:
 * - antigravity (~/.gemini/config)
 * - gemini-cli  (~/.gemini)
 * - universal   (~/.agents)
 * - copilot     (~/.copilot)
 * - claude      (~/.claude)
 * - cursor      (~/.cursor)
 * - codex       (~/.codex)
 */

import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseContextYaml } from "./check-context.mjs";
import { checkIdeHooksHealth } from "./doctor.mjs";
import { resolveBody } from "./export-ide.mjs";
import {
  buildAntigravityHooksConfig,
  buildClaudeHooksConfig,
  buildCodexHooksConfig,
  buildCopilotHooksConfig,
  buildCursorHooksConfig,
  buildGeminiCliHooksConfig,
  renderAgentForTool,
  renderSkillMarkdown,
} from "./install-renderers.mjs";
import { findSkillAndAgentFiles, parseFrontmatter, ROOT } from "./validate-repo.mjs";

const MANIFEST_FILENAME = ".federated-ai-skills-manifest.json";
const DEFAULT_REMOTE = "https://github.com/odeivdson/federated-ai-skills.git";
const DEFAULT_BRANCH = "main";

const TOOL_DEFINITIONS = [
  {
    id: "antigravity",
    label: "Antigravity",
    markers: [".gemini/config", ".gemini/antigravity", ".antigravity-ide"],
    targetRelDir: ".gemini/config",
  },
  {
    id: "gemini-cli",
    label: "Gemini CLI",
    markers: [".gemini/settings.json"],
    targetRelDir: ".gemini",
  },
  {
    id: "copilot",
    label: "GitHub Copilot",
    markers: [".copilot"],
    targetRelDir: ".copilot",
  },
  {
    id: "claude",
    label: "Claude Code",
    markers: [".claude"],
    targetRelDir: ".claude",
  },
  {
    id: "cursor",
    label: "Cursor",
    markers: [".cursor"],
    targetRelDir: ".cursor",
  },
  {
    id: "codex",
    label: "OpenAI Codex",
    markers: [".codex"],
    targetRelDir: ".codex",
  },
];

export function readCatalogMetadata(root = ROOT) {
  const summaries = new Map();
  const versions = { skills: {}, agents: {}, mcps: {} };
  const catalogPath = resolve(root, "catalog.json");
  if (!existsSync(catalogPath)) {
    return { catalogVersion: "0.0.0", summaries, versions };
  }

  const catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
  for (const section of ["skills", "agents", "mcps"]) {
    for (const entry of catalog[section] ?? []) {
      if (!entry.name) continue;
      if (entry.summary) summaries.set(entry.name, entry.summary);
      if (entry.version) versions[section][entry.name] = entry.version;
    }
  }

  return {
    catalogVersion: catalog.catalogVersion ?? "0.0.0",
    summaries,
    versions,
  };
}

export function loadCatalogSummaries(root = ROOT) {
  return readCatalogMetadata(root).summaries;
}

function readGitMetadata(root = ROOT) {
  const tryGit = (args) => {
    try {
      return execFileSync("git", ["-C", root, ...args], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      }).trim();
    } catch {
      return "";
    }
  };

  return {
    gitRemote: tryGit(["remote", "get-url", "origin"]) || DEFAULT_REMOTE,
    gitBranch: tryGit(["branch", "--show-current"]) || DEFAULT_BRANCH,
    gitCommit: tryGit(["rev-parse", "HEAD"]) || null,
  };
}

function findVisualStudioCopilotDir(homeDir = homedir(), localAppData = undefined) {
  const candidates = [];
  if (typeof localAppData === "string" && localAppData.trim()) {
    candidates.push(join(localAppData.trim(), "Microsoft", "VisualStudio", "CopilotCli"));
  } else {
    if (process.platform === "win32" && process.env.LOCALAPPDATA?.trim()) {
      candidates.push(join(process.env.LOCALAPPDATA.trim(), "Microsoft", "VisualStudio", "CopilotCli"));
    }
    candidates.push(join(homeDir, "AppData", "Local", "Microsoft", "VisualStudio", "CopilotCli"));
  }
  return candidates.find((dir) => existsSync(dir)) ?? null;
}

export function discoverInstalledTools(homeDir = homedir(), { localAppData } = {}) {
  const discovered = [];

  for (const def of TOOL_DEFINITIONS) {
    let matchedMarker = def.markers.find((rel) => existsSync(join(homeDir, rel)));
    if (!matchedMarker && def.id === "copilot") {
      const vsCopilotDir = findVisualStudioCopilotDir(homeDir, localAppData);
      if (vsCopilotDir) matchedMarker = "VisualStudio/CopilotCli";
    }
    if (matchedMarker) {
      discovered.push({
        id: def.id,
        label: def.label,
        detectedBy: matchedMarker,
        targetDir: join(homeDir, def.targetRelDir),
      });
    }
  }

  const hasUniversalDir = existsSync(join(homeDir, ".agents"));
  if (hasUniversalDir || discovered.length > 0) {
    discovered.push({
      id: "universal",
      label: "Universal Agent Skills (~/.agents)",
      detectedBy: hasUniversalDir ? ".agents" : "compatible-tool-detected",
      targetDir: join(homeDir, ".agents"),
    });
  }

  return discovered;
}

function getTargetDirForTool(toolId, homeDir) {
  if (toolId === "universal") return join(homeDir, ".agents");
  const def = TOOL_DEFINITIONS.find((d) => d.id === toolId);
  if (!def) throw new Error(`Unsupported tool target: ${toolId}`);
  return join(homeDir, def.targetRelDir);
}

function readManifestData(manifestPath) {
  if (!existsSync(manifestPath)) {
    return {
      managedFiles: [],
      managedExtraFiles: [],
      managedHookKeys: [],
      managedClaudeHooks: false,
      managedHooksFormat: null,
    };
  }
  try {
    const parsed = JSON.parse(readFileSync(manifestPath, "utf8"));
    return {
      managedFiles: Array.isArray(parsed.managedFiles) ? parsed.managedFiles : [],
      managedExtraFiles: Array.isArray(parsed.managedExtraFiles) ? parsed.managedExtraFiles : [],
      managedHookKeys: Array.isArray(parsed.managedHookKeys) ? parsed.managedHookKeys : [],
      managedClaudeHooks: Boolean(parsed.managedClaudeHooks),
      managedHooksFormat: typeof parsed.managedHooksFormat === "string" ? parsed.managedHooksFormat : null,
    };
  } catch {
    return {
      managedFiles: [],
      managedExtraFiles: [],
      managedHookKeys: [],
      managedClaudeHooks: false,
      managedHooksFormat: null,
    };
  }
}

function readJsonObject(filePath) {
  if (!existsSync(filePath)) return {};
  try {
    const parsed = JSON.parse(readFileSync(filePath, "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function isManagedHookEntry(entry) {
  const hasManagedCmd = (cmd) =>
    typeof cmd === "string" && cmd.replaceAll("\\", "/").includes("scripts/hook-guard.mjs");
  if (hasManagedCmd(entry?.command)) {
    return true;
  }
  const handlers = Array.isArray(entry?.hooks) ? entry.hooks : [];
  return handlers.some((h) => hasManagedCmd(h?.command));
}

function mergeNestedHooksFile(filePath, managedEventMap, { rootDefaults = {}, strictHooksRoot = false } = {}) {
  const baseObj = strictHooksRoot ? {} : { ...readJsonObject(filePath) };
  const rawExisting = readJsonObject(filePath);
  const existingHooks =
    rawExisting.hooks && typeof rawExisting.hooks === "object" && !Array.isArray(rawExisting.hooks)
      ? { ...rawExisting.hooks }
      : {};
  for (const [eventName, entries] of Object.entries(managedEventMap)) {
    const prev = Array.isArray(existingHooks[eventName]) ? existingHooks[eventName] : [];
    const preserved = prev.filter((item) => !isManagedHookEntry(item));
    existingHooks[eventName] = [...preserved, ...entries];
  }
  const output = { ...rootDefaults, ...baseObj, hooks: existingHooks };
  writeFileSync(filePath, `${JSON.stringify(output, null, 2)}\n`, "utf8");
}

function removeNestedHooksFile(filePath, { ignoreRootKeys = [] } = {}) {
  if (!existsSync(filePath)) return;
  const data = { ...readJsonObject(filePath) };
  if (!data.hooks || typeof data.hooks !== "object" || Array.isArray(data.hooks)) return;
  const nextHooks = {};
  for (const [eventName, entries] of Object.entries(data.hooks)) {
    if (!Array.isArray(entries)) {
      nextHooks[eventName] = entries;
      continue;
    }
    const remaining = entries.filter((item) => !isManagedHookEntry(item));
    if (remaining.length > 0) {
      nextHooks[eventName] = remaining;
    }
  }
  if (Object.keys(nextHooks).length === 0) {
    delete data.hooks;
  } else {
    data.hooks = nextHooks;
  }
  const remainingUserKeys = Object.keys(data).filter((k) => !ignoreRootKeys.includes(k));
  if (remainingUserKeys.length === 0) {
    rmSync(filePath, { force: true });
  } else {
    writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  }
}

export function installForTool(
  toolId,
  homeDir = homedir(),
  { root = ROOT, contextValues = {}, dryRun = false, clean = true, localAppData } = {},
) {
  const targetDir = getTargetDirForTool(toolId, homeDir);
  const manifestPath = join(targetDir, MANIFEST_FILENAME);
  const { catalogVersion, summaries, versions } = readCatalogMetadata(root);
  const gitMeta = readGitMetadata(root);
  const artifacts = findSkillAndAgentFiles(root);

  const plannedWrites = [];

  for (const { path, kind } of artifacts) {
    const { fm, body } = parseFrontmatter(readFileSync(path, "utf8"));
    const resolved = resolveBody(body, fm, contextValues, { warnOnUnresolved: false });
    const description = summaries.get(fm.name) ?? `Federated ${kind}: ${fm.name}`;
    const meta = {
      version: fm.version ?? "1.0.0",
      catalogVersion,
      gitRemote: gitMeta.gitRemote,
    };

    if (kind === "skill") {
      const dest = join(targetDir, "skills", fm.name, "SKILL.md");
      plannedWrites.push({
        path: dest,
        content: renderSkillMarkdown(fm.name, description, resolved, meta),
      });
      const refsDir = join(dirname(path), "references");
      if (existsSync(refsDir)) {
        for (const refFile of readdirSync(refsDir)) {
          if (!refFile.endsWith(".md")) continue;
          plannedWrites.push({
            path: join(targetDir, "skills", fm.name, "references", refFile),
            content: readFileSync(join(refsDir, refFile), "utf8"),
          });
        }
      }
      continue;
    }

    // Agents
    if (toolId === "antigravity") {
      plannedWrites.push({
        path: join(targetDir, "agents", `${fm.name}.md`),
        content: renderAgentForTool(toolId, fm.name, description, resolved, meta),
      });
      if (fm.name === "engineering-orchestrator") {
        plannedWrites.push({
          path: join(targetDir, "rules", "federated-engineering-orchestrator.md"),
          content: renderAgentForTool(toolId, fm.name, description, resolved, meta),
        });
      }
    } else if (toolId === "copilot") {
      plannedWrites.push({
        path: join(targetDir, "agents", `${fm.name}.agent.md`),
        content: renderAgentForTool(toolId, fm.name, description, resolved, meta),
      });
    } else if (toolId === "cursor") {
      plannedWrites.push({
        path: join(targetDir, "rules", `federated-${fm.name}.mdc`),
        content: renderAgentForTool(toolId, fm.name, description, resolved, meta),
      });
    } else if (toolId === "claude" || toolId === "universal" || toolId === "gemini-cli") {
      plannedWrites.push({
        path: join(targetDir, "agents", `${fm.name}.md`),
        content: renderAgentForTool(toolId, fm.name, description, resolved, meta),
      });
    } else if (toolId === "codex") {
      plannedWrites.push({
        path: join(targetDir, "agents", `${fm.name}.md`),
        content: renderAgentForTool(toolId, fm.name, description, resolved, meta),
      });
      if (fm.name === "engineering-orchestrator") {
        plannedWrites.push({
          path: join(targetDir, "AGENTS.md"),
          content: renderAgentForTool(toolId, fm.name, description, resolved, meta),
        });
      }
    }
  }

  const catalogSrc = resolve(root, "catalog.json");
  if (existsSync(catalogSrc)) {
    plannedWrites.push({
      path: join(targetDir, "federated-catalog.json"),
      content: readFileSync(catalogSrc, "utf8"),
    });
  }

  const guardrailsSrc = resolve(root, "docs", "orchestrator-guardrails.md");
  if (existsSync(guardrailsSrc)) {
    plannedWrites.push({
      path: join(targetDir, "docs", "orchestrator-guardrails.md"),
      content: readFileSync(guardrailsSrc, "utf8"),
    });
  }

  const templatesDir = resolve(root, "templates");
  if (existsSync(templatesDir)) {
    for (const file of readdirSync(templatesDir)) {
      if (!file.endsWith(".md") && !file.endsWith(".html") && !file.endsWith(".template") && !file.endsWith(".json")) continue;
      plannedWrites.push({
        path: join(targetDir, "templates", file),
        content: readFileSync(join(templatesDir, file), "utf8"),
      });
    }
  }

  const UTILITY_SCRIPTS = [
    "analyze-sql-proc.mjs",
    "artifact-path.mjs",
    "check-bpmn.mjs",
    "check-context.mjs",
    "check-db-migration.mjs",
    "check-deps.mjs",
    "check-iac.mjs",
    "check-repo-hygiene.mjs",
    "diff-bpmn-summary.mjs",
    "diff-contracts.mjs",
    "doctor.mjs",
    "doctor-diagnose.mjs",
    "hook-guard.mjs",
    "hook-large-read.mjs",
    "hook-protocols.mjs",
    "hook-remediation.mjs",
    "hook-safety.mjs",
    "hook-telemetry.mjs",
    "jira-sync.mjs",
    "log-digest.mjs",
    "parse-test-results-xray.mjs",
    "pr-triage.mjs",
    "prove-change.mjs",
    "repo-snapshot.mjs",
    "scan-god-classes.mjs",
    "trace-service-flow.mjs",
    "trace-service-flow-format.mjs",
    "validate-repo.mjs",
    "verify-evidence.mjs",
    "extract-versions.mjs",
    "feedback-reporter.mjs",
    "run-log.mjs",
  ];
  for (const scriptName of UTILITY_SCRIPTS) {
    const scriptSrc = resolve(root, "scripts", scriptName);
    if (existsSync(scriptSrc)) {
      plannedWrites.push({
        path: join(targetDir, "scripts", scriptName),
        content: readFileSync(scriptSrc, "utf8"),
      });
    }
  }

  for (const schemaName of ["feedback-event.schema.json", "hook-permissions.json", "mcp-profiles.json"]) {
    const schemaSrc = resolve(root, "schemas", schemaName);
    if (existsSync(schemaSrc)) {
      plannedWrites.push({
        path: join(targetDir, "schemas", schemaName),
        content: readFileSync(schemaSrc, "utf8"),
      });
    }
  }

  const updaterSrc = resolve(root, "scripts", "check-updates.mjs");
  if (existsSync(updaterSrc)) {
    const updaterContent = readFileSync(updaterSrc, "utf8");
    const universalUpdaterDest = join(homeDir, ".agents", "federated-update.mjs");
    if (toolId === "universal" || toolId === "antigravity") {
      plannedWrites.push({
        path: join(targetDir, "federated-update.mjs"),
        content: updaterContent,
      });
    }
    if (toolId !== "universal" && !dryRun) {
      mkdirSync(dirname(universalUpdaterDest), { recursive: true });
      writeFileSync(universalUpdaterDest, updaterContent, "utf8");
    }
  }

  const hookScriptPath = join(targetDir, "scripts", "hook-guard.mjs");
  const managedExtraFiles = [];
  if (toolId === "copilot") {
    const copilotHooksJson = `${JSON.stringify(buildCopilotHooksConfig(hookScriptPath), null, 2)}\n`;
    plannedWrites.push({
      path: join(targetDir, "hooks", "federated-ai-skills.json"),
      content: copilotHooksJson,
    });
    const vsCopilotDir = findVisualStudioCopilotDir(homeDir, localAppData);
    if (vsCopilotDir) {
      managedExtraFiles.push({
        path: join(vsCopilotDir, "hooks", "federated-ai-skills.json"),
        content: copilotHooksJson,
      });
    }
  }

  const nextManagedSet = new Set(plannedWrites.map((w) => w.path));
  const nextExtraSet = new Set(managedExtraFiles.map((w) => w.path));
  const resolvedTarget = resolve(targetDir);
  const previousManifest = clean
    ? readManifestData(manifestPath)
    : { managedFiles: [], managedExtraFiles: [], managedHookKeys: [] };
  const removed = previousManifest.managedFiles.filter((oldPath) => {
    const resolvedOld = resolve(oldPath);
    const isInside = resolvedOld.startsWith(`${resolvedTarget}${sep}`);
    return isInside && !nextManagedSet.has(oldPath) && existsSync(oldPath);
  });
  const removedExtra = (previousManifest.managedExtraFiles ?? []).filter(
    (oldPath) => !nextExtraSet.has(oldPath) && existsSync(oldPath),
  );

  const managedHooks = toolId === "antigravity" ? buildAntigravityHooksConfig() : null;
  const managedHookKeys = managedHooks ? Object.keys(managedHooks) : [];
  const managedHooksFormat =
    toolId === "claude" || toolId === "codex" || toolId === "cursor" || toolId === "gemini-cli" ? toolId : null;
  const managedClaudeHooks = toolId === "claude";

  if (!dryRun) {
    for (const oldPath of [...removed, ...removedExtra]) {
      rmSync(oldPath, { force: true });
    }
    for (const item of [...plannedWrites, ...managedExtraFiles]) {
      mkdirSync(dirname(item.path), { recursive: true });
      writeFileSync(item.path, item.content, "utf8");
    }
    mkdirSync(targetDir, { recursive: true });

    if (managedHooks) {
      const hooksPath = join(targetDir, "hooks.json");
      const mergedHooks = { ...readJsonObject(hooksPath) };
      for (const staleKey of previousManifest.managedHookKeys) {
        if (!Object.hasOwn(managedHooks, staleKey)) {
          delete mergedHooks[staleKey];
        }
      }
      Object.assign(mergedHooks, managedHooks);
      writeFileSync(hooksPath, `${JSON.stringify(mergedHooks, null, 2)}\n`, "utf8");
    }

    if (managedHooksFormat === "claude") {
      mergeNestedHooksFile(join(targetDir, "settings.json"), buildClaudeHooksConfig(hookScriptPath));
    } else if (managedHooksFormat === "gemini-cli") {
      mergeNestedHooksFile(join(targetDir, "settings.json"), buildGeminiCliHooksConfig(hookScriptPath));
    } else if (managedHooksFormat === "codex") {
      mergeNestedHooksFile(join(targetDir, "hooks.json"), buildCodexHooksConfig(hookScriptPath), {
        strictHooksRoot: true,
      });
    } else if (managedHooksFormat === "cursor") {
      mergeNestedHooksFile(join(targetDir, "hooks.json"), buildCursorHooksConfig(hookScriptPath), {
        rootDefaults: { version: 1 },
      });
    }

    writeFileSync(
      manifestPath,
      `${JSON.stringify(
        {
          installedAt: new Date().toISOString(),
          catalogVersion,
          gitRemote: gitMeta.gitRemote,
          gitBranch: gitMeta.gitBranch,
          gitCommit: gitMeta.gitCommit,
          versions,
          managedFiles: [...nextManagedSet],
          managedExtraFiles: [...nextExtraSet],
          managedHookKeys,
          managedClaudeHooks,
          managedHooksFormat,
        },
        null,
        2,
      )}\n`,
      "utf8",
    );
  }

  return {
    toolId,
    targetDir,
    written: [...plannedWrites, ...managedExtraFiles].map((w) => w.path),
    removed: [...removed, ...removedExtra],
    managedHookKeys,
    managedClaudeHooks,
    managedHooksFormat,
  };
}

function cleanStaleMcpsFiles(srcDir, destDir) {
  if (!existsSync(destDir)) return;
  for (const entry of readdirSync(destDir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".env") continue;
    const destPath = join(destDir, entry.name);
    const srcPath = join(srcDir, entry.name);
    if (!existsSync(srcPath)) {
      rmSync(destPath, { recursive: true, force: true });
    } else if (entry.isDirectory()) {
      cleanStaleMcpsFiles(srcPath, destPath);
    }
  }
}

export function installMcps(homeDir = homedir(), { root = ROOT, dryRun = false, buildMcps = false } = {}) {
  const srcMcpsDir = resolve(root, "mcps");
  const destMcpsDir = join(homeDir, ".agents", "mcps");
  const configPath = join(homeDir, ".agents", "mcp-config.json");

  if (!existsSync(srcMcpsDir)) {
    return { targetDir: destMcpsDir, configPath: null, copied: false };
  }

  if (!dryRun) {
    mkdirSync(destMcpsDir, { recursive: true });
    cleanStaleMcpsFiles(srcMcpsDir, destMcpsDir);
    cpSync(srcMcpsDir, destMcpsDir, {
      recursive: true,
      force: true,
      filter: (src) => {
        const normalized = src.replaceAll("/", sep);
        return !normalized.includes(`${sep}node_modules`) && !normalized.endsWith(`${sep}.env`);
      },
    });

    const exampleCfgPath = resolve(srcMcpsDir, "mcp-config.example.json");
    if (existsSync(exampleCfgPath)) {
      const cfg = JSON.parse(readFileSync(exampleCfgPath, "utf8"));
      for (const server of Object.values(cfg.mcpServers ?? {})) {
        server.args = (server.args ?? []).map((arg) =>
          arg.startsWith("mcps/") ? join(homeDir, ".agents", arg).replaceAll("\\", "/") : arg,
        );
      }
      writeFileSync(configPath, `${JSON.stringify(cfg, null, 2)}\n`, "utf8");
    }

    if (buildMcps) {
      const npmCli = resolve(dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js");
      const runNpm = (npmArgs) =>
        existsSync(npmCli)
          ? spawnSync(process.execPath, [npmCli, ...npmArgs], { cwd: destMcpsDir, stdio: "inherit" })
          : spawnSync("npm", npmArgs, { cwd: destMcpsDir, stdio: "inherit", shell: process.platform === "win32" });

      const installArgs = existsSync(join(destMcpsDir, "package-lock.json")) ? ["ci"] : ["install"];
      const npmInstall = runNpm(installArgs);
      if (npmInstall.status !== 0) {
        const detail = npmInstall.error ? ` (${npmInstall.error.message})` : "";
        throw new Error(`MCP npm ${installArgs[0]} failed with exit code ${npmInstall.status}${detail}`);
      }
      const npmBuild = runNpm(["run", "build"]);
      if (npmBuild.status !== 0) {
        const detail = npmBuild.error ? ` (${npmBuild.error.message})` : "";
        throw new Error(`MCP npm run build failed with exit code ${npmBuild.status}${detail}`);
      }
    }
  }

  return {
    targetDir: destMcpsDir,
    configPath: existsSync(resolve(srcMcpsDir, "mcp-config.example.json")) ? configPath : null,
    copied: true,
  };
}

export function loadMcpProfile(profileName, root = ROOT) {
  if (!profileName || profileName === "full") return null;
  const profilesPath = resolve(root, "schemas", "mcp-profiles.json");
  if (!existsSync(profilesPath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(profilesPath, "utf8"));
    const allowed = parsed?.profiles?.[profileName];
    return Array.isArray(allowed) ? new Set(allowed) : null;
  } catch {
    return null;
  }
}

export function syncMcpConfigs(
  homeDir = homedir(),
  { root = ROOT, targets = ["copilot", "cursor", "claude"], profile = null, dryRun = false } = {},
) {
  const generatedPath = join(homeDir, ".agents", "mcp-config.json");
  const examplePath = resolve(root, "mcps", "mcp-config.example.json");
  let sourceServers = {};
  if (existsSync(generatedPath)) {
    sourceServers = JSON.parse(readFileSync(generatedPath, "utf8"))?.mcpServers ?? {};
  } else if (existsSync(examplePath)) {
    const cfg = JSON.parse(readFileSync(examplePath, "utf8"));
    for (const [name, server] of Object.entries(cfg.mcpServers ?? {})) {
      sourceServers[name] = {
        ...server,
        args: (server.args ?? []).map((arg) =>
          arg.startsWith("mcps/") ? join(homeDir, ".agents", arg).replaceAll("\\", "/") : arg,
        ),
      };
    }
  } else {
    return { synced: [], skipped: [], profile: profile || "full" };
  }

  const allowedSet = loadMcpProfile(profile, root);
  if (allowedSet) {
    sourceServers = Object.fromEntries(
      Object.entries(sourceServers).filter(([name]) => allowedSet.has(name)),
    );
  }

  const targetDefs = {
    copilot: { file: join(homeDir, ".copilot", "mcp-config.json"), key: "mcpServers" },
    cursor: { file: join(homeDir, ".cursor", "mcp.json"), key: "mcpServers" },
    claude: { file: join(homeDir, ".claude.json"), key: "mcpServers" },
    antigravity: { file: join(homeDir, ".gemini", "antigravity", "mcp_config.json"), key: "mcpServers" },
    gemini: { file: join(homeDir, ".gemini", "settings.json"), key: "mcpServers" },
    codex: { file: join(homeDir, ".codex", "mcp.json"), key: "mcpServers" },
    vscode: { file: resolve(root, ".vscode", "mcp.json"), key: "servers" },
  };

  const synced = [];
  const skipped = [];
  for (const id of targets) {
    const def = targetDefs[id];
    if (!def) continue;
    const { file, key } = def;
    let existing = {};
    if (existsSync(file)) {
      try {
        existing = JSON.parse(readFileSync(file, "utf8"));
      } catch {
        skipped.push({ id, file, reason: "invalid-json" });
        continue;
      }
    }
    const existingServers = existing?.[key] && typeof existing[key] === "object" ? { ...existing[key] } : {};
    const added = [];
    for (const [name, serverDef] of Object.entries(sourceServers)) {
      if (!(name in existingServers)) {
        existingServers[name] = serverDef;
        added.push(name);
      }
    }
    if (!dryRun && added.length > 0) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, `${JSON.stringify({ ...existing, [key]: existingServers }, null, 2)}\n`, "utf8");
    }
    synced.push({ id, file, key, added });
  }
  return { synced, skipped, profile: profile || "full" };
}

export function getInstallStatus(toolId, homeDir = homedir(), { root = ROOT } = {}) {
  const targetDir = getTargetDirForTool(toolId, homeDir);
  const manifestPath = join(targetDir, MANIFEST_FILENAME);
  const { managedFiles } = readManifestData(manifestPath);
  const missing = managedFiles.filter((p) => !existsSync(p));
  const catalogPath = resolve(root, "catalog.json");
  const installedCatalogPath = join(targetDir, "federated-catalog.json");
  const sourceCatalogVersion = existsSync(catalogPath)
    ? (JSON.parse(readFileSync(catalogPath, "utf8")).catalogVersion ?? null)
    : null;
  const installedCatalogVersion = existsSync(installedCatalogPath)
    ? (JSON.parse(readFileSync(installedCatalogPath, "utf8")).catalogVersion ?? null)
    : null;
  return {
    toolId,
    targetDir,
    installed: existsSync(manifestPath) || managedFiles.length > 0,
    managedCount: managedFiles.length,
    missingCount: missing.length,
    missing,
    installedCatalogVersion,
    sourceCatalogVersion,
    upToDate:
      sourceCatalogVersion !== null &&
      installedCatalogVersion === sourceCatalogVersion &&
      missing.length === 0,
  };
}

export function uninstallForTool(toolId, homeDir = homedir(), { dryRun = false } = {}) {
  const targetDir = getTargetDirForTool(toolId, homeDir);
  const manifestPath = join(targetDir, MANIFEST_FILENAME);
  const resolvedTarget = resolve(targetDir);
  const { managedFiles, managedExtraFiles, managedHookKeys, managedClaudeHooks, managedHooksFormat } =
    readManifestData(manifestPath);
  const removed = [];
  for (const oldPath of managedFiles) {
    const resolvedOld = resolve(oldPath);
    if (!resolvedOld.startsWith(`${resolvedTarget}${sep}`)) continue;
    if (!existsSync(oldPath)) continue;
    if (!dryRun) rmSync(oldPath, { force: true });
    removed.push(oldPath);
  }
  for (const extraPath of managedExtraFiles) {
    if (!extraPath.endsWith(`${sep}federated-ai-skills.json`) && !extraPath.endsWith("/federated-ai-skills.json")) {
      continue;
    }
    if (!existsSync(extraPath)) continue;
    if (!dryRun) rmSync(extraPath, { force: true });
    removed.push(extraPath);
  }
  if (managedHookKeys.length > 0) {
    const hooksPath = join(targetDir, "hooks.json");
    if (existsSync(hooksPath) && !dryRun) {
      const existing = { ...readJsonObject(hooksPath) };
      for (const key of managedHookKeys) {
        delete existing[key];
      }
      if (Object.keys(existing).length === 0) {
        rmSync(hooksPath, { force: true });
      } else {
        writeFileSync(hooksPath, `${JSON.stringify(existing, null, 2)}\n`, "utf8");
      }
    }
  }
  const effectiveFormat = managedHooksFormat ?? (managedClaudeHooks ? "claude" : null);
  if (effectiveFormat && !dryRun) {
    if (effectiveFormat === "claude" || effectiveFormat === "gemini-cli") {
      removeNestedHooksFile(join(targetDir, "settings.json"));
    } else if (effectiveFormat === "codex") {
      removeNestedHooksFile(join(targetDir, "hooks.json"));
    } else if (effectiveFormat === "cursor") {
      removeNestedHooksFile(join(targetDir, "hooks.json"), { ignoreRootKeys: ["version"] });
    }
  }
  if (!dryRun && existsSync(manifestPath)) rmSync(manifestPath, { force: true });
  return {
    toolId,
    targetDir,
    removed,
    removedHookKeys: managedHookKeys,
    removedClaudeHooks: managedClaudeHooks,
    removedHooksFormat: effectiveFormat,
  };
}

function printUsage() {
  console.log(
    [
      "Usage: node scripts/install-global.mjs [options]",
      "",
      "Options:",
      "  --dry-run             Discover tools and preview changes without writing",
      "  --list                Only list discovered tools and exit",
      "  --status              Show installed catalog version and missing managed files (read-only)",
      "  --uninstall           Remove only manifest-managed files for selected targets",
      "  --targets <a,b>       Comma-separated tool IDs (antigravity,gemini-cli,universal,copilot,claude,cursor,codex)",
      "  --all                 Install for all supported tools + copy & build bundled MCPs",
      "  --context <yaml>      Optional context YAML file to pre-resolve placeholders",
      "  --home <dir>          Override home directory (defaults to os.homedir())",
      "  --no-clean            Keep previously installed managed files not in current catalog",
      "  --no-mcps             Skip copying mcps/ into ~/.agents/mcps",
      "  --build-mcps          Run npm ci/install && npm run build inside ~/.agents/mcps",
      "  --sync-mcp            Merge missing bundled MCP servers into IDE configs (copilot, cursor, claude, antigravity, gemini, codex, vscode)",
      "  --profile <name>      Optional MCP profile for --sync-mcp (core, jira, backend, data, ops, full)",
      "  --print-mcp           Print generated ~/.agents/mcp-config.json to stdout",
      "  -h, --help            Show this help",
    ].join("\n"),
  );
}

export function formatLogTimestamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  const offsetMin = -date.getTimezoneOffset();
  const sign = offsetMin >= 0 ? "+" : "-";
  const absOffset = Math.abs(offsetMin);
  const offset = `${sign}${pad(Math.floor(absOffset / 60))}:${pad(absOffset % 60)}`;
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())} ${offset}`;
}

function logInfo(message) {
  console.log(`[${formatLogTimestamp()}] ${message}`);
}

function logError(message) {
  console.error(`[${formatLogTimestamp()}] ${message}`);
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    printUsage();
    return 0;
  }

  const getArg = (flag) => {
    const i = args.indexOf(flag);
    return i !== -1 ? args[i + 1] : undefined;
  };

  const dryRun = args.includes("--dry-run");
  const listOnly = args.includes("--list");
  const statusOnly = args.includes("--status");
  const uninstallMode = args.includes("--uninstall");
  const clean = !args.includes("--no-clean");
  const installAll = args.includes("--all");
  const skipMcps = args.includes("--no-mcps");
  const buildMcps = args.includes("--build-mcps") || (installAll && !skipMcps);
  const syncMcp = args.includes("--sync-mcp");
  const printMcp = args.includes("--print-mcp");
  const mcpProfile = getArg("--profile");

  const homeDir = getArg("--home") ? resolve(getArg("--home")) : homedir();
  const targetsArg = getArg("--targets");
  const ctxFile = getArg("--context");

  let contextValues = {};
  if (ctxFile) {
    const resolvedCtx = existsSync(resolve(ctxFile)) ? resolve(ctxFile) : resolve(ROOT, ctxFile);
    if (!existsSync(resolvedCtx)) {
      logError(`ERROR: Context file not found: ${ctxFile}`);
      return 1;
    }
    contextValues = parseContextYaml(resolvedCtx);
  }

  const discovered = discoverInstalledTools(homeDir);
  const allTargetIds = [...TOOL_DEFINITIONS.map((d) => d.id), "universal"];
  const targetIds = targetsArg
    ? targetsArg
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : installAll
      ? allTargetIds
      : discovered.map((d) => d.id);

  logInfo(`Home directory: ${homeDir}`);
  if (discovered.length === 0) {
    logInfo("Discovered tools: none");
  } else {
    logInfo("Discovered tools:");
    for (const tool of discovered) {
      logInfo(`  - ${tool.id} (${tool.label}) [detected via: ${tool.detectedBy}] -> ${tool.targetDir}`);
    }
  }

  if (listOnly) return 0;

  const effectiveTargets = targetIds.length > 0 ? targetIds : ["universal"];
  if (targetIds.length === 0) {
    logInfo("No IDE-specific directories found; defaulting to 'universal' (~/.agents). Use --targets <a,b> to create specific IDE directories.");
  }

  if (statusOnly) {
    for (const toolId of effectiveTargets) {
      const s = getInstallStatus(toolId, homeDir, { root: ROOT });
      const state = !s.installed ? "not-installed" : s.upToDate ? "up-to-date" : "outdated";
      logInfo(
        `  [${state}] ${s.toolId}: installed=${s.installedCatalogVersion ?? "none"} source=${s.sourceCatalogVersion ?? "unknown"} managed=${s.managedCount} missing=${s.missingCount} (${s.targetDir})`,
      );
    }
    return 0;
  }

  if (uninstallMode) {
    for (const toolId of effectiveTargets) {
      const res = uninstallForTool(toolId, homeDir, { dryRun });
      const modeLabel = dryRun ? "[dry-run] Would remove" : "Removed";
      logInfo(`${modeLabel} ${res.removed.length} managed file(s) for '${res.toolId}' from ${res.targetDir}.`);
    }
    return 0;
  }

  for (const toolId of effectiveTargets) {
    const res = installForTool(toolId, homeDir, { root: ROOT, contextValues, dryRun, clean });
    const modeLabel = dryRun ? "[dry-run] Would install" : "Installed";
    logInfo(`${modeLabel} ${res.written.length} file(s) for '${res.toolId}' into ${res.targetDir} (removed stale: ${res.removed.length}).`);
  }

  if (!skipMcps) {
    const mcpRes = installMcps(homeDir, { root: ROOT, dryRun, buildMcps });
    if (mcpRes.copied) {
      const modeLabel = dryRun ? "[dry-run] Would install" : "Installed";
      logInfo(`${modeLabel} bundled MCP servers into ${mcpRes.targetDir}${mcpRes.configPath ? ` (config: ${mcpRes.configPath})` : ""}.`);
      if (!dryRun) {
        logInfo(`Next: configure credentials in ${join(mcpRes.targetDir, ".env")} (see .env.example if present) and run: node ${join(homeDir, ".agents", "scripts", "doctor.mjs")}`);
        if (printMcp && mcpRes.configPath && existsSync(mcpRes.configPath)) {
          console.log(readFileSync(mcpRes.configPath, "utf8"));
        }
      }
    }
  }

  if (syncMcp) {
    const syncRes = syncMcpConfigs(homeDir, { root: ROOT, targets: effectiveTargets, profile: mcpProfile, dryRun });
    const modeLabel = dryRun ? "[dry-run] Would sync" : "Synced";
    logInfo(`MCP profile: ${syncRes.profile}`);
    for (const s of syncRes.synced) {
      logInfo(`${modeLabel} MCP config for '${s.id}' -> ${s.file} (added: ${s.added.length > 0 ? s.added.join(", ") : "none — already up-to-date"}).`);
    }
    for (const sk of syncRes.skipped) {
      logInfo(`[WARN] Skipped MCP config for '${sk.id}' (${sk.file}): ${sk.reason}.`);
    }
  }

  if (!dryRun) {
    const hookHealth = checkIdeHooksHealth({ homeDir, root: ROOT });
    if (hookHealth.inspectedCount > 0) {
      if (hookHealth.ok) {
        logInfo(`Hooks health: [OK] (${hookHealth.checked.join(", ")})`);
      } else {
        logInfo(`Hooks health: [FAIL] ${hookHealth.errors.join("; ")}`);
      }
    }
  }

  return 0;
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  const entry = resolve(process.argv[1]);
  const self = fileURLToPath(import.meta.url);
  return process.platform === "win32" ? entry.toLowerCase() === self.toLowerCase() : entry === self;
})();
if (isMain) {
  process.exit(main());
}
