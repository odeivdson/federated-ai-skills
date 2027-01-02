#!/usr/bin/env node
/**
 * Deterministic context-binding checker for standalone and federated-ai-workspace usage.
 */

import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { findSkillAndAgentFiles, parseFrontmatter, ROOT, stripQuotes } from "./validate-repo.mjs";

export function parseContextYaml(path) {
  const values = {};
  const lines = readFileSync(path, "utf8").split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const stripped = raw.trim();
    if (!stripped || stripped.startsWith("#")) continue;
    if (stripped.startsWith("- ")) {
      throw new Error(`Unsupported YAML list syntax in context file ${path}:${i + 1}`);
    }
    if (!stripped.includes(":")) {
      throw new Error(`Invalid YAML line in context file ${path}:${i + 1}: ${raw}`);
    }
    const colonIdx = stripped.indexOf(":");
    const key = stripped.slice(0, colonIdx).trim();
    const rawVal = stripped.slice(colonIdx + 1).trim();
    if (rawVal === "|" || rawVal === ">" || rawVal === "|-" || rawVal === ">-") {
      throw new Error(`Unsupported multi-line YAML syntax ('${rawVal}') in context file ${path}:${i + 1}`);
    }
    const val = stripQuotes(rawVal);
    if (!val) continue;
    values[key] = val;
  }
  return values;
}

export function checkAll(contextValues, root = ROOT) {
  let allReady = true;
  const lines = [];

  for (const { path } of findSkillAndAgentFiles(root)) {
    const rel = relative(root, path).replaceAll("\\", "/");
    const { fm } = parseFrontmatter(readFileSync(path, "utf8"));
    const cc = fm.context_contract ?? { required: [], optional: [] };

    const missingReq = (cc.required ?? [])
      .map((i) => i.key)
      .filter((k) => !(contextValues[k] ?? "").trim());
    const defaultedOpt = (cc.optional ?? [])
      .map((i) => i.key)
      .filter((k) => !(contextValues[k] ?? "").trim());

    if (missingReq.length > 0) {
      allReady = false;
      lines.push(`[MISSING] ${rel} -> missing required: ${missingReq.join(", ")}`);
    } else {
      const optNote = defaultedOpt.length > 0 ? ` (optional defaults: ${defaultedOpt.join(", ")})` : "";
      lines.push(`[READY]   ${rel}${optNote}`);
    }
  }

  return { allReady, lines };
}

export const CORE_AGENT_AREAS = [
  { key: "commands", label: "Commands", re: /\b(?:npm|pnpm|yarn|dotnet|pytest|go\s+test|mvn|gradle|cargo|make)\b/i },
  { key: "testing", label: "Testing", re: /\b(?:test|testing|vitest|jest|pytest|xunit|nunit|coverage|assertions?)\b/i },
  { key: "structure", label: "Project structure", re: /\b(?:structure|folders?|director(?:y|ies)|src\/|tests\/|scripts\/|layout)\b/i },
  { key: "style", label: "Code style", re: /\b(?:style|naming|convention|format(?:ting)?|lint|eslint|prettier|snippet)\b/i },
  { key: "workflow", label: "Git workflow", re: /\b(?:branch|commit|pull\s+request|\bPR\b|merge|conventional)\b/i },
  { key: "boundaries", label: "Boundaries", re: /\b(?:never|do\s+not|must\s+not|forbidden|boundaries|secrets?|production)\b/i },
];

/**
 * Advisory non-blocking check of an AGENTS.md / instructions file against
 * the six core areas highlighted for AI coding agents.
 */
export function checkAgentsInstructions(markdown = "") {
  const text = String(markdown || "");
  const present = [];
  const missing = [];
  for (const area of CORE_AGENT_AREAS) {
    if (area.re.test(text)) present.push(area.key);
    else missing.push(area.key);
  }
  return {
    ok: missing.length === 0,
    present,
    missing,
    warnings: missing.length > 0 ? [`AGENTS.md is missing recommended area(s): ${missing.join(", ")}`] : [],
  };
}

function main() {
  const args = process.argv.slice(2);
  let ctxRel = "examples/federated-workspace/workspace.context.example.yaml";
  const idx = args.indexOf("--context");
  if (idx !== -1 && args[idx + 1]) ctxRel = args[idx + 1];

  const agentsIdx = args.indexOf("--agents");
  if (agentsIdx !== -1 && args[agentsIdx + 1]) {
    const agentsPath = isAbsolute(args[agentsIdx + 1]) ? args[agentsIdx + 1] : resolve(ROOT, args[agentsIdx + 1]);
    if (!existsSync(agentsPath)) {
      console.error(`ERROR: Agents file not found: ${agentsPath}`);
      return 1;
    }
    const res = checkAgentsInstructions(readFileSync(agentsPath, "utf8"));
    console.log(`[AGENTS] ${res.present.length}/${CORE_AGENT_AREAS.length} core areas detected (${res.present.join(", ") || "none"}).`);
    for (const w of res.warnings) console.log(`[WARN]   ${w}`);
  }

  const ctxPath = isAbsolute(ctxRel) ? ctxRel : resolve(ROOT, ctxRel);
  if (!existsSync(ctxPath)) {
    console.error(`ERROR: Context file not found: ${ctxPath}`);
    return 1;
  }

  const values = parseContextYaml(ctxPath);
  const { allReady, lines } = checkAll(values, ROOT);
  for (const line of lines) console.log(line);
  return allReady ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main());
}
