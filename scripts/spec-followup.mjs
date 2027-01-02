#!/usr/bin/env node
/**
 * Zero-dependency bridge for Spec-First `[ ] Follow-up` technical debt items:
 * 1. Filters to severity >= MEDIUM and groups by module (anti-noise rule).
 * 2. Generates a dry-run `jira-sync.mjs` plan.json or GitHub Issue markdown drafts.
 * 3. Persists accepted deferred debt locally in `<repo>/.ai/deferred-debt.md` (never global).
 *
 * Usage:
 *   node scripts/spec-followup.mjs jira-plan --spec <plan.md> --parent <PROJ-123> [--out <file>] [--json]
 *   node scripts/spec-followup.mjs github-draft --spec <plan.md> [--json]
 *   node scripts/spec-followup.mjs defer --spec <plan.md> --repo <dir> [--include-low] [--json]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SEVERITY_RANK = { LOW: 1, MEDIUM: 2, HIGH: 3, CRITICAL: 4 };
const FOLLOW_UP_RE = /^-\s*\[\s*\]\s*\*{0,2}Follow-up(?:\s*\([^)]*\))?:?\*{0,2}\s*(.+)$/i;

function normalizeKey(text) {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\w\s/-]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function detectSeverity(text) {
  const explicit = text.match(/\bseverity\s*[:=]\s*(CRITICAL|HIGH|MEDIUM|LOW)\b/i);
  if (explicit) return explicit[1].toUpperCase();
  const bracketed = text.match(/(?:\[|\*\*|\()\s*(CRITICAL|HIGH|MEDIUM|LOW)\s*(?:\]|\*\*|\))/i);
  if (bracketed) return bracketed[1].toUpperCase();
  const upperToken = text.match(/\b(CRITICAL|HIGH|MEDIUM|LOW)\b/);
  return upperToken ? upperToken[1] : "LOW";
}

function detectModule(text) {
  const normalized = String(text || "").replaceAll("\\", "/");
  const explicit = normalized.match(/\bmodule\s*[:=]\s*([a-zA-Z0-9_.-]+)/i);
  if (explicit) return explicit[1];

  const pathMatch = normalized.match(/(?:^|\s|`)((?:[a-zA-Z0-9_.-]+\/)+[a-zA-Z0-9_.-]+)(?::\d+)?/);
  if (pathMatch) {
    const parts = pathMatch[1].split("/").filter(Boolean);
    if (parts.length >= 2) {
      return parts[0] === "src" || parts[0] === "packages" ? parts[1] : parts[0];
    }
  }
  return "general";
}

/**
 * Parse unchecked `[ ] Follow-up` items from a Spec markdown file.
 */
export function parseFollowUpItems(specMarkdown) {
  const lines = String(specMarkdown || "").split(/\r?\n/);
  const items = [];

  for (const line of lines) {
    const trimmed = line.trim();
    const match = trimmed.match(FOLLOW_UP_RE);
    if (!match) continue;
    const raw = match[1].trim();
    if (!raw || /^`?<[^>]+>`?/.test(raw)) continue;

    // Strip trailing italicized template hint if present
    const cleaned = raw.replace(/\s*\*\(Only recommend Jira[\s\S]*\)\*\s*$/i, "").trim();
    if (!cleaned) continue;

    items.push({
      text: cleaned,
      severity: detectSeverity(cleaned),
      module: detectModule(cleaned),
      key: normalizeKey(cleaned),
    });
  }

  return items;
}

export function filterAndGroupFollowUps(items = [], { minSeverity = "MEDIUM" } = {}) {
  const threshold = SEVERITY_RANK[String(minSeverity).toUpperCase()] ?? SEVERITY_RANK.MEDIUM;
  const eligible = items.filter((item) => (SEVERITY_RANK[item.severity] ?? 0) >= threshold);
  const groups = new Map();

  for (const item of eligible) {
    const mod = item.module || "general";
    if (!groups.has(mod)) groups.set(mod, []);
    groups.get(mod).push(item);
  }

  return {
    eligible,
    skippedCount: items.length - eligible.length,
    groups: Object.fromEntries([...groups.entries()].sort(([a], [b]) => a.localeCompare(b))),
  };
}

/**
 * Build a dry-run plan compatible with `scripts/jira-sync.mjs validate`.
 */
