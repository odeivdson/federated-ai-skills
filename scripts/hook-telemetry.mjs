/**
 * Telemetry event logging, signal acknowledgment, and summary helpers
 * extracted from scripts/hook-guard.mjs (zero external dependencies).
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

function debugFailOpen(scope, err) {
  if (process.env.FEDERATED_DEBUG === "1") {
    process.stderr.write(`[federated:debug] ${scope}: ${err?.message ?? err}\n`);
  }
}

export const NON_BLOCKING_TELEMETRY_GUARDS = new Set(["strategic-compact", "pre-compact"]);
export const DEFAULT_SIGNAL_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
export const DEFAULT_RUNTIME_MODE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const VALID_HOOK_MODES = new Set(["normal", "fast"]);
const VALID_REVIEW_MODES = new Set(["auto", "single"]);

export function getDefaultArtifactsBaseDir() {
  return (
    process.env.FEDERATED_ARTIFACTS_DIR?.trim() ||
    (process.platform === "win32"
      ? join(`${process.env.SystemDrive || "C:"}\\`, "temp", "federated-ai-skills")
      : "/tmp/federated-ai-skills")
  );
}

export function getDefaultTelemetryPath(baseDir = getDefaultArtifactsBaseDir()) {
  return join(baseDir, "_hook-events.jsonl");
}

export function recordHookEvent(
  { dialect, event, guard, decision, repo },
  { telemetryPath = getDefaultTelemetryPath(), disableTelemetry = process.env.FEDERATED_HOOK_TELEMETRY === "0" } = {},
) {
  if (disableTelemetry || !telemetryPath) return;
  try {
    mkdirSync(dirname(telemetryPath), { recursive: true });
    const entry = {
      ts: new Date().toISOString(),
      dialect,
      event,
      guard,
      decision,
      repo: String(repo || "unknown").slice(0, 64),
    };
    appendFileSync(telemetryPath, `${JSON.stringify(entry)}\n`, "utf8");
  } catch (err) {
    debugFailOpen("hook-telemetry:44", err);
    // Never break a hook call on telemetry I/O errors.
  }
}

export function getDefaultSignalAckPath(baseDir = getDefaultArtifactsBaseDir()) {
  return join(baseDir, "_signal-ack.json");
}

export function readSignalAckTimestamp(baseDir = getDefaultArtifactsBaseDir(), repo = null) {
  const ackPath = getDefaultSignalAckPath(baseDir);
  if (!existsSync(ackPath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(ackPath, "utf8"));
    const globalIso = typeof parsed?.global === "string" ? parsed.global : null;
    const repoKey = repo ? String(repo).trim().toLowerCase() : null;
    const repoIso = repoKey && typeof parsed?.repos?.[repoKey] === "string" ? parsed.repos[repoKey] : null;
    if (globalIso && repoIso) {
      return Date.parse(repoIso) >= Date.parse(globalIso) ? repoIso : globalIso;
    }
    return repoIso || globalIso || null;
  } catch (err) {
    debugFailOpen("hook-telemetry:65", err);
    return null;
  }
}

export function acknowledgeSignals({
  baseDir = getDefaultArtifactsBaseDir(),
  repo = null,
  now = new Date().toISOString(),
} = {}) {
  const ackPath = getDefaultSignalAckPath(baseDir);
  let state = { repos: {} };
  if (existsSync(ackPath)) {
    try {
      const parsed = JSON.parse(readFileSync(ackPath, "utf8"));
      if (parsed && typeof parsed === "object") {
        state = {
          ...(typeof parsed.global === "string" ? { global: parsed.global } : {}),
          repos: parsed.repos && typeof parsed.repos === "object" ? { ...parsed.repos } : {},
        };
      }
    } catch (err) {
      debugFailOpen("hook-telemetry:86", err);
      state = { repos: {} };
    }
  }
  const repoKey = repo ? String(repo).trim().toLowerCase() : null;
  if (repoKey) {
    state.repos[repoKey] = now;
  } else {
    state.global = now;
  }
  mkdirSync(dirname(ackPath), { recursive: true });
  const tmpPath = `${ackPath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmpPath, `${JSON.stringify(state, null, 2)}\n`, "utf8");
  renameSync(tmpPath, ackPath);
  return { ackPath, scope: repo || "all", acknowledgedAt: now };
}

export function summarizeHookEvents(
  telemetryPath = getDefaultTelemetryPath(),
  { repo = null, since = null, strictSince = false } = {},
) {
  if (!telemetryPath || !existsSync(telemetryPath)) {
    return { totalInterventions: 0, byGuard: {}, byDecision: {}, byRepo: {}, byDialect: {} };
  }
  const repoFilter = repo ? String(repo).trim().toLowerCase() : null;
  const sinceMs = since ? Date.parse(since) : Number.NaN;
  const hasSince = Number.isFinite(sinceMs);
  const lines = readFileSync(telemetryPath, "utf8").split(/\r?\n/).filter((l) => l.trim());
  const byGuard = {};
  const byDecision = {};
  const byRepo = {};
  const byDialect = {};
  let totalInterventions = 0;

  for (const line of lines) {
    let row;
    try {
      row = JSON.parse(line);
    } catch (err) {
      debugFailOpen("hook-telemetry:124", err);
      continue;
    }
    if (!row?.guard) continue;
    if (repoFilter && String(row.repo ?? "").trim().toLowerCase() !== repoFilter) {
      continue;
    }
    if (hasSince) {
      const rowMs = row.ts ? Date.parse(row.ts) : Number.NaN;
      if (Number.isFinite(rowMs)) {
        if (rowMs <= sinceMs) continue;
      } else if (strictSince) {
        continue;
      }
    }
    totalInterventions++;
    byGuard[row.guard] = (byGuard[row.guard] ?? 0) + 1;
    if (row.decision) byDecision[row.decision] = (byDecision[row.decision] ?? 0) + 1;
    if (row.repo) byRepo[row.repo] = (byRepo[row.repo] ?? 0) + 1;
    if (row.dialect) byDialect[row.dialect] = (byDialect[row.dialect] ?? 0) + 1;
  }

  return { totalInterventions, byGuard, byDecision, byRepo, byDialect };
}

export function getDefaultRuntimeModePath(homeDir = homedir()) {
  const override = process.env.FEDERATED_RUNTIME_MODE_PATH?.trim();
  return override ? resolve(override) : join(homeDir, ".federated-runtime.json");
}

function defaultRuntimeMode(source = "default", reason = null, valid = true) {
  return {
    hookMode: "normal",
    reviewMode: "auto",
    source,
    reason,
    expiresAt: null,
    valid,
  };
}

/**
 * Reads ~/.federated-runtime.json with strict validation and safe defaults.
 * Any malformed JSON, wrong type, unknown enum value, or expired TTL safely falls back to normal/auto.
 */
