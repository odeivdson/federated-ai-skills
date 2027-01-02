#!/usr/bin/env node
/**
 * Reusable zero-dependency Jira metadata, validation, and idempotent batch sync CLI.
 *
 * Eliminates ad-hoc inline Python/PowerShell scripts and Windows command-line length limits
 * when updating a Jira Story and creating phase-based subtasks from a JSON plan file.
 *
 * Environment variables (never printed):
 *   JIRA_BASE_URL       e.g. https://your-org.atlassian.net
 *   JIRA_API_TOKEN      API token (Cloud) or Personal Access Token (Data Center/Server)
 *   JIRA_EMAIL          Email/username for Basic auth (Cloud; optional for Bearer PAT)
 *   JIRA_AUTH_MODE      "basic" (default when JIRA_EMAIL set) | "bearer"
 *   JIRA_API_VERSION    "3" (default for Cloud) | "2" (Data Center/Server)
 *
 * Usage:
 *   node scripts/jira-sync.mjs meta --project <KEY> [--issue <KEY>] [--json]
 *   node scripts/jira-sync.mjs validate --file <plan.json> [--json]
 *   node scripts/jira-sync.mjs sync --file <plan.json> [--apply] [--json]
 */

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { debugFailOpen } from "./shared-utils.mjs";

const STORY_POINTS_NAME_RE = /^(?:story\s*points?|pontos?\s*de\s*hist[oó]ria|estimativa)$/i;
const TECH_SPECS_NAME_RE = /(?:technical\s*specs?|technical\s*specifications?|especifica[cç][oõ]es\s*t[eé]cnicas?)/i;

