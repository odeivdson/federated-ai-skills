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
export const PLACEHOLDER_RE = /\{\{([A-Za-z0-9_]+)\}\}/g;

const LEAK_PATTERNS = [
  ["absolute macOS/Linux user path", /(?:\/Users\/|\/home\/)[A-Za-z0-9._-]+/], // sanitize-ignore
  ["absolute Windows drive path", /\b[A-Za-z]:\\[A-Za-z0-9._\\-]+/], // sanitize-ignore
  ["AWS access key", /AKIA[0-9A-Z]{16}/],
  ["GitHub/OpenAI token prefix", /\b(?:ghp_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9]{20,})\b/],
  ["GitLab/Slack/Google token", /\b(?:glpat-[A-Za-z0-9_-]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{35})\b/],
  ["JWT token", /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/],
  ["connection string with credentials", /\b(?:mongodb(?:\+srv)?|postgres(?:ql)?|mysql|redis|amqps?):\/\/[^:\s]+:[^@\s]+@[^\s]+/i],
  ["private key block", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["internal domain suffix", /\b[A-Za-z0-9-]+\.(?:internal|corp|local)\b/],
  ["RFC1918 private IP", /\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3})\b/],
  ["email address", /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/],
];

const TEXT_EXTENSIONS = new Set([".md", ".json", ".yml", ".yaml", ".mjs", ".js", ".ts", ".txt", ".sh", ".ps1", ".env"]);

