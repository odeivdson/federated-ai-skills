#!/usr/bin/env node
/**
 * Privacy-safe, opt-in feedback reporter for federated-ai-skills (Node.js stdlib only).
 *
 * Aggregates local signals from run-log.mjs and hook-guard.mjs telemetry into strict,
 * allowlisted JSON payloads (validated against schemas/feedback-event.schema.json rules)
 * suitable for sending to a relay endpoint (Option A) that opens/updates public GitHub issues.
 *
 * Security invariants:
 *   - ZERO free-form text, prompts, diffs, repo names, paths, emails, Jira keys, or secrets.
 *   - Unknown skill/pipeline names are mapped to "custom".
 *   - Fail-closed validator rejects unexpected fields or suspicious patterns before sending.
 *   - NEVER transmits unless explicitly confirmed (`--confirm` / `confirmed: true`).
 *   - Requires HTTPS endpoint (HTTP allowed only for localhost/127.0.0.1 testing).
 *
 * Usage:
 *   node scripts/feedback-reporter.mjs preview [--json] [--runs-file <path>] [--telemetry-file <path>] [--ide <ide>]
 *   node scripts/feedback-reporter.mjs send --fingerprint <hex16> --confirm [--endpoint <url>] [--dry-run] [--json]
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getDefaultTelemetryPath, NON_BLOCKING_TELEMETRY_GUARDS, summarizeHookEvents } from "./hook-guard.mjs";
import { resolveDefaultRunLogPath, summarizeRunLog } from "./run-log.mjs";
import { ROOT } from "./validate-repo.mjs";
import { debugFailOpen } from "./shared-utils.mjs";

export const SCHEMA_VERSION = "1.0.0";
export const DEFAULT_GITHUB_REPO = "odeivdson/federated-ai-skills";

export const DEFAULT_THRESHOLDS = Object.freeze({
  minAborted: 2,
  minAvgRounds: 3,
  minRunsForAvgRounds: 2,
  minHumanCatches: 2,
  minRequestChanges: 3,
  minHookBlocks: 5,
});

const ALLOWED_TOP_KEYS = new Set([
  "schemaVersion",
  "catalogVersion",
  "signalType",
  "component",
  "metrics",
  "environment",
  "fingerprint",
  "generatedAt",
]);

const ALLOWED_METRIC_KEYS = new Set(["count", "runs", "avgRounds"]);
const ALLOWED_ENV_KEYS = new Set(["os", "ide"]);

const VALID_SIGNAL_TYPES = new Set([
  "HIGH_ROUND_COUNT",
  "ABORTED_RUN",
  "HUMAN_CATCH",
  "REPEATED_HOOK_BLOCK",
  "REPEATED_HOOK_WARNING",
  "REQUEST_CHANGES_PATTERN",
]);

const REMINDER_OR_WARNING_GUARDS = new Set([
  "test-after-edit-stop",
  "evidence-gate",
  "evidence-gate-stop",
  "hygiene-check",
  "bpmn-check",
  "large-read-guard",
]);

const VALID_OS = new Set(["windows", "linux", "macos", "other"]);
const VALID_IDES = new Set(["antigravity", "copilot", "claude", "cursor", "codex", "gemini-cli", "unknown"]);

const SEMVER_RE = /^\d+\.\d+\.\d+$/;
const COMPONENT_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const FINGERPRINT_RE = /^[a-f0-9]{16}$/;

const FORBIDDEN_PATTERNS = [
  { name: "AWS Access Key", re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: "Private Key Block", re: /-----BEGIN (?:RSA |EC |OPENSSH |)PRIVATE KEY-----/ },
  { name: "GitHub Token", re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36}\b/ },
  { name: "JWT", re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/ },
  { name: "Email", re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/ },
  { name: "URL", re: /\bhttps?:\/\/\S+/i },
  { name: "IPv4", re: /\b(?:\d{1,3}\.){3}\d{1,3}\b/ },
  { name: "Jira Key", re: /\b[A-Z]{2,10}-\d{1,6}\b/ },
  { name: "Absolute Path", re: /(?:[A-Za-z]:\\|\/(?:Users|home|var|etc|tmp|Projects)\/)/i },
];

export function detectOs(platform = process.platform) {
  if (platform === "win32") return "windows";
  if (platform === "linux") return "linux";
  if (platform === "darwin") return "macos";
  return "other";
}

export function normalizeIde(rawIde) {
  const value = String(rawIde ?? "unknown").trim().toLowerCase();
  return VALID_IDES.has(value) ? value : "unknown";
}

export function loadCatalogMetadata(catalogPath = resolve(ROOT, "catalog.json")) {
  const dir = dirname(catalogPath);
  const candidates = [
    catalogPath,
    resolve(dir, "federated-catalog.json"),
    resolve(dir, ".federated-ai-skills-manifest.json"),
  ];
  const resolved = candidates.find((p) => existsSync(p));
  if (!resolved) {
    return { catalogVersion: "0.0.0", knownComponents: new Set(["custom"]) };
  }
  const data = JSON.parse(readFileSync(resolved, "utf8"));
  const knownComponents = new Set(["custom"]);
  for (const item of data.skills ?? []) {
    if (typeof item?.name === "string" && COMPONENT_RE.test(item.name)) {
      knownComponents.add(item.name);
    }
  }
  for (const item of data.agents ?? []) {
    if (typeof item?.name === "string" && COMPONENT_RE.test(item.name)) {
      knownComponents.add(item.name);
    }
  }
  for (const section of ["skills", "agents"]) {
    for (const name of Object.keys(data.versions?.[section] ?? {})) {
      if (COMPONENT_RE.test(name)) knownComponents.add(name);
    }
  }
  const version = typeof data.catalogVersion === "string" && SEMVER_RE.test(data.catalogVersion)
    ? data.catalogVersion
    : "0.0.0";
  return { catalogVersion: version, knownComponents };
}

export function sanitizeComponentName(rawName, knownComponents, allowGuardPrefix = false) {
  const cleaned = String(rawName ?? "").trim().toLowerCase();
  if (knownComponents.has(cleaned)) return cleaned;
  if (allowGuardPrefix && COMPONENT_RE.test(cleaned)) return cleaned;
  return "custom";
}

export function computeFingerprint({ catalogVersion, signalType, component }) {
  return createHash("sha256")
    .update(`${SCHEMA_VERSION}|${catalogVersion}|${signalType}|${component}`)
    .digest("hex")
    .slice(0, 16);
}

export function validateFeedbackPayload(payload) {
  const errors = [];
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { valid: false, errors: ["Payload must be a plain JSON object."] };
  }

  for (const key of Object.keys(payload)) {
    if (!ALLOWED_TOP_KEYS.has(key)) {
      errors.push(`Unexpected top-level field: ${key}`);
    }
  }

  for (const req of ALLOWED_TOP_KEYS) {
    if (!(req in payload)) {
      errors.push(`Missing required field: ${req}`);
    }
  }

  if (payload.schemaVersion !== SCHEMA_VERSION) {
    errors.push(`Invalid schemaVersion: expected '${SCHEMA_VERSION}'.`);
  }
  if (typeof payload.catalogVersion !== "string" || !SEMVER_RE.test(payload.catalogVersion)) {
    errors.push("Invalid catalogVersion (expected semver X.Y.Z).");
  }
  if (!VALID_SIGNAL_TYPES.has(payload.signalType)) {
    errors.push(`Invalid signalType: '${payload.signalType}'.`);
  }
  if (typeof payload.component !== "string" || !COMPONENT_RE.test(payload.component)) {
    errors.push("Invalid component name (must match lowercase slug).");
  }
  if (typeof payload.fingerprint !== "string" || !FINGERPRINT_RE.test(payload.fingerprint)) {
    errors.push("Invalid fingerprint (expected 16 lowercase hex chars).");
  }
  if (typeof payload.generatedAt !== "string" || Number.isNaN(Date.parse(payload.generatedAt))) {
    errors.push("Invalid generatedAt (expected ISO-8601 date-time).");
  }

  if (!payload.metrics || typeof payload.metrics !== "object" || Array.isArray(payload.metrics)) {
    errors.push("metrics must be an object.");
  } else {
    for (const key of Object.keys(payload.metrics)) {
      if (!ALLOWED_METRIC_KEYS.has(key)) {
        errors.push(`Unexpected metrics field: ${key}`);
      }
    }
    const { count, runs, avgRounds } = payload.metrics;
    if (!Number.isInteger(count) || count < 1 || count > 100000) {
      errors.push("metrics.count must be an integer between 1 and 100000.");
    }
    if (runs !== undefined && (!Number.isInteger(runs) || runs < 1 || runs > 100000)) {
      errors.push("metrics.runs must be an integer between 1 and 100000.");
    }
    if (avgRounds !== undefined && (typeof avgRounds !== "number" || !Number.isFinite(avgRounds) || avgRounds < 1 || avgRounds > 1000)) {
      errors.push("metrics.avgRounds must be a number between 1 and 1000.");
    }
  }

  if (!payload.environment || typeof payload.environment !== "object" || Array.isArray(payload.environment)) {
    errors.push("environment must be an object.");
  } else {
    for (const key of Object.keys(payload.environment)) {
      if (!ALLOWED_ENV_KEYS.has(key)) {
        errors.push(`Unexpected environment field: ${key}`);
      }
    }
    if (!VALID_OS.has(payload.environment.os)) {
      errors.push(`Invalid environment.os: '${payload.environment.os}'.`);
    }
    if (!VALID_IDES.has(payload.environment.ide)) {
      errors.push(`Invalid environment.ide: '${payload.environment.ide}'.`);
    }
  }

  // Fail-closed scan over serialized payload values for any accidental sensitive data
  const serialized = JSON.stringify(payload);
  for (const pattern of FORBIDDEN_PATTERNS) {
    if (pattern.re.test(serialized)) {
      errors.push(`Sensitive pattern blocked (${pattern.name}).`);
    }
  }

  return { valid: errors.length === 0, errors };
}

export function buildFeedbackPayloads({
  runSummary = { totalRuns: 0, byPipeline: {} },
  hookSummary = { totalInterventions: 0, byGuard: {} },
  catalogVersion = "0.0.0",
  knownComponents = new Set(["custom"]),
  os = detectOs(),
  ide = "unknown",
  thresholds = DEFAULT_THRESHOLDS,
  now = new Date().toISOString(),
} = {}) {
  const t = { ...DEFAULT_THRESHOLDS, ...thresholds };
  const safeOs = VALID_OS.has(os) ? os : "other";
  let safeIde = normalizeIde(ide);
  if (safeIde === "unknown" && hookSummary?.byDialect) {
    const dominant = Object.entries(hookSummary.byDialect)
      .filter(([dialect]) => VALID_IDES.has(String(dialect).toLowerCase()) && dialect !== "unknown")
      .sort((a, b) => Number(b[1]) - Number(a[1]))[0];
    if (dominant) safeIde = normalizeIde(dominant[0]);
  }
  const candidates = [];

  const pushCandidate = (signalType, component, metrics) => {
    const payload = {
      schemaVersion: SCHEMA_VERSION,
      catalogVersion,
      signalType,
      component,
      metrics,
      environment: { os: safeOs, ide: safeIde },
      fingerprint: computeFingerprint({ catalogVersion, signalType, component }),
      generatedAt: now,
    };
    const check = validateFeedbackPayload(payload);
    if (check.valid) {
      candidates.push(payload);
    }
  };

  for (const [pipeline, stats] of Object.entries(runSummary?.byPipeline ?? {})) {
    const component = sanitizeComponentName(pipeline, knownComponents, false);
    const runs = Number(stats?.runs ?? 0);
    const aborted = Number(stats?.aborted ?? 0);
    const avgRounds = Number(stats?.avgRounds ?? 1);
    const humanCatches = Number(stats?.humanCatches ?? 0);
    const requestChanges = Number(stats?.requestChanges ?? 0);

    if (aborted >= t.minAborted) {
      pushCandidate("ABORTED_RUN", component, { count: aborted, runs });
    }
    if (runs >= t.minRunsForAvgRounds && avgRounds >= t.minAvgRounds) {
      pushCandidate("HIGH_ROUND_COUNT", component, { count: runs, runs, avgRounds });
    }
    if (humanCatches >= t.minHumanCatches) {
      pushCandidate("HUMAN_CATCH", component, { count: humanCatches, runs });
    }
    if (requestChanges >= t.minRequestChanges) {
      pushCandidate("REQUEST_CHANGES_PATTERN", component, { count: requestChanges, runs });
    }
  }

  for (const [guard, countRaw] of Object.entries(hookSummary?.byGuard ?? {})) {
    if (NON_BLOCKING_TELEMETRY_GUARDS.has(guard)) continue;
    const count = Number(countRaw ?? 0);
    if (count >= t.minHookBlocks) {
      const component = sanitizeComponentName(guard, knownComponents, true);
      const signalType = REMINDER_OR_WARNING_GUARDS.has(guard)
        ? "REPEATED_HOOK_WARNING"
        : "REPEATED_HOOK_BLOCK";
      pushCandidate(signalType, component, { count });
    }
  }

  // Deduplicate by fingerprint keeping the highest count
  const deduped = new Map();
  for (const item of candidates) {
    const prev = deduped.get(item.fingerprint);
    if (!prev || item.metrics.count > prev.metrics.count) {
      deduped.set(item.fingerprint, item);
    }
  }

  return [...deduped.values()].sort((a, b) => b.metrics.count - a.metrics.count);
}

export function assertSafeRelayEndpoint(endpoint) {
  let parsed;
  try {
    parsed = new URL(String(endpoint ?? ""));
  } catch (err) {
    debugFailOpen("feedback-reporter:catch1", err);
    throw new Error("Invalid feedback relay endpoint URL.");
  }
  const isLocal = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLocal)) {
    throw new Error("Feedback relay endpoint must use https:// (http:// is allowed only for localhost/127.0.0.1).");
  }
  return parsed.toString();
}

export function buildGitHubIssueUrl(payload, repo = process.env.FEDERATED_FEEDBACK_REPO ?? DEFAULT_GITHUB_REPO) {
  const validation = validateFeedbackPayload(payload);
  if (!validation.valid) {
    throw new Error(`Cannot build issue URL for invalid payload: ${validation.errors.join("; ")}`);
  }
  const safeRepo = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(String(repo)) ? repo : DEFAULT_GITHUB_REPO;
  const title = `[feedback] ${payload.signalType} on ${payload.component} (v${payload.catalogVersion})`;
  const body = [
    `Anonymous feedback event (\`fingerprint:${payload.fingerprint}\`).`,
    "",
    "| Field | Value |",
    "| :--- | :--- |",
    `| Signal | \`${payload.signalType}\` |`,
    `| Component | \`${payload.component}\` |`,
    `| Catalog Version | \`${payload.catalogVersion}\` |`,
    `| Metrics | \`${JSON.stringify(payload.metrics)}\` |`,
    `| Environment | \`${payload.environment.os}\` / \`${payload.environment.ide}\` |`,
    `| Timestamp | \`${payload.generatedAt}\` |`,
  ].join("\n");
  const params = new URLSearchParams({
    labels: "feedback,automated",
    title,
    body,
  });
  return `https://github.com/${safeRepo}/issues/new?${params.toString()}`;
}

export async function sendFeedbackPayload(payload, {
  endpoint = process.env.FEDERATED_FEEDBACK_ENDPOINT,
  confirmed = false,
  dryRun = false,
  timeoutMs = 8000,
  fetchImpl = globalThis.fetch,
} = {}) {
  if (!confirmed) {
    throw new Error("Explicit user confirmation is required before sending feedback (pass --confirm / confirmed: true).");
  }

  const validation = validateFeedbackPayload(payload);
  if (!validation.valid) {
    throw new Error(`Feedback payload blocked by fail-closed validator: ${validation.errors.join("; ")}`);
  }

  if (dryRun) {
    return { status: "DRY_RUN", sent: false, payload };
  }

  const safeUrl = assertSafeRelayEndpoint(endpoint);
  if (typeof fetchImpl !== "function") {
    throw new Error("No fetch implementation available.");
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(safeUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Relay endpoint responded with HTTP ${res.status}.`);
    }
    return { status: "SENT", sent: true, httpStatus: res.status, fingerprint: payload.fingerprint };
  } finally {
    clearTimeout(timer);
  }
}

function getFlag(args, flag) {
  const idx = args.indexOf(flag);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : null;
}

export async function main(argv = process.argv.slice(2)) {
  const cmd = argv[0] ?? "preview";
  const jsonMode = argv.includes("--json");
  const runsFile = resolveDefaultRunLogPath({ fileArg: getFlag(argv, "--runs-file"), cwd: process.cwd() });
  const telemetryFile = getFlag(argv, "--telemetry-file") ?? getDefaultTelemetryPath();
  const ide = getFlag(argv, "--ide") ?? process.env.FEDERATED_IDE ?? "unknown";
  const catalogPath = getFlag(argv, "--catalog") ?? resolve(ROOT, "catalog.json");

  const { catalogVersion, knownComponents } = loadCatalogMetadata(catalogPath);
  const runSummary = summarizeRunLog(runsFile);
  const hookSummary = summarizeHookEvents(telemetryFile);
  const candidates = buildFeedbackPayloads({
    runSummary,
    hookSummary,
    catalogVersion,
    knownComponents,
    ide,
  });

  if (cmd === "preview") {
    const withUrls = candidates.map((c) => ({ ...c, issueUrl: buildGitHubIssueUrl(c) }));
    if (jsonMode) {
      console.log(JSON.stringify({ catalogVersion, candidates: withUrls }, null, 2));
      return 0;
    }
    console.log(`=== Anonymous Feedback Candidates (${withUrls.length}) — NOT SENT ===`);
    if (withUrls.length === 0) {
      console.log("No local signals crossed reporting thresholds yet.");
      return 0;
    }
    for (const c of withUrls) {
      console.log(
        `- [${c.fingerprint}] ${c.signalType} component=${c.component} count=${c.metrics.count} os=${c.environment.os} ide=${c.environment.ide}`,
      );
      console.log(`  GitHub login URL: ${c.issueUrl}`);
    }
    console.log("\nAsk the user for explicit consent before sending:");
    console.log("  Option A (Relay): node scripts/feedback-reporter.mjs send --fingerprint <id> --confirm");
    console.log("  Option B (GitHub login): open the sanitized pre-filled URL above in the browser.");
    return 0;
  }

  if (cmd === "send") {
    const fingerprint = getFlag(argv, "--fingerprint");
    const confirmed = argv.includes("--confirm");
    const dryRun = argv.includes("--dry-run");
    const endpoint = getFlag(argv, "--endpoint") ?? process.env.FEDERATED_FEEDBACK_ENDPOINT;

    if (!fingerprint) {
      console.error("Missing required flag: --fingerprint <hex16>");
      return 1;
    }
    const target = candidates.find((c) => c.fingerprint === fingerprint);
    if (!target) {
      console.error(`No candidate found for fingerprint '${fingerprint}'.`);
      return 1;
    }

    try {
      const result = await sendFeedbackPayload(target, { endpoint, confirmed, dryRun });
      if (jsonMode) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        console.log(`${result.status}: fingerprint=${target.fingerprint} signalType=${target.signalType} component=${target.component}`);
      }
      return 0;
    } catch (err) {
      console.error(`BLOCKED: ${err.message}`);
      return 1;
    }
  }

  console.error(`Unknown command '${cmd}'. Use 'preview' or 'send'.`);
  return 1;
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  const entry = resolve(process.argv[1]);
  const self = fileURLToPath(import.meta.url);
  return process.platform === "win32" ? entry.toLowerCase() === self.toLowerCase() : entry === self;
})();
if (isMain) {
  if (process.argv.slice(2).some((a) => a === "--help" || a === "-h")) { console.log("Usage: *   node scripts/feedback-reporter.mjs preview [--json] [--runs-file <path>] [--telemetry-file <path>] [--ide <ide>]"); process.exit(0); }
  const code = await main();
  process.exit(code);
}
