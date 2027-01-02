/**
 * Stop-hook verification, pipeline/outcome inference, and auto run-log recording
 * extracted from scripts/hook-guard.mjs (zero external dependencies).
 */
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { normalizeInput } from "./hook-input.mjs";
import { formatStopContinue } from "./hook-protocols.mjs";
import { getStateFilePath, readHookState, writeHookState } from "./hook-state.mjs";
import { getDefaultArtifactsBaseDir, getDefaultTelemetryPath, recordHookEvent } from "./hook-telemetry.mjs";
import { debugFailOpen } from "./shared-utils.mjs";

export const MAX_REPORT_STOP_ROUNDS = 2;

export function inferPipelineFromReportPath(reportPath) {
  const slug = basename(String(reportPath ?? ""))
    .toLowerCase()
    .replace(/^\d{8}-\d{6}-/, "")
    .replace(/\.[^.]+$/, "");
  if (/(?:code-review|review-report|pr-review)/.test(slug)) return "pr-reviewer";
  if (/(?:security-audit|threat-model)/.test(slug)) return "security-auditor";
  if (/(?:app-audit|proactive-audit)/.test(slug)) return "proactive-app-audit";
  if (/(?:impact-map|legacy-impact)/.test(slug)) return "legacy-impact-map";
  if (/context-curator/.test(slug)) return "context-curator";
  if (/implementation-plan/.test(slug)) return "spec-to-plan";
  if (/postmortem/.test(slug)) return "postmortem-blameless-writer";
  if (/release-briefing/.test(slug)) return "release-status-briefing";
  if (/shift-handoff/.test(slug)) return "oncall-shift-handoff";
  if (/frontend-audit/.test(slug)) return "frontend-a11y-perf-audit";
  if (/concurrency-audit/.test(slug)) return "concurrency-race-audit";
  return /^[a-z0-9][a-z0-9_-]{0,63}$/.test(slug) ? slug : "custom";
}

export function inferReportOutcome(content) {
  const head = String(content ?? "").slice(0, 4000);
  let verdict = "PASS";
  if (/\bREQUEST_CHANGES\b/.test(head)) verdict = "REQUEST_CHANGES";
  else if (/\bAPPROVE\b/.test(head)) verdict = "APPROVE";
  else if (/\b(?:NO-GO|BLOCKED)\b/.test(head)) verdict = "FAIL";

  let risk = "MEDIUM";
  if (/\b(?:CRITICAL|P0\s+Critical|HIGH)\b/.test(head)) risk = "HIGH";
  else if (/\bLOW\b/.test(head)) risk = "LOW";

  return { verdict, risk };
}

function recordAutoStopRun({
  reportPath,
  content,
  rootDir,
  rounds,
  telemetryPath,
  disableTelemetry,
  appendRunEntryFn,
  inferRepoNameFn,
}) {
  if (disableTelemetry || typeof appendRunEntryFn !== "function") return;
  try {
    const repoRuns = join(rootDir, ".ai", "runs.jsonl");
    const runsLogPath = existsSync(repoRuns)
      ? repoRuns
      : telemetryPath
        ? join(dirname(telemetryPath), "_runs.jsonl")
        : null;
    if (!runsLogPath) return;
    const { verdict, risk } = inferReportOutcome(content);
    appendRunEntryFn(
      {
        pipeline: inferPipelineFromReportPath(reportPath),
        risk,
        verdict,
        rounds: Math.max(1, Number(rounds) || 1),
        repo: inferRepoNameFn(rootDir),
        note: "auto:stop-report",
      },
      runsLogPath,
    );
  } catch (err) {
    debugFailOpen("hook-stop:catch1", err);
    // Never block Stop hook on run-log I/O errors.
  }
}