export function buildJiraFollowUpPlan({ parentKey, groups = {}, specSource = "spec" } = {}) {
  const subtasks = Object.entries(groups).map(([moduleName, list]) => {
    const highest = list.reduce(
      (best, it) => ((SEVERITY_RANK[it.severity] ?? 0) > (SEVERITY_RANK[best] ?? 0) ? it.severity : best),
      "MEDIUM",
    );
    return {
      summary: `Tech debt follow-up (${moduleName}): ${list.length} ${highest}+ item(s)`,
      description: [
        `Dry-run follow-up batch from Spec (${specSource}).`,
        ...list.map((it) => `- [${it.severity}] ${it.text}`),
      ].join("\n"),
      fields: {
        labels: ["tech-debt", "spec-followup"],
      },
    };
  });

  return {
    parentKey: String(parentKey || "").trim(),
    subtasks,
  };
}

export function buildGitHubIssueDrafts({ groups = {}, specSource = "spec" } = {}) {
  return Object.entries(groups).map(([moduleName, list]) => ({
    module: moduleName,
    title: `chore(${moduleName}): follow-up technical debt (${list.length} item${list.length === 1 ? "" : "s"})`,
    labels: ["tech-debt", "follow-up"],
    body: [
      `Follow-up items captured from approved Spec (\`${specSource}\`).`,
      "",
      "## Items (severity >= MEDIUM)",
      ...list.map((it) => `- [ ] **[${it.severity}]** ${it.text}`),
    ].join("\n"),
  }));
}

export const VALID_ISSUE_PROVIDERS = new Set(["github", "gitlab", "ado"]);

function quoteArg(value) {
  return `"${String(value).replaceAll('"', '\\"')}"`;
}

/**
 * Generate read-only dry-run CLI command previews for GitHub (gh), GitLab (glab),
 * or Azure DevOps (az boards). Never executes external commands.
 */
export function buildProviderIssuePreviews({ groups = {}, specSource = "spec", provider = "github" } = {}) {
  const normalized = String(provider || "github").trim().toLowerCase();
  if (!VALID_ISSUE_PROVIDERS.has(normalized)) {
    throw new Error(`Invalid provider '${provider}' (expected github | gitlab | ado).`);
  }
  const drafts = buildGitHubIssueDrafts({ groups, specSource });
  return drafts.map((d) => {
    let command;
    if (normalized === "gitlab") {
      command = `glab issue create --title ${quoteArg(d.title)} --label ${quoteArg(d.labels.join(","))} --description <body-from-draft>`;
    } else if (normalized === "ado") {
      command = `az boards work-item create --type "Task" --title ${quoteArg(d.title)} --description <body-from-draft>`;
    } else {
      command = `gh issue create --title ${quoteArg(d.title)} --label ${quoteArg(d.labels.join(","))} --body-file <draft.md>`;
    }
    return { provider: normalized, dryRun: true, ...d, command };
  });
}

/**
 * Append deferred items idempotently to `<repo>/.ai/deferred-debt.md` (local only).
 */
export function appendDeferredDebt({ repoDir, items = [], date = new Date().toISOString().slice(0, 10) } = {}) {
  const debtPath = join(resolve(repoDir), ".ai", "deferred-debt.md");
  const existing = existsSync(debtPath) ? readFileSync(debtPath, "utf8") : "";
  const existingKeys = new Set();

  for (const line of existing.split(/\r?\n/)) {
    const m = line.match(/^-\s*\[[ xX]\]\s*(.+)$/);
    if (m) {
      const stripped = m[1].replace(/^\*\*\[[^\]]+\]\*\*\s*/, "").replace(/\s*\(\d{4}-\d{2}-\d{2},[^)]+\)\s*$/, "");
      existingKeys.add(normalizeKey(stripped));
    }
  }

  const toAdd = [];
  for (const item of items) {
    if (existingKeys.has(item.key)) continue;
    existingKeys.add(item.key);
    toAdd.push(item);
  }

  if (toAdd.length === 0) {
    return { debtPath, added: 0, skippedDuplicates: items.length };
  }

  mkdirSync(dirname(debtPath), { recursive: true });
  const header = existing
    ? ""
    : "# Deferred Technical Debt (Local Project Memory)\n\n> Keep this file local to the target repository. Never copy entries into global catalogs.\n\n";
  const lines = toAdd.map((it) => `- [ ] **[${it.severity}]** ${it.text} (${date}, module: ${it.module})`);
  const separator = existing && !existing.endsWith("\n") ? "\n" : "";
  writeFileSync(debtPath, `${existing}${header}${separator}${lines.join("\n")}\n`, "utf8");

  return { debtPath, added: toAdd.length, skippedDuplicates: items.length - toAdd.length };
}

function getFlag(args, flag) {
  const idx = args.indexOf(flag);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : null;
}

