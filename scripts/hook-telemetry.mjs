/**
 * Telemetry event logging, signal acknowledgment, and summary helpers
 * extracted from scripts/hook-guard.mjs (zero external dependencies).
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

export const NON_BLOCKING_TELEMETRY_GUARDS = new Set(["strategic-compact", "pre-compact"]);
export const DEFAULT_SIGNAL_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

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
  } catch {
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
  } catch {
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
    } catch {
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
    } catch {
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
