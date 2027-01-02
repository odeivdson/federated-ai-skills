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
  { key: "commands", label: "Commands", re: /(?:^#{1,3}\s+Commands\b|\b(?:npm|pnpm|yarn|dotnet|pytest|go\s+test|mvn|gradle|cargo|make|pwsh|powershell|docker\s+compose|node\s+\S+\.mjs|bash\s+\.?\/?[\w./-]+\.sh)\b)/im },
  { key: "testing", label: "Testing", re: /\b(?:test|testing|vitest|jest|pytest|xunit|nunit|coverage|assertions?)\b/i },
  { key: "structure", label: "Project structure", re: /\b(?:structure|folders?|director(?:y|ies)|src\/|tests\/|scripts\/|layout)\b/i },
  { key: "style", label: "Code style", re: /\b(?:style|naming|convention|format(?:ting)?|lint|eslint|prettier|snippet)\b/i },
  { key: "workflow", label: "Git workflow", re: /\b(?:branch|commit|pull\s+request|\bPR\b|merge|conventional)\b/i },
  { key: "boundaries", label: "Boundaries", re: /\b(?:never|do\s+not|must\s+not|forbidden|boundaries|secrets?|production)\b/i },
];

export const CONTEXT_KEY_ALIASES = {
  CONTRACTS_DIR: "CTX_CONTRACTS_DIR",
  ADR_DIR: "CTX_ADR_DIR",
  BUILD_COMMAND: "CMD_BUILD",
  TEST_COMMAND: "CMD_TEST",
  LINT_COMMAND: "CMD_LINT",
  INVARIANTS_FILE: "CTX_DOMAIN_RULES",
  DOMAIN_RULES: "CTX_DOMAIN_RULES",
  INSTRUCTIONS_FILE: "CTX_INSTRUCTIONS_FILE",
};

export function findContextWarnings(contextValues = {}) {
  const warnings = [];
  const todoKeys = [];
  const aliasHits = [];
  for (const [key, val] of Object.entries(contextValues)) {
    if (CONTEXT_KEY_ALIASES[key] && !contextValues[CONTEXT_KEY_ALIASES[key]]) {
      aliasHits.push(`${key} -> ${CONTEXT_KEY_ALIASES[key]}`);
    }
    if (/^TODO\b/i.test(String(val ?? "").trim())) {
      todoKeys.push(key);
    }
  }
  if (aliasHits.length > 0) {
    warnings.push(`Unrecognized context key alias(es): ${aliasHits.join(", ")}`);
  }
  if (todoKeys.length > 0) {
    warnings.push(`Context file contains pending TODO value(s): ${todoKeys.join(", ")}`);
  }
  return { warnings, todoKeys, aliasHits };
}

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

function main(argv = process.argv.slice(2)) {
  const start = Date.now();
  const asJson = argv.includes("--json");
  let ctxRel = "examples/federated-workspace/workspace.context.example.yaml";
  const idx = argv.indexOf("--context");
  if (idx !== -1 && argv[idx + 1]) ctxRel = argv[idx + 1];

  const warnings = [];
  const errors = [];
  let agentsResult = null;
  const agentsIdx = argv.indexOf("--agents");
  if (agentsIdx !== -1 && argv[agentsIdx + 1]) {
    const agentsPath = isAbsolute(argv[agentsIdx + 1]) ? argv[agentsIdx + 1] : resolve(ROOT, argv[agentsIdx + 1]);
    if (!existsSync(agentsPath)) {
      const msg = `Agents file not found: ${agentsPath}`;
      if (asJson) {
        console.log(JSON.stringify({ ok: false, warnings, errors: [msg], durationMs: Date.now() - start, exitCode: 1 }, null, 2));
        return 1;
      }
      console.error(`ERROR: ${msg}`);
      return 1;
    }
    agentsResult = checkAgentsInstructions(readFileSync(agentsPath, "utf8"));
    warnings.push(...agentsResult.warnings);
    if (!asJson) {
      console.log(`[AGENTS] ${agentsResult.present.length}/${CORE_AGENT_AREAS.length} core areas detected (${agentsResult.present.join(", ") || "none"}).`);
      for (const w of agentsResult.warnings) console.log(`[WARN]   ${w}`);
    }
  }

  const ctxPath = isAbsolute(ctxRel) ? ctxRel : resolve(ROOT, ctxRel);
  if (!existsSync(ctxPath)) {
    const msg = `Context file not found: ${ctxPath}`;
    if (asJson) {
      console.log(JSON.stringify({ ok: false, warnings, errors: [msg], durationMs: Date.now() - start, exitCode: 1 }, null, 2));
      return 1;
    }
    console.error(`ERROR: ${msg}`);
    return 1;
  }

  const values = parseContextYaml(ctxPath);
  const ctxWarnings = findContextWarnings(values);
  warnings.push(...ctxWarnings.warnings);
  const { allReady, lines } = checkAll(values, ROOT);
  const exitCode = allReady ? 0 : 1;
  if (asJson) {
    console.log(
      JSON.stringify(
        {
          ok: allReady,
          warnings,
          errors: allReady ? errors : lines.filter((l) => l.includes("[MISSING]") || l.includes("[FAIL]")),
          durationMs: Date.now() - start,
          exitCode,
          ...(agentsResult ? { agents: agentsResult } : {}),
          ...(ctxWarnings.todoKeys.length > 0 ? { todoKeys: ctxWarnings.todoKeys } : {}),
          ...(ctxWarnings.aliasHits.length > 0 ? { aliasHits: ctxWarnings.aliasHits } : {}),
        },
        null,
        2,
      ),
    );
    return exitCode;
  }
  for (const w of ctxWarnings.warnings) console.log(`[WARN]   ${w}`);
  for (const line of lines) console.log(line);
  return exitCode;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.slice(2).some((a) => a === "--help" || a === "-h")) { console.log("Usage: node scripts/check-context.mjs [options]"); process.exit(0); }
  process.exit(main());
}