function main(argv = process.argv.slice(2)) {
  const start = Date.now();
  const cmd = argv[0];
  const specPath = getFlag(argv, "--spec");
  const asJson = argv.includes("--json");

  if (!cmd || !["jira-plan", "github-draft", "issue-preview", "defer"].includes(cmd)) {
    console.error("Usage: node scripts/spec-followup.mjs <jira-plan|github-draft|issue-preview|defer> --spec <plan.md> [options]");
    return 1;
  }
  if (!specPath || !existsSync(resolve(specPath))) {
    const err = { ok: false, warnings: [], errors: [`Spec file not found: ${specPath ?? ""}`], durationMs: Date.now() - start, exitCode: 1 };
    console.error(asJson ? JSON.stringify(err, null, 2) : err.errors[0]);
    return 1;
  }

  const absSpec = resolve(specPath);
  const items = parseFollowUpItems(readFileSync(absSpec, "utf8"));
  const minSeverity = argv.includes("--include-low") ? "LOW" : "MEDIUM";
  const { eligible, skippedCount, groups } = filterAndGroupFollowUps(items, { minSeverity });

  if (cmd === "jira-plan") {
    const parentKey = getFlag(argv, "--parent");
    if (!parentKey || !/^[A-Z][A-Z0-9_]*-\d+$/i.test(parentKey)) {
      const err = { ok: false, warnings: [], errors: ["Missing or invalid --parent <PROJ-123>."], durationMs: Date.now() - start, exitCode: 1 };
      console.error(asJson ? JSON.stringify(err, null, 2) : err.errors[0]);
      return 1;
    }
    const plan = buildJiraFollowUpPlan({ parentKey, groups, specSource: absSpec });
    const outPath = getFlag(argv, "--out");
    if (outPath) {
      const absOut = resolve(outPath);
      mkdirSync(dirname(absOut), { recursive: true });
      writeFileSync(absOut, `${JSON.stringify(plan, null, 2)}\n`, "utf8");
    }
    const res = { ok: true, warnings: [], errors: [], durationMs: Date.now() - start, exitCode: 0, dryRun: true, skippedCount, plan };
    console.log(asJson ? JSON.stringify(res, null, 2) : `Dry-run Jira plan: ${plan.subtasks.length} subtask(s) (skipped ${skippedCount} LOW item(s))`);
    return 0;
  }

  if (cmd === "issue-preview") {
    const provider = (getFlag(argv, "--provider") ?? "github").toLowerCase();
    let previews;
    try {
      previews = buildProviderIssuePreviews({ groups, specSource: absSpec, provider });
    } catch (e) {
      const err = { ok: false, warnings: [], errors: [e instanceof Error ? e.message : String(e)], durationMs: Date.now() - start, exitCode: 1 };
      console.error(asJson ? JSON.stringify(err, null, 2) : err.errors[0]);
      return 1;
    }
    const res = { ok: true, warnings: [], errors: [], durationMs: Date.now() - start, exitCode: 0, dryRun: true, provider, skippedCount, previews };
    if (asJson) {
      console.log(JSON.stringify(res, null, 2));
    } else if (previews.length === 0) {
      console.log(`No follow-up items with severity >= ${minSeverity} (skipped ${skippedCount}).`);
    } else {
      for (const p of previews) {
        console.log(`[dry-run:${p.provider}] ${p.command}`);
      }
    }
    return 0;
  }

  if (cmd === "github-draft") {
    const drafts = buildGitHubIssueDrafts({ groups, specSource: absSpec });
    const res = { ok: true, warnings: [], errors: [], durationMs: Date.now() - start, exitCode: 0, skippedCount, drafts };
    if (asJson) {
      console.log(JSON.stringify(res, null, 2));
    } else if (drafts.length === 0) {
      console.log(`No follow-up items with severity >= ${minSeverity} (skipped ${skippedCount}).`);
    } else {
      for (const d of drafts) {
        console.log(`### ${d.title}\n${d.body}\n`);
      }
    }
    return 0;
  }

  const repoDir = getFlag(argv, "--repo") ?? ".";
  const result = appendDeferredDebt({ repoDir, items: eligible });
  const res = { ok: true, warnings: [], errors: [], durationMs: Date.now() - start, exitCode: 0, skippedLow: skippedCount, ...result };
  console.log(
    asJson
      ? JSON.stringify(res, null, 2)
      : `Deferred debt updated: +${result.added} item(s), ${result.skippedDuplicates} duplicate(s) skipped -> ${result.debtPath}`,
  );
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.slice(2).some((a) => a === "--help" || a === "-h")) { console.log("Usage: *   node scripts/spec-followup.mjs jira-plan --spec <plan.md> --parent <PROJ-123> [--out <file>] [--json]"); process.exit(0); }
  process.exit(main());
}