export function stripQuotes(value) {
  const trimmed = value.trim();
  if (!trimmed) return "";
  const quote = trimmed[0];
  if (quote === '"' || quote === "'") {
    let escaped = false;
    for (let i = 1; i < trimmed.length; i++) {
      const ch = trimmed[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === "\\" && quote === '"') {
        escaped = true;
        continue;
      }
      if (ch === quote) {
        const rest = trimmed.slice(i + 1).trim();
        if (!rest || rest.startsWith("#")) {
          const inner = trimmed.slice(1, i);
          return quote === '"' ? inner.replaceAll('\\"', '"').replaceAll("\\\\", "\\") : inner;
        }
        break;
      }
    }
  }
  const commentIdx = trimmed.indexOf(" #");
  return (commentIdx !== -1 ? trimmed.slice(0, commentIdx) : trimmed).trim();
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
  let contractSectionIndent = null;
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
      if (val === "|" || val === ">" || val === "|-" || val === ">-") {
        throw new Error(`Unsupported multi-line YAML syntax ('${val}') in frontmatter for key '${key}'.`);
      }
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
      if (
        (contractSectionIndent === null || indent === contractSectionIndent) &&
        (stripped.endsWith(":") || /^([a-z_]+):\s*\[\]$/.test(stripped))
      ) {
        const sec = stripped.replace(/:\s*(\[\])?$/, "").trim();
        if (sec !== "required" && sec !== "optional") {
          throw new Error(`Unknown context_contract section: ${sec}`);
        }
        contractSection = sec;
        contractSectionIndent = indent;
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

    const allowedFmKeys = new Set(["name", "version", "status", "layer", "compatible_with", "context_contract"]);
    for (const fmKey of Object.keys(fm)) {
      if (!allowedFmKeys.has(fmKey)) {
        errors.push(`${rel}: unknown frontmatter property '${fmKey}' (additionalProperties: false).`);
      }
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
      for (const prop of Object.keys(item)) {
        if (prop !== "key" && prop !== "description") {
          errors.push(`${rel}: unknown property '${prop}' in context_contract.required item '${key}'.`);
        }
      }
      if (!officialKeys.has(key)) errors.push(`${rel}: unofficial required placeholder '${key}'.`);
      if (!item.description) errors.push(`${rel}: required placeholder '${key}' missing description.`);
      if (declaredKeys.has(key)) errors.push(`${rel}: duplicate placeholder key '${key}' in context_contract.`);
      declaredKeys.add(key);
    }

    for (const item of cc.optional ?? []) {
      const key = item.key ?? "";
      for (const prop of Object.keys(item)) {
        if (prop !== "key" && prop !== "default") {
          errors.push(`${rel}: unknown property '${prop}' in context_contract.optional item '${key}'.`);
        }
      }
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
  const allowedRootKeys = new Set(["catalogVersion", "layer", "compatibleWith", "skills", "agents", "mcps"]);
  for (const k of Object.keys(catalog)) {
    if (!allowedRootKeys.has(k)) {
      errors.push(`catalog.json contains unknown top-level property '${k}'.`);
    }
  }
  if (!SEMVER_RE.test(catalog.catalogVersion ?? "")) {
    errors.push(`catalog.json has invalid catalogVersion '${catalog.catalogVersion ?? ""}'.`);
  }
  const catalogEntries = {};
  const allowedEntryKeys = new Set(["name", "path", "version", "status", "summary", "compatibility"]);
  const validCompatibility = new Set(["claude", "codex", "copilot", "gemini", "cursor", "generic"]);
  const validStatuses = new Set(["draft", "stable", "deprecated"]);

  for (const [section, kind] of [
    ["skills", "skill"],
    ["agents", "agent"],
  ]) {
    for (const entry of catalog[section] ?? []) {
      for (const ek of Object.keys(entry)) {
        if (!allowedEntryKeys.has(ek)) {
          errors.push(`catalog.json entry '${entry.name ?? entry.path}' in '${section}' has unknown property '${ek}'.`);
        }
      }
      if (!entry.summary || typeof entry.summary !== "string" || entry.summary.trim().length < 5) {
        errors.push(`catalog.json entry '${entry.name ?? entry.path}' in '${section}' missing valid summary.`);
      }
      if (entry.compatibility !== undefined) {
        if (!Array.isArray(entry.compatibility) || entry.compatibility.some((t) => !validCompatibility.has(t))) {
          errors.push(`catalog.json entry '${entry.name ?? entry.path}' in '${section}' has invalid compatibility tags.`);
        }
      }
      catalogEntries[entry.path ?? ""] = { ...entry, kind };
    }
  }

  for (const entry of catalog.mcps ?? []) {
    for (const ek of Object.keys(entry)) {
      if (!allowedEntryKeys.has(ek)) {
        errors.push(`catalog.json entry '${entry.name ?? entry.path}' in 'mcps' has unknown property '${ek}'.`);
      }
    }
    if (!SEMVER_RE.test(entry.version ?? "")) {
      errors.push(`catalog.json mcp '${entry.name ?? entry.path}' has invalid semver version '${entry.version ?? ""}'.`);
    }
    if (!validStatuses.has(entry.status ?? "")) {
      errors.push(`catalog.json mcp '${entry.name ?? entry.path}' has invalid status '${entry.status ?? ""}'.`);
    }
    if (!entry.summary || typeof entry.summary !== "string" || entry.summary.trim().length < 5) {
      errors.push(`catalog.json mcp '${entry.name ?? entry.path}' missing valid summary.`);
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

  const mcpsPackagesDir = resolve(dirname(catalogPath), "mcps", "packages");
  if (existsSync(mcpsPackagesDir)) {
    const mcpEntries = new Map();
    for (const entry of catalog.mcps ?? []) {
      mcpEntries.set(entry.path ?? "", entry);
    }

    for (const pkgFolder of readdirSync(mcpsPackagesDir)) {
      const pkgJsonPath = resolve(mcpsPackagesDir, pkgFolder, "package.json");
      if (!existsSync(pkgJsonPath)) continue;
      const pkg = JSON.parse(readFileSync(pkgJsonPath, "utf8"));
      const relPkgPath = `mcps/packages/${pkgFolder}`;
      const cat = mcpEntries.get(relPkgPath);
      if (!cat) {
        errors.push(`catalog.json missing mcps entry for '${relPkgPath}'.`);
        continue;
      }
      if (cat.name !== pkg.name) {
        errors.push(`catalog.json mcps mismatch for '${relPkgPath}' field 'name': ${cat.name} != ${pkg.name}`);
      }
      if (cat.version !== pkg.version) {
        errors.push(`catalog.json mcps mismatch for '${relPkgPath}' field 'version': ${cat.version} != ${pkg.version}`);
      }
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
      if (entry === ".git" || entry === "node_modules" || entry === "dist" || entry === ".agents") continue;
      files.push(...walkFiles(full));
    } else {
      files.push(full);
    }
  }
  return files;
}

export function scanTextForLeaks(text, labelPath, extraRe = null) {
  const errors = [];
  const lines = String(text ?? "").split(/\r?\n/);
  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    if (line.includes("sanitize-ignore")) continue;
    for (const [label, pattern] of LEAK_PATTERNS) {
      if (pattern.test(line)) {
        if (label === "email address" && /@(?:example\.(?:com|org)|your-org\.com)\b/i.test(line)) {
          continue;
        }
        errors.push(`Sanitization failure (${label}) in ${labelPath}:${idx + 1}`);
      }
    }
    if (extraRe && extraRe.test(line)) {
      errors.push(`Sanitization failure (FORBIDDEN_TERMS_REGEX match) in ${labelPath}:${idx + 1}`);
    }
  }
  return errors;
}

export function validateSingleFileSanitization(filePath) {
  const abs = resolve(filePath);
  if (!existsSync(abs)) {
    return [`File not found: ${abs}`];
  }
  const extraRaw = (process.env.FORBIDDEN_TERMS_REGEX ?? "").trim();
  const extraRe = extraRaw ? new RegExp(extraRaw, "i") : null;
  const text = readFileSync(abs, "utf8");
  return scanTextForLeaks(text, abs.replaceAll("\\", "/"), extraRe);
}

export function validateSanitization(root = ROOT) {
  const errors = [];
  const extraRaw = (process.env.FORBIDDEN_TERMS_REGEX ?? "").trim();
  const extraRe = extraRaw ? new RegExp(extraRaw, "i") : null;

  for (const fullPath of walkFiles(root)) {
    const rel = relative(root, fullPath).replaceAll("\\", "/");
    if (rel.endsWith("package-lock.json")) continue;
    if (!TEXT_EXTENSIONS.has(extname(fullPath).toLowerCase())) continue;

    errors.push(...scanTextForLeaks(readFileSync(fullPath, "utf8"), rel, extraRe));
  }

  return errors;
}

export function validateDocsAndLinks(root = ROOT, catalogPath = CATALOG_PATH) {
  const errors = [];
  const readmePath = resolve(root, "README.md");

  if (existsSync(readmePath) && existsSync(catalogPath)) {
    const readmeText = readFileSync(readmePath, "utf8");
    const skillsReadmePath = resolve(root, "skills", "README.md");
    const skillsReadmeText = existsSync(skillsReadmePath) ? readFileSync(skillsReadmePath, "utf8") : "";
    const catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
    for (const group of ["skills", "agents"]) {
      for (const entry of catalog[group] ?? []) {
        if (!entry?.path) continue;
        if (group === "skills") {
          const relSkillPath = entry.path.replace(/^skills\//, "");
          const documented =
            readmeText.includes(entry.path) ||
            skillsReadmeText.includes(entry.path) ||
            skillsReadmeText.includes(relSkillPath);
          if (!documented) {
            errors.push(`README.md / skills/README.md is missing reference to skills entry '${entry.name}' (${entry.path}).`);
          }
        } else if (!readmeText.includes(entry.path)) {
          errors.push(`README.md is missing reference to ${group} entry '${entry.name}' (${entry.path}).`);
        }
      }
    }
  }

  const orchestratorPath = resolve(root, "agents", "engineering-orchestrator.md");
  if (existsSync(orchestratorPath) && existsSync(catalogPath)) {
    const orchestratorText = readFileSync(orchestratorPath, "utf8");
    const catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
    for (const entry of catalog.skills ?? []) {
      if (entry?.name && !orchestratorText.includes(entry.name)) {
        errors.push(
          `agents/engineering-orchestrator.md is missing route/reference to skill '${entry.name}'.`,
        );
      }
    }
  }

  const mdFilesToCheck = ["README.md", "CONTRIBUTING.md"]
    .map((rel) => resolve(root, rel))
    .filter((p) => existsSync(p));

  for (const subDir of ["skills", "agents", "docs"]) {
    const fullSubDir = resolve(root, subDir);
    if (!existsSync(fullSubDir)) continue;
    for (const fullPath of walkFiles(fullSubDir)) {
      if (extname(fullPath).toLowerCase() === ".md") {
        mdFilesToCheck.push(fullPath);
      }
    }
  }

  const linkRe = /\[[^\]]+\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  for (const mdPath of mdFilesToCheck) {
    const relMd = relative(root, mdPath).replaceAll("\\", "/");
    const lines = readFileSync(mdPath, "utf8").split(/\r?\n/);
    let inFence = false;
    for (let idx = 0; idx < lines.length; idx++) {
      const line = lines[idx];
      if (/^\s*```/.test(line)) {
        inFence = !inFence;
        continue;
      }
      if (inFence) continue;
      linkRe.lastIndex = 0;
      let m;
      while ((m = linkRe.exec(line)) !== null) {
        const target = m[1];
        if (
          !target ||
          target.startsWith("#") ||
          /^(?:https?:|mailto:|file:)/i.test(target) ||
          target.includes("{{")
        ) {
          continue;
        }
        const cleanTarget = target.split("#")[0].split("?")[0];
        if (!cleanTarget) continue;
        const resolved = resolve(dirname(mdPath), cleanTarget);
        if (!existsSync(resolved)) {
          errors.push(`Broken relative link in ${relMd}:${idx + 1} -> ${target}`);
        }
      }
    }
  }

  // Check that every skills/<name>/references/*.md is referenced in its SKILL.md
  const skillsRoot = resolve(root, "skills");
  if (existsSync(skillsRoot)) {
    for (const entry of readdirSync(skillsRoot, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const refsDir = resolve(skillsRoot, entry.name, "references");
      const skillMd = resolve(skillsRoot, entry.name, "SKILL.md");
      if (!existsSync(refsDir) || !existsSync(skillMd)) continue;
      const skillContent = readFileSync(skillMd, "utf8");
      for (const refEntry of readdirSync(refsDir, { withFileTypes: true })) {
        if (!refEntry.isFile() || !refEntry.name.endsWith(".md")) continue;
        if (!skillContent.includes(`references/${refEntry.name}`)) {
          errors.push(
            `Orphan reference file 'skills/${entry.name}/references/${refEntry.name}' is not referenced in SKILL.md.`,
          );
        }
      }
    }
  }

  // Check that every pipeline token in engineering-orchestrator's Intent Routing Table exists in catalog.json
  const orchPath = resolve(root, "agents", "engineering-orchestrator.md");
  if (existsSync(orchPath) && existsSync(catalogPath)) {
    const catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
    const knownArtifacts = new Set([
      ...(catalog.skills ?? []).map((s) => s.name),
      ...(catalog.agents ?? []).map((a) => a.name),
    ]);
    const orchLines = readFileSync(orchPath, "utf8").split(/\r?\n/);
    let inTable = false;
    for (let idx = 0; idx < orchLines.length; idx += 1) {
      const line = orchLines[idx];
      if (line.startsWith("## Intent Routing Table")) {
        inTable = true;
        continue;
      }
      if (inTable && line.startsWith("## ")) break;
      if (!inTable || !line.startsWith("|") || line.startsWith("| :---") || line.startsWith("| User Intent")) continue;
      const cols = line.split("|");
      const pipelineCol = cols[2] ?? "";
      for (const m of pipelineCol.matchAll(/`([a-z0-9]+(?:-[a-z0-9]+)+)`/g)) {
        const token = m[1];
        if (!knownArtifacts.has(token)) {
          errors.push(`engineering-orchestrator.md:${idx + 1} routes to unknown skill/agent '${token}'.`);
        }
      }
    }
  }

  return errors;
}

/**
 * Estimate progressive-disclosure token budgets (~4 chars/token) for all skills.
 * Returns per-skill metrics, aggregate always-on frontmatter baseline, and advisory warnings.
 */
export function estimateSkillTokenBudgets(root = ROOT, { maxFrontmatterTokens = 200, maxBodyTokens = 5000 } = {}) {
  const skills = [];
  let totalFrontmatterTokens = 0;
  const warnings = [];

  for (const { path, kind } of findSkillAndAgentFiles(root)) {
    if (kind !== "skill") continue;
    const raw = readFileSync(path, "utf8");
    const rel = relative(root, path).replaceAll("\\", "/");
    const fmMatch = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    const fmChars = fmMatch ? fmMatch[1].length : 0;
    const bodyChars = fmMatch ? raw.slice(fmMatch[0].length).length : raw.length;
    const frontmatterTokens = Math.round(fmChars / 4);
    const bodyTokens = Math.round(bodyChars / 4);
    totalFrontmatterTokens += frontmatterTokens;
    skills.push({ file: rel, frontmatterTokens, bodyTokens });

    if (frontmatterTokens > maxFrontmatterTokens) {
      warnings.push(
        `token-budget: ${rel} frontmatter is ~${frontmatterTokens} tokens (recommended <= ${maxFrontmatterTokens}; always loaded in every session).`,
      );
    }
    if (bodyTokens > maxBodyTokens) {
      warnings.push(
        `token-budget: ${rel} body is ~${bodyTokens} tokens (recommended <= ${maxBodyTokens}; consider moving deep guides to references/).`,
      );
    }
  }

  return {
    skillCount: skills.length,
    totalFrontmatterTokens,
    skills,
    warnings,
  };
}

export function main(argv = process.argv.slice(2)) {
  const start = Date.now();
  const asJson = argv.includes("--json");
  const scanIdx = argv.indexOf("--scan-file");
  if (scanIdx !== -1 && argv[scanIdx + 1]) {
    const filePath = argv[scanIdx + 1];
    const scanErrors = validateSingleFileSanitization(filePath);
    const exitCode = scanErrors.length > 0 ? 1 : 0;
    if (asJson) {
      console.log(JSON.stringify({ ok: exitCode === 0, warnings: [], errors: scanErrors, durationMs: Date.now() - start, exitCode, filePath }, null, 2));
      return exitCode;
    }
    if (scanErrors.length > 0) {
      console.error("SANITIZATION FAILED:");
      for (const err of scanErrors) console.error(`  - ${err}`);
      return 1;
    }
    console.log(`SANITIZATION PASSED: ${filePath}`);
    return 0;
  }

  const schema = JSON.parse(readFileSync(SCHEMA_PATH, "utf8"));
  const officialKeys = new Set(schema.$defs.officialPlaceholderKey.enum);
  const validStatuses = new Set(schema.properties.status.enum);
  const expectedLayer = schema.properties.layer.const;

  const { errors: artErrors, discovered } = validateArtifacts(officialKeys, validStatuses, expectedLayer, ROOT);
  const errors = [
    ...artErrors,
    ...validateCatalog(discovered, CATALOG_PATH),
    ...validateSanitization(ROOT),
    ...validateDocsAndLinks(ROOT, CATALOG_PATH),
  ];

  // Non-blocking prompt-size budget, token baseline & unused optional placeholder warnings
  const warnings = [];
  if (errors.length === 0) {
    for (const { path, kind } of findSkillAndAgentFiles(ROOT)) {
      const raw = readFileSync(path, "utf8");
      const lineCount = raw.split(/\r?\n/).length;
      const budget = kind === "skill" ? 150 : 180;
      const rel = relative(ROOT, path).replaceAll("\\", "/");
      if (lineCount > budget) {
        warnings.push(`${rel} has ${lineCount} lines (recommended budget <= ${budget}; consider extracting to references/).`);
      }
      const { fm, body } = parseFrontmatter(raw);
      for (const opt of fm.context_contract?.optional ?? []) {
        if (!body.includes(`{{${opt.key}}}`)) {
          warnings.push(`${rel} declares optional placeholder '${opt.key}' not referenced in body.`);
        }
      }
    }
  }

  const tokenBudget = errors.length === 0 ? estimateSkillTokenBudgets(ROOT) : { totalFrontmatterTokens: 0, skillCount: 0, warnings: [] };
  warnings.push(...tokenBudget.warnings);
  const exitCode = errors.length > 0 ? 1 : 0;

  if (asJson) {
    console.log(
      JSON.stringify(
        {
          ok: exitCode === 0,
          warnings,
          errors,
          durationMs: Date.now() - start,
          exitCode,
          artifactCount: Object.keys(discovered).length,
          totalFrontmatterTokens: tokenBudget.totalFrontmatterTokens,
          skillCount: tokenBudget.skillCount,
        },
        null,
        2,
      ),
    );
    return exitCode;
  }

  if (errors.length > 0) {
    console.error("VALIDATION FAILED:");
    for (const err of errors) console.error(`  - ${err}`);
    return 1;
  }

  if (warnings.length > 0) {
    console.warn(`VALIDATION WARNINGS (${warnings.length}):`);
    for (const w of warnings) console.warn(`  - ${w}`);
  }

  console.log(
    `VALIDATION PASSED: ${Object.keys(discovered).length} artifacts verified (schema, placeholders, catalog, sanitization; skills frontmatter baseline: ~${tokenBudget.totalFrontmatterTokens} tokens across ${tokenBudget.skillCount} skills).`,
  );
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.slice(2).some((a) => a === "--help" || a === "-h")) { console.log("Usage: node scripts/validate-repo.mjs [options]"); process.exit(0); }
  process.exit(main());
}
