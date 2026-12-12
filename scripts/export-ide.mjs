#!/usr/bin/env node
/**
 * Export federated-ai-skills into IDE-specific instruction/skill formats.
 * Targets: copilot, cursor, antigravity
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseContextYaml } from "./check-context.mjs";
import { findSkillAndAgentFiles, parseFrontmatter, ROOT } from "./validate-repo.mjs";

const PLACEHOLDER_RE = /\{\{([A-Z0-9_]+)\}\}/g;

export function resolveBody(body, fm, contextValues) {
  const defaults = {};
  for (const item of fm.context_contract?.optional ?? []) {
    if (item.default) defaults[item.key] = item.default;
  }
  return body
    .replace(PLACEHOLDER_RE, (full, key) => {
      if (contextValues[key]?.trim()) return contextValues[key];
      if (defaults[key]) return defaults[key];
      return full;
    })
    .trim();
}

export function exportArtifacts(target, outDir, contextValues, root = ROOT) {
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
      indexLines.push(resolveBody(body, fm, contextValues));
    }

    for (const { path } of files) {
      if (orchestrator && path === orchestrator.path) continue;
      const { fm, body } = parseFrontmatter(readFileSync(path, "utf8"));
      const resolved = resolveBody(body, fm, contextValues);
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
      const resolved = resolveBody(body, fm, contextValues);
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
      const resolved = resolveBody(body, fm, contextValues);
      if (kind === "skill") {
        const dest = resolve(outDir, ".agent", "skills", fm.name, "SKILL.md");
        mkdirSync(dirname(dest), { recursive: true });
        writeFileSync(dest, `---\nname: ${fm.name}\ndescription: Exported skill ${fm.name}\n---\n\n${resolved}\n`, "utf8");
        written.push(dest);
      } else {
        const dest = resolve(outDir, ".agent", "agents", `${fm.name}.md`);
        mkdirSync(dirname(dest), { recursive: true });
        writeFileSync(dest, `${resolved}\n`, "utf8");
        written.push(dest);
      }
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

  if (!target || !outDirRaw) {
    console.error("Usage: node scripts/export-ide.mjs --target <copilot|cursor|antigravity> --out-dir <dir> [--context <yaml>] [--include-mcp] [--include-templates]");
    return 1;
  }

  let contextValues = {};
  if (ctxFile) {
    if (!existsSync(ctxFile)) {
      console.error(`ERROR: Context file not found: ${ctxFile}`);
      return 1;
    }
    contextValues = parseContextYaml(ctxFile);
  }

  const outDir = resolve(outDirRaw);
  const written = exportArtifacts(target, outDir, contextValues, ROOT);
  if (includeMcp) written.push(exportMcpConfig(outDir, ROOT));
  if (includeTemplates) written.push(...exportTemplates(outDir, ROOT));
  console.log(`Exported ${written.length} file(s) for target '${target}'.`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main());
}
