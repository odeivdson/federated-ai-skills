#!/usr/bin/env node
/**
 * Export federated-ai-skills into IDE-specific instruction/skill formats.
 * Targets: copilot, cursor, antigravity, claude, codex, gemini-cli
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseContextYaml } from "./check-context.mjs";
import {
  buildAntigravityHooksConfig,
  buildClaudeHooksConfig,
  buildCodexHooksConfig,
  buildCopilotHooksConfig,
  buildCursorHooksConfig,
  buildGeminiCliHooksConfig,
} from "./install-renderers.mjs";
import { findSkillAndAgentFiles, parseFrontmatter, PLACEHOLDER_RE, ROOT } from "./validate-repo.mjs";

export function resolveBody(body, fm, contextValues, { strict = false, warnOnUnresolved = true, sourcePath = "" } = {}) {
  const defaults = {};
  for (const item of fm.context_contract?.optional ?? []) {
    if (item.default) defaults[item.key] = item.default;
  }
  const requiredKeys = new Set((fm.context_contract?.required ?? []).map((i) => i.key));
  const unresolvedRequired = new Set();

  const resolved = body
    .replace(PLACEHOLDER_RE, (full, key) => {
      if (contextValues[key]?.trim()) return contextValues[key];
      if (defaults[key]) return defaults[key];
      if (requiredKeys.has(key)) unresolvedRequired.add(key);
      return full;
    })
    .replace(/\b(Run|run|Execute|execute)\s+`?(Run\s+the\s+repository's\b[^`\n]+)`?/g, (_, verb, phrase) =>
      verb[0] === "r" || verb[0] === "e" ? `${phrase[0].toLowerCase()}${phrase.slice(1)}` : phrase,
    )
    .trim();

  if (unresolvedRequired.size > 0 && (warnOnUnresolved || strict)) {
    const msg = `Unresolved required placeholder(s) [${[...unresolvedRequired].join(", ")}]${sourcePath ? ` in ${sourcePath}` : ""}`;
    if (warnOnUnresolved) console.error(`WARNING: ${msg}`);
    if (strict) {
      throw new Error(msg);
    }
  }

  return resolved;
}

export function exportArtifacts(target, outDir, contextValues, root = ROOT, { strict = false } = {}) {
  const written = [];
  const files = findSkillAndAgentFiles(root);

  if (target === "copilot") {
    const instrDir = resolve(outDir, ".github", "instructions");
    mkdirSync(instrDir, { recursive: true });
    const orchestrator = files.find((f) => f.path.endsWith("engineering-orchestrator.md"));
    const mainDest = resolve(outDir, ".github", "copilot-instructions.md");

    const indexLines = [
      "# Repository AI Instructions (Exported from federated-ai-skills)",
      "",
      "> Modular export: only the orchestrator is always-on; specialized skills live in `.github/instructions/*.instructions.md`.",
      "",
    ];

    if (orchestrator) {
      const { fm, body } = parseFrontmatter(readFileSync(orchestrator.path, "utf8"));
      indexLines.push(resolveBody(body, fm, contextValues, { strict, sourcePath: orchestrator.path }));
    }

    for (const { path } of files) {
      if (orchestrator && path === orchestrator.path) continue;
      const { fm, body } = parseFrontmatter(readFileSync(path, "utf8"));
      const resolved = resolveBody(body, fm, contextValues, { strict, sourcePath: path });
      const applyTo = fm.name === "test-edge-cases" ? "**/*{test,spec,Test,Tests}*" : "**";
      const dest = resolve(instrDir, `${fm.name}.instructions.md`);
      writeFileSync(dest, `---\napplyTo: "${applyTo}"\n---\n\n${resolved}\n`, "utf8");
      written.push(dest);
    }

    writeFileSync(mainDest, `${indexLines.join("\n")}\n`, "utf8");
    written.push(mainDest);
    return written;
  }

  if (target === "cursor") {
    const rulesDir = resolve(outDir, ".cursor", "rules");
    mkdirSync(rulesDir, { recursive: true });
    for (const { path } of files) {
      const { fm, body } = parseFrontmatter(readFileSync(path, "utf8"));
      const resolved = resolveBody(body, fm, contextValues, { strict, sourcePath: path });
      const dest = resolve(rulesDir, `${fm.name}.mdc`);
      const mdc = `---\ndescription: ${fm.name} (${fm.layer ?? "public-core"})\nalwaysApply: false\n---\n\n${resolved}\n`;
      writeFileSync(dest, mdc, "utf8");
      written.push(dest);
    }
    return written;
  }

  if (target === "antigravity") {
    for (const { path, kind } of files) {
      const { fm, body } = parseFrontmatter(readFileSync(path, "utf8"));
      const resolved = resolveBody(body, fm, contextValues, { strict, sourcePath: path });
      if (kind === "skill") {
        const dest = resolve(outDir, ".agent", "skills", fm.name, "SKILL.md");
        mkdirSync(dirname(dest), { recursive: true });
        writeFileSync(dest, `---\nname: ${fm.name}\ndescription: Exported skill ${fm.name}\n---\n\n${resolved}\n`, "utf8");
        written.push(dest);
        const refsDir = resolve(dirname(path), "references");
        if (existsSync(refsDir)) {
          const destRefsDir = resolve(outDir, ".agent", "skills", fm.name, "references");
          mkdirSync(destRefsDir, { recursive: true });
          for (const refFile of readdirSync(refsDir)) {
            if (!refFile.endsWith(".md")) continue;
            const refDest = resolve(destRefsDir, refFile);
            writeFileSync(refDest, readFileSync(resolve(refsDir, refFile), "utf8"), "utf8");
            written.push(refDest);
          }
        }
      } else {
        const dest = resolve(outDir, ".agent", "agents", `${fm.name}.md`);
        mkdirSync(dirname(dest), { recursive: true });
        const tools =
          fm.name === "pr-reviewer"
            ? ["read_file", "run_command", "search_web", "ask_question"]
            : ["read_file", "edit_file", "write_file", "run_command", "invoke_subagent", "send_message", "manage_subagents", "manage_task", "search_web", "ask_question", "update_steps", "update_focus"];
        const fmBlock = [
          "---",
          `name: "${fm.name}"`,
          `description: "Exported agent ${fm.name}"`,
          "mainAgent: true",
          "subagent: true",
          "inheritMcp: true",
          "tools:",
          ...tools.map((t) => `  - ${t}`),
          "---",
        ].join("\n");
        writeFileSync(dest, `${fmBlock}\n\n${resolved}\n`, "utf8");
        written.push(dest);
      }
    }
    return written;
  }

  if (target === "claude") {
    for (const { path, kind } of files) {
      const { fm, body } = parseFrontmatter(readFileSync(path, "utf8"));
      const resolved = resolveBody(body, fm, contextValues, { strict, sourcePath: path });
      const dest =
        kind === "skill"
          ? resolve(outDir, ".claude", "skills", fm.name, "SKILL.md")
          : resolve(outDir, ".claude", "agents", `${fm.name}.md`);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, `---\nname: ${fm.name}\ndescription: Exported ${kind} ${fm.name}\n---\n\n${resolved}\n`, "utf8");
      written.push(dest);
    }
    return written;
  }

  if (target === "codex") {
    for (const { path, kind } of files) {
      const { fm, body } = parseFrontmatter(readFileSync(path, "utf8"));
      const resolved = resolveBody(body, fm, contextValues, { strict, sourcePath: path });
      const dest =
        kind === "skill"
          ? resolve(outDir, ".codex", "skills", fm.name, "SKILL.md")
          : resolve(outDir, ".codex", "agents", `${fm.name}.md`);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, `---\nname: ${fm.name}\ndescription: Exported ${kind} ${fm.name}\n---\n\n${resolved}\n`, "utf8");
      written.push(dest);
      if (kind === "agent" && fm.name === "engineering-orchestrator") {
        const agentsMd = resolve(outDir, "AGENTS.md");
        writeFileSync(agentsMd, `${resolved}\n`, "utf8");
        written.push(agentsMd);
      }
    }
    return written;
  }

  if (target === "gemini-cli") {
    for (const { path, kind } of files) {
      const { fm, body } = parseFrontmatter(readFileSync(path, "utf8"));
      const resolved = resolveBody(body, fm, contextValues, { strict, sourcePath: path });
      const dest =
        kind === "skill"
          ? resolve(outDir, ".gemini", "skills", fm.name, "SKILL.md")
          : resolve(outDir, ".gemini", "agents", `${fm.name}.md`);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, `---\nname: ${fm.name}\ndescription: Exported ${kind} ${fm.name}\n---\n\n${resolved}\n`, "utf8");
      written.push(dest);
    }
    return written;
  }

  throw new Error(`Unsupported target: ${target}`);
}

