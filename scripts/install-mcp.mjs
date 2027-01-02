/**
 * Bundled MCP server installation, profile filtering, and cross-IDE config sync
 * extracted from scripts/install-global.mjs (zero external dependencies).
 */
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

function debugFailOpen(scope, err) {
  if (process.env.FEDERATED_DEBUG === "1") {
    process.stderr.write(`[federated:debug] ${scope}: ${err?.message ?? err}\n`);
  }
}

const DEFAULT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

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

export function checkMcpNodeVersionWarning(nodeVersion = process.versions.node) {
  const clean = String(nodeVersion).replace(/^v/i, "");
  const major = Number.parseInt(clean.split(".")[0], 10);
  if (Number.isFinite(major) && major < 22) {
    return `WARN: Bundled MCP servers require Node.js >=22 (detected v${clean}); core scripts/CLI still work on Node >=20.`;
  }
  return null;
}

export function installMcps(homeDir = homedir(), { root = DEFAULT_ROOT, dryRun = false, buildMcps = false } = {}) {
  const srcMcpsDir = resolve(root, "mcps");
  const destMcpsDir = join(homeDir, ".agents", "mcps");
  const configPath = join(homeDir, ".agents", "mcp-config.json");

  if (!existsSync(srcMcpsDir)) {
    return { targetDir: destMcpsDir, configPath: null, copied: false };
  }

  const nodeWarn = checkMcpNodeVersionWarning();
  if (nodeWarn) console.warn(nodeWarn);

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

export function loadMcpProfile(profileName, root = DEFAULT_ROOT) {
  if (!profileName || profileName === "full") return null;
  const profilesPath = resolve(root, "schemas", "mcp-profiles.json");
  if (!existsSync(profilesPath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(profilesPath, "utf8"));
    const allowed = parsed?.profiles?.[profileName];
    return Array.isArray(allowed) ? new Set(allowed) : null;
  } catch (err) {
    debugFailOpen("install-mcp:catch1", err);
    return null;
  }
}

export function syncMcpConfigs(
  homeDir = homedir(),
  { root = DEFAULT_ROOT, targets = ["copilot", "cursor", "claude"], profile = null, dryRun = false } = {},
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
      } catch (err) {
        debugFailOpen("install-mcp:catch2", err);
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

if (process.argv[1] && (await import("node:path")).resolve(process.argv[1]).toLowerCase() === (await import("node:url")).fileURLToPath(import.meta.url).toLowerCase()) {
  console.error("Internal helper module. Run: node scripts/install-global.mjs");
  process.exit(1);
}
