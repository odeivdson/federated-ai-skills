#!/usr/bin/env node
/**
 * Repository validator for federated-ai-skills (Node.js stdlib only, zero dependencies).
 *
 * Validates:
 * 1. Frontmatter presence & contract compliance in skills/<name>/SKILL.md and agents/<name>.md
 * 2. Official placeholder taxonomy & per-file context_contract declaration
 * 3. Catalog consistency between catalog.json and filesystem artifacts
 * 4. Context leak / secret sanitization + optional FORBIDDEN_TERMS_REGEX env var
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(__dirname, "..");
export const SCHEMA_PATH = resolve(ROOT, "schemas", "context-contract.schema.json");
export const CATALOG_PATH = resolve(ROOT, "catalog.json");

const SEMVER_RE = /^\d+\.\d+\.\d+$/;
const KEBAB_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const PLACEHOLDER_RE = /\{\{([A-Za-z0-9_]+)\}\}/g;

const LEAK_PATTERNS = [
  ["absolute macOS/Linux user path", /(?:\/Users\/|\/home\/)[A-Za-z0-9._-]+/],
  ["absolute Windows drive path", /\b[A-Za-z]:\\[A-Za-z0-9._\\-]+/],
  ["AWS access key", /AKIA[0-9A-Z]{16}/],
  ["GitHub/OpenAI token prefix", /\b(?:ghp_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9]{20,})\b/],
  ["private key block", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["internal domain suffix", /\b[A-Za-z0-9-]+\.(?:internal|corp|local)\b/],
  ["email address", /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/],
];

const TEXT_EXTENSIONS = new Set([".md", ".json", ".yml", ".yaml", ".mjs", ".js", ".ts", ".txt"]);

export function stripQuotes(value) {
  const trimmed = value.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

export function parseFrontmatter(text) {
  const lines = text.split(/\r?\n/);
  if (!lines.length || lines[0].trim() !== "---") {
    throw new Error("Missing opening '---' YAML frontmatter delimiter.");
  }

  let endIdx = -1;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].trim() === "---") {
      endIdx = i;
      break;
    }
  }
  if (endIdx === -1) {
    throw new Error("Missing closing '---' YAML frontmatter delimiter.");
  }

  const fmLines = lines.slice(1, endIdx);
  const body = lines.slice(endIdx + 1).join("\n");

  const data = {};
  let inCompatible = false;
  let inContract = false;
  let contractSection = null;
  let currentItem = null;

  for (const raw of fmLines) {
    if (!raw.trim() || raw.trim().startsWith("#")) continue;
    const indent = raw.length - raw.trimStart().length;
    const stripped = raw.trim();

    if (indent === 0) {
      inCompatible = false;
      inContract = false;
      contractSection = null;
      currentItem = null;
      const colonIdx = stripped.indexOf(":");
      if (colonIdx === -1) {
        throw new Error(`Invalid top-level frontmatter line: ${raw}`);
      }
      const key = stripped.slice(0, colonIdx).trim();
      const val = stripped.slice(colonIdx + 1).trim();
      if (key === "compatible_with") {
        inCompatible = true;
        data[key] = [];
      } else if (key === "context_contract") {
        inContract = true;
        data[key] = { required: [], optional: [] };
      } else {
        data[key] = stripQuotes(val);
      }
    } else if (inCompatible && stripped.startsWith("- ")) {
      data.compatible_with.push(stripQuotes(stripped.slice(2)));
    } else if (inContract) {
      if (indent === 2 && stripped.endsWith(":")) {
        const sec = stripped.slice(0, -1).trim();
        if (sec !== "required" && sec !== "optional") {
          throw new Error(`Unknown context_contract section: ${sec}`);
        }
        contractSection = sec;
        currentItem = null;
      } else if (contractSection && stripped.startsWith("- ")) {
        currentItem = {};
        data.context_contract[contractSection].push(currentItem);
        const rest = stripped.slice(2).trim();
        const colonIdx = rest.indexOf(":");
        if (colonIdx !== -1) {
          currentItem[rest.slice(0, colonIdx).trim()] = stripQuotes(rest.slice(colonIdx + 1));
        }
      } else if (contractSection && currentItem && stripped.includes(":")) {
        const colonIdx = stripped.indexOf(":");
        currentItem[stripped.slice(0, colonIdx).trim()] = stripQuotes(stripped.slice(colonIdx + 1));
      }
    }
  }

  return { fm: data, body };
}

export function findSkillAndAgentFiles(root = ROOT) {
  const results = [];
  const skillsDir = resolve(root, "skills");
  if (existsSync(skillsDir)) {
    for (const entry of readdirSync(skillsDir).sort()) {
      const skillMd = resolve(skillsDir, entry, "SKILL.md");
      if (existsSync(skillMd)) {
        results.push({ path: skillMd, kind: "skill" });
      }
    }
  }
  const agentsDir = resolve(root, "agents");
  if (existsSync(agentsDir)) {
    for (const entry of readdirSync(agentsDir).sort()) {
      if (entry.endsWith(".md")) {
        results.push({ path: resolve(agentsDir, entry), kind: "agent" });
      }
    }
  }
  return results;
}

export function validateArtifacts(officialKeys, validStatuses, expectedLayer, root = ROOT) {
  const errors = [];
  const discovered = {};
  const seenNames = {};

  const allFiles = findSkillAndAgentFiles(root);
  if (allFiles.length === 0) {
    errors.push("No skill or agent files found.");
    return { errors, discovered };
  }

  for (const { path, kind } of allFiles) {
    const rel = relative(root, path).replaceAll("\\", "/");
    const text = readFileSync(path, "utf8");
    let fm;
    let body;
    try {
      ({ fm, body } = parseFrontmatter(text));
    } catch (err) {
      errors.push(`${rel}: ${err.message}`);
      continue;
    }

    for (const reqField of ["name", "version", "status", "layer", "compatible_with", "context_contract"]) {
      if (!(reqField in fm)) {
        errors.push(`${rel}: missing required frontmatter field '${reqField}'.`);
      }
    }

    const name = fm.name ?? "";
    if (!KEBAB_RE.test(name)) {
      errors.push(`${rel}: invalid name '${name}' (must be kebab-case).`);
    } else if (name in seenNames) {
      errors.push(`${rel}: duplicate artifact name '${name}' (already defined in ${seenNames[name]}).`);
    } else {
      seenNames[name] = rel;
    }

    const parentName = rel.split("/")[1];
    const fileStem = rel.split("/").pop().replace(/\.md$/, "");
    if (kind === "skill" && parentName !== name) {
      errors.push(`${rel}: folder '${parentName}' does not match frontmatter name '${name}'.`);
    }
    if (kind === "agent" && fileStem !== name) {
      errors.push(`${rel}: filename '${fileStem}' does not match frontmatter name '${name}'.`);
    }

    const version = fm.version ?? "";
    if (!SEMVER_RE.test(version)) {
      errors.push(`${rel}: invalid semver version '${version}'.`);
    }

    const status = fm.status ?? "";
    if (!validStatuses.has(status)) {
      errors.push(`${rel}: invalid status '${status}'.`);
    }

    const layer = fm.layer ?? "";
    if (layer !== expectedLayer) {
      errors.push(`${rel}: invalid layer '${layer}' (expected '${expectedLayer}').`);
    }

    if (!Array.isArray(fm.compatible_with) || fm.compatible_with.length === 0) {
      errors.push(`${rel}: compatible_with must be a non-empty list.`);
    }

    const cc = fm.context_contract ?? { required: [], optional: [] };
    const declaredKeys = new Set();

    for (const item of cc.required ?? []) {
      const key = item.key ?? "";
      if (!officialKeys.has(key)) errors.push(`${rel}: unofficial required placeholder '${key}'.`);
      if (!item.description) errors.push(`${rel}: required placeholder '${key}' missing description.`);
      if (declaredKeys.has(key)) errors.push(`${rel}: duplicate placeholder key '${key}' in context_contract.`);
      declaredKeys.add(key);
    }

    for (const item of cc.optional ?? []) {
      const key = item.key ?? "";
      if (!officialKeys.has(key)) errors.push(`${rel}: unofficial optional placeholder '${key}'.`);
      if (!item.default) errors.push(`${rel}: optional placeholder '${key}' missing default value.`);
      if (declaredKeys.has(key)) errors.push(`${rel}: duplicate placeholder key '${key}' in context_contract.`);
      declaredKeys.add(key);
    }

    const usedKeys = new Set();
    for (const match of body.matchAll(PLACEHOLDER_RE)) {
      usedKeys.add(match[1]);
    }

    const unofficialUsed = [...usedKeys].filter((k) => !officialKeys.has(k));
    if (unofficialUsed.length > 0) {
      errors.push(`${rel}: unofficial placeholder(s) in body: ${unofficialUsed.sort().join(", ")}`);
    }

    const undeclaredUsed = [...usedKeys].filter((k) => !declaredKeys.has(k));
    if (undeclaredUsed.length > 0) {
      errors.push(`${rel}: placeholder(s) used in body but missing from context_contract: ${undeclaredUsed.sort().join(", ")}`);
    }

    discovered[rel] = { kind, name, version, status };
  }

  return { errors, discovered };
}

export function validateCatalog(discovered, catalogPath = CATALOG_PATH) {
  const errors = [];
  if (!existsSync(catalogPath)) {
    return ["catalog.json is missing."];
  }

  const catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
  const catalogEntries = {};

  for (const [section, kind] of [
    ["skills", "skill"],
    ["agents", "agent"],
  ]) {
    for (const entry of catalog[section] ?? []) {
      catalogEntries[entry.path ?? ""] = { ...entry, kind };
    }
  }

  for (const [relPath, meta] of Object.entries(discovered)) {
    if (!(relPath in catalogEntries)) {
      errors.push(`catalog.json missing entry for '${relPath}'.`);
      continue;
    }
    const cat = catalogEntries[relPath];
    for (const field of ["name", "version", "status"]) {
      if (cat[field] !== meta[field]) {
        errors.push(`catalog.json mismatch for '${relPath}' field '${field}': ${cat[field]} != ${meta[field]}`);
      }
    }
  }

  for (const relPath of Object.keys(catalogEntries)) {
    if (!(relPath in discovered)) {
      errors.push(`catalog.json references non-existent artifact '${relPath}'.`);
    }
  }

  return errors;
}

function walkFiles(dir) {
  const files = [];
  for (const entry of readdirSync(dir)) {
    const full = resolve(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      if (entry === ".git" || entry === "node_modules" || entry === "dist") continue;
      files.push(...walkFiles(full));
    } else {
      files.push(full);
    }
  }
  return files;
}

export function validateSanitization(root = ROOT) {
  const errors = [];
  const extraRaw = (process.env.FORBIDDEN_TERMS_REGEX ?? "").trim();
  const extraRe = extraRaw ? new RegExp(extraRaw, "i") : null;

  for (const fullPath of walkFiles(root)) {
    const rel = relative(root, fullPath).replaceAll("\\", "/");
    if (rel === "scripts/validate-repo.mjs" || rel.endsWith("package-lock.json")) continue;
    if (!TEXT_EXTENSIONS.has(extname(fullPath).toLowerCase())) continue;

    const lines = readFileSync(fullPath, "utf8").split(/\r?\n/);
    for (let idx = 0; idx < lines.length; idx++) {
      const line = lines[idx];
      for (const [label, pattern] of LEAK_PATTERNS) {
        if (pattern.test(line)) {
          errors.push(`Sanitization failure (${label}) in ${rel}:${idx + 1}`);
        }
      }
      if (extraRe && extraRe.test(line)) {
        errors.push(`Sanitization failure (FORBIDDEN_TERMS_REGEX match) in ${rel}:${idx + 1}`);
      }
    }
  }

  return errors;
}

export function main() {
  const schema = JSON.parse(readFileSync(SCHEMA_PATH, "utf8"));
  const officialKeys = new Set(schema.$defs.officialPlaceholderKey.enum);
  const validStatuses = new Set(schema.properties.status.enum);
  const expectedLayer = schema.properties.layer.const;

  const { errors: artErrors, discovered } = validateArtifacts(officialKeys, validStatuses, expectedLayer, ROOT);
  const errors = [...artErrors, ...validateCatalog(discovered, CATALOG_PATH), ...validateSanitization(ROOT)];

  if (errors.length > 0) {
    console.error("VALIDATION FAILED:");
    for (const err of errors) console.error(`  - ${err}`);
    return 1;
  }

  console.log(`VALIDATION PASSED: ${Object.keys(discovered).length} artifacts verified (schema, placeholders, catalog, sanitization).`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main());
}