export function exportMcpConfig(outDir, root = ROOT) {
  const examplePath = resolve(root, "mcps", "mcp-config.example.json");
  const cfg = JSON.parse(readFileSync(examplePath, "utf8"));
  for (const server of Object.values(cfg.mcpServers ?? {})) {
    server.args = (server.args ?? []).map((arg) =>
      arg.startsWith("mcps/") ? resolve(root, arg).replaceAll("\\", "/") : arg,
    );
  }
  const dest = resolve(outDir, ".mcp.json");
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, `${JSON.stringify(cfg, null, 2)}\n`, "utf8");
  return dest;
}

export function exportTemplates(outDir, root = ROOT) {
  const written = [];
  const tplDir = resolve(root, "templates");
  if (!existsSync(tplDir)) return written;

  const prSrc = resolve(tplDir, "pull_request_template.md");
  if (existsSync(prSrc)) {
    const prDest = resolve(outDir, ".github", "pull_request_template.md");
    mkdirSync(dirname(prDest), { recursive: true });
    writeFileSync(prDest, readFileSync(prSrc, "utf8"), "utf8");
    written.push(prDest);
  }

  const aiTplDir = resolve(outDir, ".ai", "templates");
  mkdirSync(aiTplDir, { recursive: true });
  for (const name of [
    "code-review-checklist.md",
    "jira-story-template.md",
    "jira-task-business.md",
    "jira-task-technical.md",
    "xray-test-base.md",
    "xray-test-cases.md",
    "change-request-template.md",
    "postmortem-template.md",
  ]) {
    const src = resolve(tplDir, name);
    if (existsSync(src)) {
      const dest = resolve(aiTplDir, name);
      writeFileSync(dest, readFileSync(src, "utf8"), "utf8");
      written.push(dest);
    }
  }
  return written;
}