export function readRuntimeMode({ filePath = getDefaultRuntimeModePath(), nowMs = Date.now() } = {}) {
  if (!filePath || !existsSync(filePath)) return defaultRuntimeMode("default");
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(filePath, "utf8"));
  } catch (err) {
    debugFailOpen("hook-telemetry:174", err);
    return defaultRuntimeMode("default-invalid-file", "Malformed JSON; fell back to defaults", false);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return defaultRuntimeMode("default-invalid-file", "Expected JSON object; fell back to defaults", false);
  }

  const expiresAt = typeof parsed.expiresAt === "string" ? parsed.expiresAt : null;
  if (expiresAt) {
    const expMs = Date.parse(expiresAt);
    if (Number.isFinite(expMs) && expMs <= nowMs) {
      return defaultRuntimeMode("default-expired", `Expired at ${expiresAt}`, true);
    }
  }

  const rawHook = typeof parsed.hookMode === "string" ? parsed.hookMode.trim().toLowerCase() : "";
  const rawReview = typeof parsed.reviewMode === "string" ? parsed.reviewMode.trim().toLowerCase() : "";
  const hookValid = rawHook === "" || VALID_HOOK_MODES.has(rawHook);
  const reviewValid = rawReview === "" || VALID_REVIEW_MODES.has(rawReview);

  return {
    hookMode: VALID_HOOK_MODES.has(rawHook) ? rawHook : "normal",
    reviewMode: VALID_REVIEW_MODES.has(rawReview) ? rawReview : "auto",
    source: parsed.source === "auto" ? "auto" : "file",
    reason: typeof parsed.reason === "string" ? parsed.reason : null,
    expiresAt,
    valid: hookValid && reviewValid,
  };
}

export function writeRuntimeMode({
  hookMode = "fast",
  reviewMode = "single",
  reason = "Detected slow hook execution",
  source = "auto",
  filePath = getDefaultRuntimeModePath(),
  ttlMs = DEFAULT_RUNTIME_MODE_TTL_MS,
  nowMs = Date.now(),
} = {}) {
  const safeHookMode = VALID_HOOK_MODES.has(String(hookMode).toLowerCase())
    ? String(hookMode).toLowerCase()
    : "normal";
  const safeReviewMode = VALID_REVIEW_MODES.has(String(reviewMode).toLowerCase())
    ? String(reviewMode).toLowerCase()
    : "auto";
  const data = {
    hookMode: safeHookMode,
    reviewMode: safeReviewMode,
    source,
    reason,
    updatedAt: new Date(nowMs).toISOString(),
    expiresAt: ttlMs > 0 ? new Date(nowMs + ttlMs).toISOString() : null,
  };
  mkdirSync(dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${nowMs}.tmp`;
  writeFileSync(tmpPath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  renameSync(tmpPath, filePath);
  return { filePath, ...data };
}

export function resolveEffectiveHookMode({ env = process.env, filePath = getDefaultRuntimeModePath(), nowMs = Date.now() } = {}) {
  const envRaw = String(env.FEDERATED_HOOK_MODE ?? "").trim().toLowerCase();
  if (envRaw && VALID_HOOK_MODES.has(envRaw)) {
    const fileMode = readRuntimeMode({ filePath, nowMs });
    return {
      hookMode: envRaw,
      reviewMode: String(env.FEDERATED_REVIEW_MODE ?? "").trim().toLowerCase() === "single" ? "single" : fileMode.reviewMode,
      source: "env",
      reason: `FEDERATED_HOOK_MODE=${envRaw}`,
      filePath,
    };
  }
  const fileMode = readRuntimeMode({ filePath, nowMs });
  return {
    ...fileMode,
    reviewMode: VALID_REVIEW_MODES.has(String(env.FEDERATED_REVIEW_MODE ?? "").trim().toLowerCase())
      ? String(env.FEDERATED_REVIEW_MODE).trim().toLowerCase()
      : fileMode.reviewMode,
    filePath,
  };
}

if (process.argv[1] && (await import("node:path")).resolve(process.argv[1]).toLowerCase() === (await import("node:url")).fileURLToPath(import.meta.url).toLowerCase()) {
  console.error("Internal helper module. Run: node scripts/hook-guard.mjs");
  process.exit(1);
}