export function handleStopCore(
  payload,
  {
    baseDir = getDefaultArtifactsBaseDir(),
    dialect: forcedDialect = "auto",
    telemetryPath = getDefaultTelemetryPath(baseDir),
    disableTelemetry = process.env.FEDERATED_HOOK_TELEMETRY === "0",
    verifyReportFn = () => ({ errors: [], warnings: [] }),
    appendRunEntryFn = null,
    inferRepoNameFn = () => "repo",
  } = {},
) {
  const input = normalizeInput(payload, forcedDialect);
  if (input.continuationActive) return {};
  if (input.terminationReason && input.terminationReason !== "NO_TOOL_CALL") return {};

  const statePath = getStateFilePath(input);
  const state = readHookState(statePath);
  const entry = state[input.conversationId];

  if (!entry) {
    return {};
  }

  const rootDir = entry.workspaceRoot || input.workspaceRoot;

  if (entry.lastReportPath && existsSync(entry.lastReportPath)) {
    const content = readFileSync(entry.lastReportPath, "utf8");
    const verification = verifyReportFn(content, rootDir);

    if (verification.errors.length > 0) {
      const nextRound = Number(entry.reportRounds ?? 0) + 1;
      if (nextRound <= MAX_REPORT_STOP_ROUNDS) {
        entry.reportRounds = nextRound;
        state[input.conversationId] = entry;
        writeHookState(statePath, state);
        recordHookEvent(
          {
            dialect: input.dialect,
            event: "Stop",
            guard: "evidence-gate-stop",
            decision: "continue",
            repo: inferRepoNameFn(rootDir),
          },
          { telemetryPath, disableTelemetry },
        );
        const sample = verification.errors.slice(0, 4).join(" | ");
        const attemptTag = ` (attempt ${nextRound}/${MAX_REPORT_STOP_ROUNDS})`;
        return formatStopContinue(
          input.dialect,
          `[federated-evidence-gate]${attemptTag} Report ${entry.lastReportPath} still has ${verification.errors.length} evidence verification error(s): ${sample}. Fix these issues in the report before concluding.`,
        );
      }

      // Circuit breaker: avoid infinite Stop loops when report errors persist.
      recordHookEvent(
        {
          dialect: input.dialect,
          event: "Stop",
          guard: "evidence-gate-stop-max-rounds",
          decision: "allow",
          repo: inferRepoNameFn(rootDir),
        },
        { telemetryPath, disableTelemetry },
      );
      recordAutoStopRun({
        reportPath: entry.lastReportPath,
        content,
        rootDir,
        rounds: nextRound,
        telemetryPath,
        disableTelemetry,
        appendRunEntryFn,
        inferRepoNameFn,
      });
      delete entry.lastReportPath;
      delete entry.errorCount;
      delete entry.reportRounds;
    } else {
      recordAutoStopRun({
        reportPath: entry.lastReportPath,
        content,
        rootDir,
        rounds: Number(entry.reportRounds ?? 0) + 1,
        telemetryPath,
        disableTelemetry,
        appendRunEntryFn,
        inferRepoNameFn,
      });
      delete entry.lastReportPath;
      delete entry.errorCount;
      delete entry.reportRounds;
    }
  }

  if (entry.dirtyCode && !entry.testReminderSent) {
    const edited = entry.lastEditedFile || "source/test file(s)";
    const preserved = entry.toolCallCount
      ? { toolCallCount: entry.toolCallCount, workspaceRoot: rootDir, updatedAt: new Date().toISOString() }
      : null;
    if (preserved) {
      state[input.conversationId] = preserved;
    } else {
      delete state[input.conversationId];
    }
    writeHookState(statePath, state);
    recordHookEvent(
      {
        dialect: input.dialect,
        event: "Stop",
        guard: "test-after-edit-stop",
        decision: "continue",
        repo: inferRepoNameFn(rootDir),
      },
      { telemetryPath, disableTelemetry },
    );
    return formatStopContinue(
      input.dialect,
      `[federated-test-gate] Code was modified (${edited}) without running automated tests afterward. Run the repository's test suite ({{CMD_TEST}}, e.g., npm test, dotnet test, pytest, go test) before concluding, or explicitly state if no automated tests exist.`,
    );
  }

  if (entry.toolCallCount) {
    state[input.conversationId] = {
      toolCallCount: entry.toolCallCount,
      workspaceRoot: rootDir,
      updatedAt: new Date().toISOString(),
    };
  } else {
    delete state[input.conversationId];
  }
  writeHookState(statePath, state);
  return {};
}

if (process.argv[1] && (await import("node:path")).resolve(process.argv[1]).toLowerCase() === (await import("node:url")).fileURLToPath(import.meta.url).toLowerCase()) {
  console.error("Internal helper module. Run: node scripts/hook-guard.mjs");
  process.exit(1);
}