const HOOK_SUPPORT_SCRIPTS = [
  "artifact-path.mjs",
  "check-bpmn.mjs",
  "check-repo-hygiene.mjs",
  "hook-guard.mjs",
  "hook-large-read.mjs",
  "run-log.mjs",
  "verify-evidence.mjs",
];

export function exportHooks(target, outDir, root = ROOT) {
  const written = [];
  if (target === "copilot") {
    const hooksDir = resolve(outDir, ".github", "hooks");
    const scriptsDestDir = resolve(hooksDir, "scripts");
    mkdirSync(scriptsDestDir, { recursive: true });
    for (const scriptName of HOOK_SUPPORT_SCRIPTS) {
      const src = resolve(root, "scripts", scriptName);
      if (!existsSync(src)) continue;
      const dest = resolve(scriptsDestDir, scriptName);
      writeFileSync(dest, readFileSync(src, "utf8"), "utf8");
      written.push(dest);
    }
    const dest = resolve(hooksDir, "federated-ai-skills.json");
    const cfg = buildCopilotHooksConfig(".github/hooks/scripts/hook-guard.mjs", { nodeExecPath: null });
    writeFileSync(dest, `${JSON.stringify(cfg, null, 2)}\n`, "utf8");
    written.push(dest);
    return written;
  }

  const baseDirMap = {
    antigravity: ".agent",
    claude: ".claude",
    codex: ".codex",
    cursor: ".cursor",
    "gemini-cli": ".gemini",
  };
  const ideDir = baseDirMap[target];
  if (!ideDir) return written;

  const scriptsDestDir = resolve(outDir, ideDir, "scripts");
  mkdirSync(scriptsDestDir, { recursive: true });
  for (const scriptName of HOOK_SUPPORT_SCRIPTS) {
    const src = resolve(root, "scripts", scriptName);
    if (!existsSync(src)) continue;
    const dest = resolve(scriptsDestDir, scriptName);
    writeFileSync(dest, readFileSync(src, "utf8"), "utf8");
    written.push(dest);
  }

  if (target === "antigravity") {
    const dest = resolve(outDir, ideDir, "hooks.json");
    writeFileSync(dest, `${JSON.stringify(buildAntigravityHooksConfig(), null, 2)}\n`, "utf8");
    written.push(dest);
  } else if (target === "claude") {
    const dest = resolve(outDir, ideDir, "settings.json");
    const cfg = { hooks: buildClaudeHooksConfig(".claude/scripts/hook-guard.mjs") };
    writeFileSync(dest, `${JSON.stringify(cfg, null, 2)}\n`, "utf8");
    written.push(dest);
  } else if (target === "gemini-cli") {
    const dest = resolve(outDir, ideDir, "settings.json");
    const cfg = { hooks: buildGeminiCliHooksConfig(".gemini/scripts/hook-guard.mjs") };
    writeFileSync(dest, `${JSON.stringify(cfg, null, 2)}\n`, "utf8");
    written.push(dest);
  } else if (target === "codex") {
    const dest = resolve(outDir, ideDir, "hooks.json");
    const cfg = { hooks: buildCodexHooksConfig(".codex/scripts/hook-guard.mjs") };
    writeFileSync(dest, `${JSON.stringify(cfg, null, 2)}\n`, "utf8");
    written.push(dest);
  } else if (target === "cursor") {
    const dest = resolve(outDir, ideDir, "hooks.json");
    const cfg = { version: 1, hooks: buildCursorHooksConfig(".cursor/scripts/hook-guard.mjs") };
    writeFileSync(dest, `${JSON.stringify(cfg, null, 2)}\n`, "utf8");
    written.push(dest);
  }

  return written;
}

