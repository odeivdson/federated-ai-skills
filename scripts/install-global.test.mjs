import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { discoverInstalledTools, formatLogTimestamp, getInstallStatus, installForTool, installMcps, syncMcpConfigs, uninstallForTool } from "./install-global.mjs";
import { checkMcpNodeVersionWarning } from "./install-mcp.mjs";
import { buildCopilotHooksConfig, buildYamlFrontmatter } from "./install-renderers.mjs";

describe("install-global", () => {
  it("discovers installed AI tools in home directory and includes universal", () => {
    const fakeHome = mkdtempSync(join(tmpdir(), "fais-home-"));
    const prevLocalAppData = process.env.LOCALAPPDATA;
    process.env.LOCALAPPDATA = join(fakeHome, "AppData", "Local");
    try {
      assert.deepEqual(discoverInstalledTools(fakeHome), []);

      mkdirSync(join(fakeHome, ".gemini", "config"), { recursive: true });
      mkdirSync(join(fakeHome, ".copilot"), { recursive: true });

      const found = discoverInstalledTools(fakeHome);
      const ids = found.map((t) => t.id);
      assert.deepEqual(ids, ["antigravity", "copilot", "universal"]);
    } finally {
      if (prevLocalAppData === undefined) {
        delete process.env.LOCALAPPDATA;
      } else {
        process.env.LOCALAPPDATA = prevLocalAppData;
      }
      rmSync(fakeHome, { recursive: true, force: true });
    }
  });

  it("installs skills with catalog descriptions, orchestrator rules, and cleans stale files", () => {
    const fakeHome = mkdtempSync(join(tmpdir(), "fais-install-"));
    try {
      mkdirSync(join(fakeHome, ".gemini", "config", "skills", "user-custom-skill"), { recursive: true });
      const userSkill = join(fakeHome, ".gemini", "config", "skills", "user-custom-skill", "SKILL.md");
      writeFileSync(userSkill, "# User Custom Skill\n", "utf8");

      // Simulate a stale managed file from an earlier install
      const staleSkillDir = join(fakeHome, ".gemini", "config", "skills", "deprecated-skill");
      mkdirSync(staleSkillDir, { recursive: true });
      const staleFile = join(staleSkillDir, "SKILL.md");
      writeFileSync(staleFile, "# Old\n", "utf8");
      writeFileSync(
        join(fakeHome, ".gemini", "config", ".federated-ai-skills-manifest.json"),
        JSON.stringify({ managedFiles: [staleFile] }),
        "utf8",
      );

      const dry = installForTool("antigravity", fakeHome, { dryRun: true });
      assert.ok(dry.written.length > 0);
      assert.equal(existsSync(staleFile), true);

      const res = installForTool("antigravity", fakeHome);
      assert.equal(existsSync(staleFile), false);
      assert.equal(existsSync(userSkill), true);
      assert.equal(res.removed.length, 1);

      const specSkill = join(fakeHome, ".gemini", "config", "skills", "spec-to-plan", "SKILL.md");
      assert.equal(existsSync(specSkill), true);
      const specContent = readFileSync(specSkill, "utf8");
      assert.match(specContent, /^---\nname: "spec-to-plan"\ndescription: "/);
      assert.match(specContent, /\nversion: "\d+\.\d+\.\d+"\n/);
      assert.match(specContent, /\ncatalog_version: "\d+\.\d+\.\d+"\n/);

      const orchestratorAgent = join(fakeHome, ".gemini", "config", "agents", "engineering-orchestrator.md");
      assert.equal(existsSync(orchestratorAgent), true);
      const orchestratorAgentText = readFileSync(orchestratorAgent, "utf8");
      assert.match(orchestratorAgentText, /\nmainAgent: true\n/);
      assert.match(orchestratorAgentText, /\n {2}- write_file\n/);
      assert.match(orchestratorAgentText, /\n {2}- edit_file\n/);
      assert.match(orchestratorAgentText, /\n {2}- run_command\n/);

      const orchestratorRule = join(fakeHome, ".gemini", "config", "rules", "federated-engineering-orchestrator.md");
      assert.equal(existsSync(orchestratorRule), true);
      assert.match(readFileSync(orchestratorRule, "utf8"), /## Version Check Protocol/);
      const guardrailsDoc = join(fakeHome, ".gemini", "config", "docs", "orchestrator-guardrails.md");
      assert.equal(existsSync(guardrailsDoc), true);
      assert.match(readFileSync(guardrailsDoc, "utf8"), /## 1\. MCP Pre-Flight & Initialization/);
      const prTemplate = join(fakeHome, ".gemini", "config", "templates", "pull_request_template.md");
      assert.equal(existsSync(prTemplate), true);
      assert.match(readFileSync(prTemplate, "utf8"), /## Pull Request Summary/);
      const htmlTemplate = join(fakeHome, ".gemini", "config", "templates", "interactive-report-template.html");
      assert.equal(existsSync(htmlTemplate), true);
      assert.match(readFileSync(htmlTemplate, "utf8"), /BLUF &amp; STAR/);
      const skillRef = join(
        fakeHome,
        ".gemini",
        "config",
        "skills",
        "camunda-bpmn-authority",
        "references",
        "xml-safe-editing-and-validation.md",
      );
      assert.equal(existsSync(skillRef), true);
      assert.match(readFileSync(skillRef, "utf8"), /# XML-Safe Editing/);
      assert.equal(existsSync(join(fakeHome, ".gemini", "config", "scripts", "check-bpmn.mjs")), true);
      assert.equal(existsSync(join(fakeHome, ".gemini", "config", "scripts", "check-context.mjs")), true);
      assert.equal(existsSync(join(fakeHome, ".gemini", "config", "scripts", "check-repo-hygiene.mjs")), true);
      assert.equal(existsSync(join(fakeHome, ".gemini", "config", "scripts", "doctor.mjs")), true);
      assert.equal(existsSync(join(fakeHome, ".gemini", "config", "scripts", "hook-guard.mjs")), true);
      assert.equal(existsSync(join(fakeHome, ".gemini", "config", "scripts", "parse-test-results-xray.mjs")), true);
      assert.equal(existsSync(join(fakeHome, ".gemini", "config", "scripts", "validate-repo.mjs")), true);
      assert.equal(existsSync(join(fakeHome, ".gemini", "config", "templates", "pre-commit-hygiene.template")), true);
      assert.equal(existsSync(join(fakeHome, ".gemini", "config", "templates", "ci-hygiene-gate-azure-devops.yml.template")), true);
      assert.equal(existsSync(join(fakeHome, ".gemini", "config", "templates", "ci-hygiene-gate-github.yml.template")), true);
      assert.equal(existsSync(join(fakeHome, ".gemini", "config", "federated-update.mjs")), true);

      const hooksPath = join(fakeHome, ".gemini", "config", "hooks.json");
      assert.equal(existsSync(hooksPath), true);
      const installedHooks = JSON.parse(readFileSync(hooksPath, "utf8"));
      assert.ok(installedHooks["federated-report-guard"]);
      assert.ok(installedHooks["federated-safety-guard"]);
      assert.ok(installedHooks["federated-evidence-gate"]);
      assert.ok(installedHooks["federated-session-resume"]);

      // Re-install with a pre-existing user hook and verify user hook is preserved across install & uninstall
      installedHooks["user-custom-hook"] = { SessionStart: [{ type: "command", command: "echo ok" }] };
      writeFileSync(hooksPath, JSON.stringify(installedHooks, null, 2), "utf8");
      installForTool("antigravity", fakeHome);
      const mergedHooks = JSON.parse(readFileSync(hooksPath, "utf8"));
      assert.ok(mergedHooks["user-custom-hook"]);
      assert.ok(mergedHooks["federated-report-guard"]);
      assert.ok(mergedHooks["federated-safety-guard"]);

      uninstallForTool("antigravity", fakeHome);
      const afterUninstallHooks = JSON.parse(readFileSync(hooksPath, "utf8"));
      assert.ok(afterUninstallHooks["user-custom-hook"]);
      assert.equal(afterUninstallHooks["federated-report-guard"], undefined);
      assert.equal(afterUninstallHooks["federated-safety-guard"], undefined);
      assert.equal(afterUninstallHooks["federated-evidence-gate"], undefined);
      assert.equal(afterUninstallHooks["federated-session-resume"], undefined);
    } finally {
      rmSync(fakeHome, { recursive: true, force: true });
    }
  });

  it("exports copilot agents and installs Copilot CLI + Visual Studio Professional hooks cleanly", () => {
    const fakeHome = mkdtempSync(join(tmpdir(), "fais-copilot-"));
    const fakeLocalAppData = join(fakeHome, "LocalAppData");
    const vsCopilotDir = join(fakeLocalAppData, "Microsoft", "VisualStudio", "CopilotCli");
    try {
      mkdirSync(vsCopilotDir, { recursive: true });
      const discovered = discoverInstalledTools(fakeHome, { localAppData: fakeLocalAppData });
      assert.ok(discovered.some((t) => t.id === "copilot" && t.detectedBy === "VisualStudio/CopilotCli"));

      installForTool("copilot", fakeHome, { localAppData: fakeLocalAppData });
      assert.equal(existsSync(join(fakeHome, ".copilot", "agents", "engineering-orchestrator.agent.md")), true);
      assert.equal(existsSync(join(fakeHome, ".copilot", "skills", "test-edge-cases", "SKILL.md")), true);

      const userHookPath = join(fakeHome, ".copilot", "hooks", "federated-ai-skills.json");
      const vsHookPath = join(vsCopilotDir, "hooks", "federated-ai-skills.json");
      assert.equal(existsSync(userHookPath), true);
      assert.equal(existsSync(vsHookPath), true);

      const hookCfg = JSON.parse(readFileSync(vsHookPath, "utf8"));
      assert.equal(hookCfg.version, 1);
      assert.equal(hookCfg.hooks.preToolUse[0].timeoutSec, 30);
      assert.match(hookCfg.hooks.preToolUse[0].powershell, /--dialect copilot --event PreToolUse/);
      assert.match(hookCfg.hooks.preToolUse[0].bash, /--dialect copilot --event PreToolUse/);

      const fakeScript = join(fakeHome, ".copilot", "scripts", "hook-guard.mjs");
      const fakeNode = join(fakeHome, "nvm", "node.exe");
      const normalizedFakeNode = fakeNode.replaceAll("\\", "/");
      const winCfg = buildCopilotHooksConfig(fakeScript, {
        platform: "win32",
        nodeExecPath: fakeNode,
      });
      assert.equal(winCfg.hooks.preToolUse[0].timeoutSec, 30);
      assert.match(winCfg.hooks.preToolUse[0].powershell, /Get-Command node/);
      const psCmd = winCfg.hooks.preToolUse[0].powershell;
      assert.ok(psCmd.includes("Join-Path $env:NVM_SYMLINK node.exe"));
      assert.ok(psCmd.includes(`Test-Path "${normalizedFakeNode}"`));
      assert.ok(psCmd.indexOf("NVM_SYMLINK") < psCmd.indexOf(normalizedFakeNode));
      assert.match(psCmd, /else \{ '\{\}' \}/);

      // Preserve user-created hook files while removing only federated-ai-skills.json on uninstall
      const customVsHook = join(vsCopilotDir, "hooks", "custom-user-hook.json");
      writeFileSync(customVsHook, '{"version":1,"hooks":{}}\n', "utf8");
      uninstallForTool("copilot", fakeHome);
      assert.equal(existsSync(userHookPath), false);
      assert.equal(existsSync(vsHookPath), false);
      assert.equal(existsSync(customVsHook), true);
    } finally {
      rmSync(fakeHome, { recursive: true, force: true });
    }
  });

  it("creates target directories automatically and safely merges/removes Claude Code settings.json hooks", () => {
    const fakeHome = mkdtempSync(join(tmpdir(), "fais-fresh-"));
    try {
      mkdirSync(join(fakeHome, ".claude"), { recursive: true });
      const claudeSettingsPath = join(fakeHome, ".claude", "settings.json");
      writeFileSync(
        claudeSettingsPath,
        JSON.stringify(
          {
            model: "sonnet",
            hooks: {
              PreToolUse: [
                { matcher: "Bash", hooks: [{ type: "command", command: "echo user-hook" }] },
                { matcher: "Bash", hooks: [{ type: "command", command: 'node ".claude\\scripts\\hook-guard.mjs" --dialect claude' }] },
              ],
            },
          },
          null,
          2,
        ),
        "utf8",
      );

      installForTool("copilot", fakeHome);
      installForTool("claude", fakeHome);
      assert.equal(existsSync(join(fakeHome, ".copilot", "agents", "engineering-orchestrator.agent.md")), true);
      assert.equal(existsSync(join(fakeHome, ".claude", "agents", "engineering-orchestrator.md")), true);

      const claudeSettings = JSON.parse(readFileSync(claudeSettingsPath, "utf8"));
      assert.equal(claudeSettings.model, "sonnet");
      assert.equal(claudeSettings.hooks.PreToolUse.length, 2);
      assert.equal(claudeSettings.hooks.PostToolUse.length, 1);
      assert.equal(claudeSettings.hooks.Stop.length, 1);
      assert.equal(claudeSettings.hooks.SessionStart.length, 1);
      assert.equal(claudeSettings.hooks.PreCompact.length, 1);

      // Re-installing must be idempotent (no duplicate managed hook groups)
      installForTool("claude", fakeHome);
      const idempotentSettings = JSON.parse(readFileSync(claudeSettingsPath, "utf8"));
      assert.equal(idempotentSettings.hooks.PreToolUse.length, 2);

      // Uninstalling removes only managed hook groups and preserves user settings + user hooks
      uninstallForTool("claude", fakeHome);
      const afterUninstall = JSON.parse(readFileSync(claudeSettingsPath, "utf8"));
      assert.equal(afterUninstall.model, "sonnet");
      assert.equal(afterUninstall.hooks.PreToolUse.length, 1);
      assert.equal(afterUninstall.hooks.PreToolUse[0].hooks[0].command, "echo user-hook");
      assert.equal(afterUninstall.hooks.PostToolUse, undefined);
      assert.equal(afterUninstall.hooks.PreCompact, undefined);
      assert.equal(afterUninstall.hooks.Stop, undefined);
      assert.equal(afterUninstall.hooks.SessionStart, undefined);
    } finally {
      rmSync(fakeHome, { recursive: true, force: true });
    }
  });

  it("installs, merges, and cleanly uninstalls Codex (strict root) and Cursor (v1) hooks.json", () => {
    const fakeHome = mkdtempSync(join(tmpdir(), "fais-codex-cursor-"));
    try {
      installForTool("codex", fakeHome);
      const codexHooksPath = join(fakeHome, ".codex", "hooks.json");
      assert.equal(existsSync(codexHooksPath), true);
      const codexHooks = JSON.parse(readFileSync(codexHooksPath, "utf8"));
      // Strict Codex root schema: only "hooks" key at root
      assert.deepEqual(Object.keys(codexHooks), ["hooks"]);
      assert.match(codexHooks.hooks.PreToolUse[0].hooks[0].command, /--dialect codex/);

      uninstallForTool("codex", fakeHome);
      assert.equal(existsSync(codexHooksPath), false);

      mkdirSync(join(fakeHome, ".cursor"), { recursive: true });
      const cursorHooksPath = join(fakeHome, ".cursor", "hooks.json");
      writeFileSync(
        cursorHooksPath,
        JSON.stringify({ version: 1, hooks: { beforeShellExecution: [{ command: "echo user-cursor" }] } }, null, 2),
        "utf8",
      );

      installForTool("cursor", fakeHome);
      const cursorHooks = JSON.parse(readFileSync(cursorHooksPath, "utf8"));
      assert.equal(cursorHooks.version, 1);
      assert.equal(cursorHooks.hooks.beforeShellExecution.length, 2);
      assert.equal(cursorHooks.hooks.afterFileEdit.length, 1);

      uninstallForTool("cursor", fakeHome);
      const cursorAfterUninstall = JSON.parse(readFileSync(cursorHooksPath, "utf8"));
      assert.equal(cursorAfterUninstall.hooks.beforeShellExecution.length, 1);
      assert.equal(cursorAfterUninstall.hooks.beforeShellExecution[0].command, "echo user-cursor");
      assert.equal(cursorAfterUninstall.hooks.afterFileEdit, undefined);
    } finally {
      rmSync(fakeHome, { recursive: true, force: true });
    }
  });

  it("discovers, merges, and cleanly uninstalls Gemini CLI ~/.gemini/settings.json hooks without touching Antigravity", () => {
    const fakeHome = mkdtempSync(join(tmpdir(), "fais-gemini-cli-"));
    try {
      mkdirSync(join(fakeHome, ".gemini", "config"), { recursive: true });
      const settingsPath = join(fakeHome, ".gemini", "settings.json");
      writeFileSync(
        settingsPath,
        JSON.stringify(
          {
            theme: "dark",
            hooks: {
              BeforeTool: [{ matcher: "read_file", hooks: [{ type: "command", command: "echo user-gem" }] }],
            },
          },
          null,
          2,
        ),
        "utf8",
      );

      const discovered = discoverInstalledTools(fakeHome).map((t) => t.id);
      assert.ok(discovered.includes("antigravity"));
      assert.ok(discovered.includes("gemini-cli"));

      installForTool("gemini-cli", fakeHome);
      const settings = JSON.parse(readFileSync(settingsPath, "utf8"));
      assert.equal(settings.theme, "dark");
      assert.equal(settings.hooks.BeforeTool.length, 2);
      assert.equal(settings.hooks.BeforeTool[1].hooks[0].timeout, 30000);
      assert.equal(settings.hooks.AfterTool.length, 1);
      assert.equal(settings.hooks.AfterAgent.length, 1);
      assert.equal(settings.hooks.SessionStart.length, 1);

      uninstallForTool("gemini-cli", fakeHome);
      const after = JSON.parse(readFileSync(settingsPath, "utf8"));
      assert.equal(after.theme, "dark");
      assert.equal(after.hooks.BeforeTool.length, 1);
      assert.equal(after.hooks.BeforeTool[0].hooks[0].command, "echo user-gem");
      assert.equal(after.hooks.AfterTool, undefined);
      assert.equal(after.hooks.AfterAgent, undefined);
      assert.equal(after.hooks.SessionStart, undefined);
      assert.equal(existsSync(join(fakeHome, ".gemini", "config")), true);
    } finally {
      rmSync(fakeHome, { recursive: true, force: true });
    }
  });

  it("reports install status and cleanly uninstalls only managed files", () => {
    const fakeHome = mkdtempSync(join(tmpdir(), "fais-status-"));
    try {
      const customSkill = join(fakeHome, ".agents", "skills", "custom-local", "SKILL.md");
      mkdirSync(join(fakeHome, ".agents", "skills", "custom-local"), { recursive: true });
      writeFileSync(customSkill, "# Custom\n", "utf8");

      assert.equal(getInstallStatus("universal", fakeHome).installed, false);
      installForTool("universal", fakeHome);

      const status = getInstallStatus("universal", fakeHome);
      assert.equal(status.installed, true);
      assert.equal(status.upToDate, true);
      assert.equal(status.missingCount, 0);

      const dryRemoved = uninstallForTool("universal", fakeHome, { dryRun: true });
      assert.ok(dryRemoved.removed.length > 0);
      assert.equal(getInstallStatus("universal", fakeHome).installed, true);

      const removed = uninstallForTool("universal", fakeHome);
      assert.ok(removed.removed.length > 0);
      assert.equal(getInstallStatus("universal", fakeHome).installed, false);
      assert.equal(existsSync(customSkill), true);
    } finally {
      rmSync(fakeHome, { recursive: true, force: true });
    }
  });

  it("escapes backslashes and quotes safely in YAML frontmatter descriptions", () => {
    const fm = buildYamlFrontmatter({
      name: "win-path",
      description: 'Path <SystemDrive>\\temp\\evidences "local"',
    });
    assert.match(fm, /description: "Path <SystemDrive>\\\\temp\\\\evidences \\"local\\""/);
  });

  it("installs bundled MCP servers into ~/.agents/mcps and writes resolved mcp-config.json", () => {
    const fakeHome = mkdtempSync(join(tmpdir(), "fais-mcps-"));
    try {
      const res = installMcps(fakeHome);
      assert.equal(res.copied, true);
      assert.equal(existsSync(join(fakeHome, ".agents", "mcps", "package.json")), true);
      assert.equal(existsSync(join(fakeHome, ".agents", "mcps", "packages", "mcp-jira", "package.json")), true);
      const cfgPath = join(fakeHome, ".agents", "mcp-config.json");
      assert.equal(existsSync(cfgPath), true);
      const cfg = JSON.parse(readFileSync(cfgPath, "utf8"));
      assert.match(cfg.mcpServers["mcp-jira"].args[0], /\/\.agents\/mcps\/packages\/mcp-jira\/dist\/index\.js$/);
    } finally {
      rmSync(fakeHome, { recursive: true, force: true });
    }
  });

  it("copies .json templates and jira-sync.mjs and formats timestamped install logs", () => {
    const fakeHome = mkdtempSync(join(tmpdir(), "fais-json-tpl-"));
    try {
      installForTool("universal", fakeHome);
      assert.equal(existsSync(join(fakeHome, ".agents", "templates", "jira-sync-plan.template.json")), true);
      assert.equal(existsSync(join(fakeHome, ".agents", "templates", "service-flow-report-template.md")), true);
      assert.equal(existsSync(join(fakeHome, ".agents", "scripts", "jira-sync.mjs")), true);

      const ts = formatLogTimestamp(new Date("2026-12-30T11:56:47Z"));
      assert.match(ts, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} [+-]\d{2}:\d{2}$/);
    } finally {
      rmSync(fakeHome, { recursive: true, force: true });
    }
  });

  it("merges missing bundled MCP servers via syncMcpConfigs without overwriting user servers", () => {
    const fakeHome = mkdtempSync(join(tmpdir(), "fais-sync-mcp-"));
    try {
      mkdirSync(join(fakeHome, ".agents"), { recursive: true });
      mkdirSync(join(fakeHome, ".copilot"), { recursive: true });
      writeFileSync(
        join(fakeHome, ".agents", "mcp-config.json"),
        JSON.stringify({ mcpServers: { "mcp-jira": { command: "node", args: ["new.js"] }, "mcp-git-hosting": { command: "node", args: ["git.js"] } } }),
        "utf8",
      );
      const copilotCfg = join(fakeHome, ".copilot", "mcp-config.json");
      writeFileSync(
        copilotCfg,
        JSON.stringify({ mcpServers: { "mcp-jira": { command: "node", args: ["custom-user.js"] }, "user-custom": { command: "npx" } } }),
        "utf8",
      );

      const dry = syncMcpConfigs(fakeHome, { targets: ["copilot"], dryRun: true });
      assert.deepEqual(dry.synced[0].added, ["mcp-git-hosting"]);
      assert.equal(JSON.parse(readFileSync(copilotCfg, "utf8")).mcpServers["mcp-git-hosting"], undefined);

      const applied = syncMcpConfigs(fakeHome, { targets: ["copilot"], dryRun: false });
      assert.deepEqual(applied.synced[0].added, ["mcp-git-hosting"]);
      const after = JSON.parse(readFileSync(copilotCfg, "utf8"));
      assert.deepEqual(after.mcpServers["mcp-jira"].args, ["custom-user.js"]);
      assert.ok(after.mcpServers["user-custom"]);
      assert.ok(after.mcpServers["mcp-git-hosting"]);
    } finally {
      rmSync(fakeHome, { recursive: true, force: true });
    }
  });

  it("filters MCP servers by --profile and bundles hook-remediation.mjs with declarative schemas", () => {
    const fakeHome = mkdtempSync(join(tmpdir(), "fed-profile-test-"));
    try {
      const agentsDir = join(fakeHome, ".agents");
      mkdirSync(agentsDir, { recursive: true });
      writeFileSync(
        join(agentsDir, "mcp-config.json"),
        JSON.stringify({
          mcpServers: {
            "mcp-jira": { command: "node", args: ["jira.js"] },
            "mcp-git-hosting": { command: "node", args: ["git.js"] },
            "mcp-observability": { command: "node", args: ["obs.js"] },
          },
        }),
        "utf8",
      );

      const res = syncMcpConfigs(fakeHome, { targets: ["copilot"], profile: "core", dryRun: false });
      assert.equal(res.profile, "core");
      assert.deepEqual(res.synced[0].added.sort(), ["mcp-git-hosting", "mcp-jira"]);

      const installed = installForTool("universal", fakeHome, { dryRun: false, clean: false });
      assert.ok(installed.written.some((p) => p.endsWith("hook-remediation.mjs")));
      assert.ok(installed.written.some((p) => p.endsWith("hook-permissions.json")));
      assert.ok(installed.written.some((p) => p.endsWith("mcp-profiles.json")));
    } finally {
      rmSync(fakeHome, { recursive: true, force: true });
    }
  });

  it("keeps UTILITY_SCRIPTS and HOOK_GUARD_HELPERS closed under relative ./*.mjs imports", () => {
    const scriptsDir = join(dirname(fileURLToPath(import.meta.url)));
    const readRelImports = (fileName) => {
      const src = readFileSync(join(scriptsDir, fileName), "utf8");
      const deps = [];
      for (const m of src.matchAll(/\bfrom\s+["']\.\/([^"']+\.mjs)["']/g)) {
        deps.push(m[1]);
      }
      return deps;
    };

    const installSrc = readFileSync(join(scriptsDir, "install-global.mjs"), "utf8");
    const utilMatch = installSrc.match(/const UTILITY_SCRIPTS = \[([\s\S]*?)\];/);
    assert.ok(utilMatch, "UTILITY_SCRIPTS array not found in install-global.mjs");
    const utilitySet = new Set([...utilMatch[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]));
    const missingUtil = [];
    for (const s of utilitySet) {
      for (const dep of readRelImports(s)) {
        if (!utilitySet.has(dep)) missingUtil.push(`${s} -> ${dep}`);
      }
    }
    assert.deepEqual(missingUtil, [], `Missing transitive UTILITY_SCRIPTS helpers: ${missingUtil.join(", ")}`);

    const diagSrc = readFileSync(join(scriptsDir, "doctor-diagnose.mjs"), "utf8");
    const hookMatch = diagSrc.match(/export const HOOK_GUARD_HELPERS = \[([\s\S]*?)\];/);
    assert.ok(hookMatch, "HOOK_GUARD_HELPERS array not found in doctor-diagnose.mjs");
    const hookHelpers = new Set([...hookMatch[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]));
    const hookClosure = new Set(["hook-guard.mjs", ...hookHelpers]);
    const missingHook = [];
    for (const s of hookClosure) {
      for (const dep of readRelImports(s)) {
        if (!hookClosure.has(dep)) missingHook.push(`${s} -> ${dep}`);
      }
    }
    assert.deepEqual(missingHook, [], `Missing transitive HOOK_GUARD_HELPERS entries: ${missingHook.join(", ")}`);
  });

  it("warns when Node < 22 is used with mcps/ and stays quiet on Node >= 22", () => {
    const warn = checkMcpNodeVersionWarning("v20.11.0");
    assert.ok(warn && warn.includes(">=22"));
    assert.equal(checkMcpNodeVersionWarning("v22.5.0"), null);
  });
});