function normalizeKey(s) {
  return String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function detectJiraFields(fieldsList = []) {
  let storyPointsField = null;
  let technicalSpecsField = null;
  for (const f of fieldsList) {
    if (!f || !f.id || !f.name) continue;
    const name = String(f.name).trim();
    if (!storyPointsField && STORY_POINTS_NAME_RE.test(name)) {
      storyPointsField = f.id;
    }
    if (!technicalSpecsField && TECH_SPECS_NAME_RE.test(name)) {
      technicalSpecsField = f.id;
    }
  }
  return { storyPointsField, technicalSpecsField };
}

export function validateJiraPlan(plan) {
  const errors = [];
  const warnings = [];

  if (!plan || typeof plan !== "object") {
    return { ok: false, errors: ["Plan must be a JSON object."], warnings, stats: { subtaskCount: 0, subtaskStoryPointsSum: 0 } };
  }
  const parentKey = String(plan.parentKey || "").trim();
  if (!/^[A-Z][A-Z0-9_]*-\d+$/i.test(parentKey)) {
    errors.push(`Invalid or missing parentKey: "${plan.parentKey ?? ""}". Expected format like "PROJ-123".`);
  }

  const subtasks = Array.isArray(plan.subtasks) ? plan.subtasks : [];
  const seenSummaries = new Set();
  let subtaskSpSum = 0;
  let anySubtaskHasSp = false;

  for (let i = 0; i < subtasks.length; i += 1) {
    const st = subtasks[i];
    const summary = String(st?.summary || "").trim();
    if (!summary) {
      errors.push(`subtasks[${i}].summary is required.`);
      continue;
    }
    const norm = normalizeKey(summary);
    if (seenSummaries.has(norm)) {
      errors.push(`Duplicate subtask summary in plan: "${summary}".`);
    }
    seenSummaries.add(norm);

    if (st?.storyPoints !== undefined && st?.storyPoints !== null) {
      const sp = Number(st.storyPoints);
      if (!Number.isFinite(sp) || sp < 0) {
        errors.push(`subtasks[${i}].storyPoints must be a non-negative number.`);
      } else {
        anySubtaskHasSp = true;
        subtaskSpSum += sp;
      }
    }
  }

  const parentSp = plan.parent?.storyPoints !== undefined && plan.parent?.storyPoints !== null
    ? Number(plan.parent.storyPoints)
    : null;
  if (parentSp !== null) {
    if (!Number.isFinite(parentSp) || parentSp < 0) {
      errors.push("parent.storyPoints must be a non-negative number.");
    } else if (anySubtaskHasSp && Math.abs(subtaskSpSum - parentSp) > 0.001) {
      warnings.push(
        `Story Points mismatch: parent=${parentSp} vs sum(subtasks)=${subtaskSpSum}.`,
      );
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    stats: {
      subtaskCount: subtasks.length,
      subtaskStoryPointsSum: subtaskSpSum,
      parentStoryPoints: parentSp,
    },
  };
}

export function buildSyncPlan(plan, existingSubtasks = []) {
  const existingByNorm = new Map();
  for (const ex of existingSubtasks) {
    const summary = ex?.fields?.summary ?? ex?.summary ?? "";
    const key = ex?.key ?? "";
    if (summary) existingByNorm.set(normalizeKey(summary), { key, summary });
  }

  const actions = [];
  const plannedSubtasks = Array.isArray(plan.subtasks) ? plan.subtasks : [];
  for (const st of plannedSubtasks) {
    const summary = String(st.summary || "").trim();
    const hit = existingByNorm.get(normalizeKey(summary));
    if (hit) {
      actions.push({ action: "SKIP", reason: "already-exists", existingKey: hit.key, summary, storyPoints: st.storyPoints ?? null });
    } else {
      actions.push({ action: "CREATE", summary, storyPoints: st.storyPoints ?? null, description: st.description ?? null, fields: st.fields ?? null });
    }
  }

  return {
    parentKey: plan.parentKey,
    updateParent: Boolean(plan.parent && Object.keys(plan.parent).length > 0),
    toCreate: actions.filter((a) => a.action === "CREATE"),
    toSkip: actions.filter((a) => a.action === "SKIP"),
    actions,
  };
}

function toAdfDocument(text) {
  if (text && typeof text === "object" && text.type === "doc") return text;
  const paragraphs = String(text ?? "")
    .split(/\r?\n\r?\n/)
    .map((block) => ({
      type: "paragraph",
      content: block.trim() ? [{ type: "text", text: block.trim() }] : [],
    }));
  return {
    type: "doc",
    version: 1,
    content: paragraphs.length > 0 ? paragraphs : [{ type: "paragraph", content: [] }],
  };
}

function getJiraConfig(env = process.env) {
  const baseUrl = String(env.JIRA_BASE_URL || "").trim().replace(/\/+$/, "");
  const token = String(env.JIRA_API_TOKEN || "").trim();
  const email = String(env.JIRA_EMAIL || env.JIRA_USER || "").trim();
  const authMode = String(env.JIRA_AUTH_MODE || (email ? "basic" : "bearer")).trim().toLowerCase();
  const apiVersion = String(env.JIRA_API_VERSION || "3").trim() === "2" ? "2" : "3";

  if (!baseUrl) throw new Error("Missing JIRA_BASE_URL environment variable.");
  if (!token) throw new Error("Missing JIRA_API_TOKEN environment variable.");
  if (authMode === "basic" && !email) {
    throw new Error("JIRA_EMAIL is required when JIRA_AUTH_MODE=basic (or set JIRA_AUTH_MODE=bearer).");
  }

  const authHeader =
    authMode === "bearer"
      ? `Bearer ${token}`
      : `Basic ${Buffer.from(`${email}:${token}`).toString("base64")}`;

  return { baseUrl, apiVersion, authHeader };
}

async function jiraFetch(config, apiPath, { method = "GET", body = undefined, fetchImpl = fetch, timeoutMs = 15000 } = {}) {
  const url = `${config.baseUrl}/rest/api/${config.apiVersion}${apiPath}`;
  const res = await fetchImpl(url, {
    method,
    headers: {
      Authorization: config.authHeader,
      Accept: "application/json",
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const raw = await res.text();
  let data = null;
  if (raw) {
    try {
      data = JSON.parse(raw);
    } catch (err) {
      debugFailOpen("jira-sync:catch1", err);
      data = raw;
    }
  }
  if (!res.ok) {
    const detail = typeof data === "string" ? data.slice(0, 300) : JSON.stringify(data?.errorMessages || data?.errors || {}).slice(0, 300);
    throw new Error(`Jira API ${method} ${apiPath} failed (${res.status}): ${detail}`);
  }
  return data;
}

function formatRichText(value, apiVersion) {
  if (value === undefined || value === null) return undefined;
  return apiVersion === "3" ? toAdfDocument(value) : String(value);
}

export async function runJiraSync(plan, { apply = false, config = null, fetchImpl = fetch } = {}) {
  const validation = validateJiraPlan(plan);
  if (!validation.ok) {
    return { ok: false, dryRun: !apply, validation, created: [], skipped: [], errors: validation.errors };
  }

  const cfg = config || getJiraConfig();
  const projectKey = plan.projectKey || plan.parentKey.split("-")[0];

  const [parentIssue, fieldsList, issueTypesData] = await Promise.all([
    jiraFetch(cfg, `/issue/${encodeURIComponent(plan.parentKey)}?fields=summary,subtasks,issuetype`, { fetchImpl }),
    jiraFetch(cfg, "/field", { fetchImpl }).catch(() => []),
    jiraFetch(cfg, `/project/${encodeURIComponent(projectKey)}`, { fetchImpl }).catch(() => null),
  ]);

  const detected = detectJiraFields(Array.isArray(fieldsList) ? fieldsList : []);
  const storyPointsField = plan.fields?.storyPoints || detected.storyPointsField;
  const technicalSpecsField = plan.fields?.technicalSpecs || detected.technicalSpecsField;
  const subtaskType =
    plan.subtaskIssueType ||
    (Array.isArray(issueTypesData?.issueTypes)
      ? issueTypesData.issueTypes.find((t) => t.subtask)?.name
      : null) ||
    "Subtask";

  const existingSubtasks = Array.isArray(parentIssue?.fields?.subtasks) ? parentIssue.fields.subtasks : [];
  const syncPlan = buildSyncPlan(plan, existingSubtasks);

  const preview = {
    ok: true,
    dryRun: !apply,
    parentKey: plan.parentKey,
    projectKey,
    subtaskIssueType: subtaskType,
    resolvedFields: { storyPointsField, technicalSpecsField },
    validation,
    updateParent: syncPlan.updateParent,
    toCreateCount: syncPlan.toCreate.length,
    toSkipCount: syncPlan.toSkip.length,
    actions: syncPlan.actions.map((a) => ({
      action: a.action,
      summary: a.summary,
      storyPoints: a.storyPoints,
      ...(a.existingKey ? { existingKey: a.existingKey } : {}),
    })),
    created: [],
    skipped: syncPlan.toSkip.map((s) => s.existingKey),
    parentUpdated: false,
    errors: [],
  };

  if (!apply) {
    return preview;
  }

  // 1. Update parent issue (only specified fields)
  if (syncPlan.updateParent) {
    const parentFields = {};
    if (plan.parent.summary !== undefined) parentFields.summary = String(plan.parent.summary);
    if (plan.parent.description !== undefined) parentFields.description = formatRichText(plan.parent.description, cfg.apiVersion);
    if (plan.parent.technicalSpecs !== undefined && technicalSpecsField) {
      parentFields[technicalSpecsField] = formatRichText(plan.parent.technicalSpecs, cfg.apiVersion);
    }
    if (plan.parent.storyPoints !== undefined && storyPointsField) {
      parentFields[storyPointsField] = Number(plan.parent.storyPoints);
    }
    if (plan.parent.fields && typeof plan.parent.fields === "object") {
      Object.assign(parentFields, plan.parent.fields);
    }
    if (Object.keys(parentFields).length > 0) {
      await jiraFetch(cfg, `/issue/${encodeURIComponent(plan.parentKey)}`, {
        method: "PUT",
        body: { fields: parentFields },
        fetchImpl,
      });
      preview.parentUpdated = true;
    }
  }

  // 2. Create missing subtasks sequentially (fail-fast, safe to re-run due to idempotency)
  for (const item of syncPlan.toCreate) {
    const fields = {
      project: { key: projectKey },
      parent: { key: plan.parentKey },
      issuetype: { name: subtaskType },
      summary: item.summary,
    };
    if (item.description !== null && item.description !== undefined) {
      fields.description = formatRichText(item.description, cfg.apiVersion);
    }
    if (item.storyPoints !== null && item.storyPoints !== undefined && storyPointsField) {
      fields[storyPointsField] = Number(item.storyPoints);
    }
    if (item.fields && typeof item.fields === "object") {
      Object.assign(fields, item.fields);
    }
    try {
      const created = await jiraFetch(cfg, "/issue", {
        method: "POST",
        body: { fields },
        fetchImpl,
      });
      preview.created.push({ key: created?.key || "UNKNOWN", summary: item.summary });
    } catch (err) {
      preview.ok = false;
      preview.errors.push(`Failed creating "${item.summary}": ${err.message}`);
      break;
    }
  }

  return preview;
}

function getFlag(args, flag) {
  const idx = args.indexOf(flag);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : null;
}

function formatSyncSummary(res) {
  const mode = res.dryRun ? "DRY-RUN (no changes made — pass --apply to execute)" : "APPLIED";
  const lines = [
    `# Jira Sync [${mode}] — \`${res.parentKey || "invalid"}\``,
  ];
  if (res.subtaskIssueType) lines.push(`- **Subtask type:** \`${res.subtaskIssueType}\``);
  if (res.resolvedFields) {
    lines.push(`- **Resolved fields:** storyPoints=\`${res.resolvedFields.storyPointsField || "NOT_FOUND"}\`, technicalSpecs=\`${res.resolvedFields.technicalSpecsField || "NOT_FOUND"}\``);
  }
  if (res.validation) {
    lines.push(`- **Validation:** ok=${res.validation.ok} | subtasks=${res.validation.stats.subtaskCount} | sumSP=${res.validation.stats.subtaskStoryPointsSum}${res.validation.stats.parentStoryPoints !== null ? ` / parentSP=${res.validation.stats.parentStoryPoints}` : ""}`);
    for (const w of res.validation.warnings) lines.push(`  - [WARN] ${w}`);
    for (const e of res.validation.errors) lines.push(`  - [ERROR] ${e}`);
  }
  if (Array.isArray(res.actions) && res.actions.length > 0) {
    lines.push("", "| Action | Summary | SP | Ref |", "| :--- | :--- | :---: | :--- |");
    for (const a of res.actions) {
      lines.push(`| ${a.action} | ${a.summary} | ${a.storyPoints ?? "-"} | ${a.existingKey || "-"} |`);
    }
  }
  if (!res.dryRun) {
    lines.push("", `- **Parent updated:** ${res.parentUpdated} | **Created:** ${res.created.length} | **Skipped:** ${res.skipped.length}`);
    for (const c of res.created) lines.push(`  - Created \`${c.key}\`: ${c.summary}`);
    for (const e of res.errors) lines.push(`  - [ERROR] ${e}`);
  }
  return lines.join("\n");
}

async function main(argv = process.argv.slice(2)) {
  const cmd = argv[0];
  const asJson = argv.includes("--json");
  const apply = argv.includes("--apply");
  const filePath = getFlag(argv, "--file");
  const projectKey = getFlag(argv, "--project");

  if (cmd === "validate") {
    if (!filePath) {
      console.error("Usage: node scripts/jira-sync.mjs validate --file <plan.json> [--json]");
      return 1;
    }
    const abs = resolve(filePath);
    if (!existsSync(abs)) {
      console.error(`Plan file not found: ${abs}`);
      return 1;
    }
    const plan = JSON.parse(readFileSync(abs, "utf8"));
    const result = validateJiraPlan(plan);
    console.log(JSON.stringify(result, null, 2));
    return result.ok ? 0 : 1;
  }

  if (cmd === "meta") {
    if (!projectKey) {
      console.error("Usage: node scripts/jira-sync.mjs meta --project <KEY> [--json]");
      return 1;
    }
    const cfg = getJiraConfig();
    const [fieldsList, projectData] = await Promise.all([
      jiraFetch(cfg, "/field"),
      jiraFetch(cfg, `/project/${encodeURIComponent(projectKey)}`),
    ]);
    const detected = detectJiraFields(Array.isArray(fieldsList) ? fieldsList : []);
    const issueTypes = (Array.isArray(projectData?.issueTypes) ? projectData.issueTypes : []).map((t) => ({
      id: t.id,
      name: t.name,
      subtask: Boolean(t.subtask),
    }));
    const out = { projectKey, detectedFields: detected, issueTypes };
    console.log(JSON.stringify(out, null, 2));
    return 0;
  }

  if (cmd === "sync") {
    if (!filePath) {
      console.error("Usage: node scripts/jira-sync.mjs sync --file <plan.json> [--apply] [--json]");
      return 1;
    }
    const abs = resolve(filePath);
    if (!existsSync(abs)) {
      console.error(`Plan file not found: ${abs}`);
      return 1;
    }
    const plan = JSON.parse(readFileSync(abs, "utf8"));
    const res = await runJiraSync(plan, { apply });
    console.log(asJson ? JSON.stringify(res, null, 2) : formatSyncSummary(res));
    return res.ok ? 0 : 1;
  }

  if (cmd === "get") {
    const issueKey = getFlag(argv, "--issue");
    if (!issueKey) {
      console.error("Usage: node scripts/jira-sync.mjs get --issue <KEY> [--json]");
      return 1;
    }
    const cfg = getJiraConfig();
    const issue = await jiraFetch(
      cfg,
      `/issue/${encodeURIComponent(issueKey)}?fields=summary,status,issuetype,priority,assignee,labels,description`,
    );
    const f = issue?.fields ?? {};
    const out = {
      key: issue?.key ?? issueKey,
      summary: f.summary ?? null,
      status: f.status?.name ?? null,
      issueType: f.issuetype?.name ?? null,
      priority: f.priority?.name ?? null,
      assignee: f.assignee?.displayName ?? null,
      labels: Array.isArray(f.labels) ? f.labels : [],
      description: f.description ?? null,
    };
    if (asJson) {
      console.log(JSON.stringify(out, null, 2));
    } else {
      console.log(`# ${out.key}: ${out.summary || "(no summary)"}`);
      console.log(`- **Type:** ${out.issueType || "unknown"} | **Status:** ${out.status || "unknown"} | **Priority:** ${out.priority || "none"}`);
      if (out.assignee) console.log(`- **Assignee:** ${out.assignee}`);
      if (out.labels.length > 0) console.log(`- **Labels:** ${out.labels.join(", ")}`);
    }
    return 0;
  }

  console.error("Usage: node scripts/jira-sync.mjs <meta|get|validate|sync> [options]");
  return 1;
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  const self = resolve(fileURLToPath(import.meta.url));
  const arg = resolve(process.argv[1]);
  return process.platform === "win32" ? self.toLowerCase() === arg.toLowerCase() : self === arg;
})();

if (isMain) {
  process.exit(await main());
}