function main() {
  const args = process.argv.slice(2);
  const getArg = (flag) => {
    const i = args.indexOf(flag);
    return i !== -1 ? args[i + 1] : undefined;
  };
  const target = getArg("--target");
  const outDirRaw = getArg("--out-dir");
  const ctxFile = getArg("--context");
  const includeMcp = args.includes("--include-mcp");
  const includeTemplates = args.includes("--include-templates");
  const includeHooks = args.includes("--include-hooks");
  const strict = args.includes("--strict");

  if (!target || !outDirRaw) {
    console.error("Usage: node scripts/export-ide.mjs --target <copilot|cursor|antigravity|claude|codex|gemini-cli> --out-dir <dir> [--context <yaml>] [--include-mcp] [--include-templates] [--include-hooks] [--strict]");
    return 1;
  }

  let contextValues = {};
  if (ctxFile) {
    const resolvedCtx = existsSync(resolve(ctxFile)) ? resolve(ctxFile) : resolve(ROOT, ctxFile);
    if (!existsSync(resolvedCtx)) {
      console.error(`ERROR: Context file not found: ${ctxFile}`);
      return 1;
    }
    contextValues = parseContextYaml(resolvedCtx);
  }

  const outDir = resolve(outDirRaw);
  const written = exportArtifacts(target, outDir, contextValues, ROOT, { strict });
  if (includeMcp) written.push(exportMcpConfig(outDir, ROOT));
  if (includeTemplates) written.push(...exportTemplates(outDir, ROOT));
  if (includeHooks) written.push(...exportHooks(target, outDir, ROOT));
  console.log(`Exported ${written.length} file(s) for target '${target}'.`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main());
}
