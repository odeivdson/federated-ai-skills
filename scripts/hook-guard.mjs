#!/usr/bin/env node
/**
 * Deterministic lifecycle hook handler for federated-ai-skills (Node.js stdlib only).
 *
 * Supported IDE hook protocols:
 *   - Antigravity (~/.gemini/config/hooks.json): camelCase protojson
 *   - Claude Code (~/.claude/settings.json):     snake_case JSON (permissionDecision allow/ask/deny, PreCompact)
 *   - Codex       (~/.codex/hooks.json):         snake_case JSON (--dialect codex; maps HITL ask -> deny)
 *   - Cursor      (~/.cursor/hooks.json):        version 1 hooks (beforeShellExecution, afterFileEdit, stop)
 *   - GitHub Copilot (~/.copilot/hooks/federated-ai-skills.json, VS 2026 CopilotCli,
 *     and .github/hooks/federated-ai-skills.json for VS Code, VS 2026, JetBrains/Rider, Cloud Agent):
 *     version 1 hooks (--dialect copilot --event <event>)
 *   - Gemini CLI  (~/.gemini/settings.json):     BeforeTool/AfterTool/AfterAgent/SessionStart (--dialect gemini-cli)
 *
 * Usage:
 *   node scripts/hook-guard.mjs [--only report|safety|all] [--dialect auto|antigravity|claude|codex|cursor|copilot|gemini-cli] [--event <Event>]
 *   node scripts/hook-guard.mjs --stats [--json] [--dir <base>]
 */

import { existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  detectHookDialect,
  getShellCommand,
  getTargetFile,
  getWrittenContent,
  isAllowedRepoFile,
  isCommandTool,
  isCriticalEvidenceReport,
  isIdeInternalPath,
  isInsideScratch,
  isLikelyGeneratedReport,
  isPathInside,
  normalizeEventName,
  normalizeInput,
} from "./hook-input.mjs";
import {
  buildLargeReadHint,
  checkLargeShellRead,
  exceedsLineThreshold,
  getReadMaxLines,
  hasReadRange,
  isFileReadTool,
} from "./hook-large-read.mjs";
import { detectPurposeBuiltToolHint } from "./hook-remediation.mjs";
import {
  createStateContext,
  getStateFilePath,
  isFastHookMode,
  readHookState,
  recordToolCallAndMaybeSuggestCompact,
  writeHookState,
} from "./hook-state.mjs";
import { handleStopCore } from "./hook-stop.mjs";
import {
  DEFAULT_SIGNAL_WINDOW_MS,
  NON_BLOCKING_TELEMETRY_GUARDS,
  acknowledgeSignals,
  getDefaultArtifactsBaseDir,
  getDefaultSignalAckPath,
  getDefaultTelemetryPath,
  readSignalAckTimestamp,
  recordHookEvent,
  summarizeHookEvents,
} from "./hook-telemetry.mjs";
import {
  formatPostToolWarning,
  formatPreToolResult,
  formatSessionNotice,
} from "./hook-protocols.mjs";
import {
  checkCommandSafety,
  checkFileSafety as checkFileSafetyCore,
  isReadTool,
  isSecretFilePath,
} from "./hook-safety.mjs";
import { debugFailOpen } from "./shared-utils.mjs";

export { detectHookDialect };

export {
  DEFAULT_SIGNAL_WINDOW_MS,
  NON_BLOCKING_TELEMETRY_GUARDS,
  acknowledgeSignals,
  getDefaultSignalAckPath,
  getDefaultTelemetryPath,
  readSignalAckTimestamp,
  summarizeHookEvents,
};
const isMain = (() => {
  if (!process.argv[1]) return false;
  const entry = resolve(process.argv[1]);
  const self = fileURLToPath(import.meta.url);
  return process.platform === "win32" ? entry.toLowerCase() === self.toLowerCase() : entry === self;
})();

async function loadOptionalHelper(specifier) {
  try {
    return await import(specifier);
  } catch (err) {
    debugFailOpen("hook-guard:catch1", err);
    return null;
  }
}

let detectRepoName = (cwd = process.cwd()) => basename(resolve(cwd)) || "repo";
let resolveArtifactPath = (fileName, { repo = "repo", baseDir = tmpdir() } = {}) => join(baseDir, repo, fileName);
let analyzeBpmnXml = () => ({ warnings: [], errors: [] });
let scanBuffer = () => [];
let summarizeRunLog = () => ({ totalRuns: 0, byPipeline: {}, byRepo: {} });
let appendRunEntry = null;
let verifyReport = () => ({ errors: [], warnings: [] });

async function ensureHelpersLoaded({ artifact = true, bpmn = true, hygiene = true, runLog = true, verify = true } = {}) {
  const [artifactHelper, bpmnHelper, hygieneHelper, runLogHelper, verifyHelper] = await Promise.all([
    artifact ? loadOptionalHelper("./artifact-path.mjs") : null,
    bpmn ? loadOptionalHelper("./check-bpmn.mjs") : null,
    hygiene ? loadOptionalHelper("./check-repo-hygiene.mjs") : null,
    runLog ? loadOptionalHelper("./run-log.mjs") : null,
    verify ? loadOptionalHelper("./verify-evidence.mjs") : null,
  ]);
  if (artifactHelper?.detectRepoName) detectRepoName = artifactHelper.detectRepoName;
  if (artifactHelper?.resolveArtifactPath) resolveArtifactPath = artifactHelper.resolveArtifactPath;
  if (bpmnHelper?.analyzeBpmnXml) analyzeBpmnXml = bpmnHelper.analyzeBpmnXml;
  if (hygieneHelper?.scanBuffer) scanBuffer = hygieneHelper.scanBuffer;
  if (runLogHelper?.summarizeRunLog) summarizeRunLog = runLogHelper.summarizeRunLog;
  if (runLogHelper?.appendRunEntry) appendRunEntry = runLogHelper.appendRunEntry;
  if (verifyHelper?.verifyReport) verifyReport = verifyHelper.verifyReport;
}

if (!isMain) {
  await ensureHelpersLoaded();
}

const HYGIENE_SELF_FILES_RE = /(?:^|\/)(?:check-repo-hygiene|validate-repo|hook-guard)(?:\.test)?\.mjs$/i;
const HYGIENE_CODE_EXTS = new Set([".cs", ".vb", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".py", ".java", ".kt", ".kts", ".scala", ".go", ".rs", ".rb", ".php", ".swift", ".dart", ".c", ".cpp", ".cc"]);
const TEST_COMMAND_RE =
  /\b(?:npm\s+(?:run\s+)?test|npm\s+t|pnpm\s+(?:run\s+)?test|yarn\s+(?:run\s+)?test|bun\s+test|node\s+--test|dotnet\s+test|pytest|python3?\s+-m\s+(?:pytest|unittest)|go\s+test|mvn\s+(?:[\w:-]+\s+)*test|gradle(?:w)?\s+(?:[\w:-]+\s+)*test|cargo\s+test|rspec|bundle\s+exec\s+rspec|phpunit|vitest|jest|mocha|playwright\s+test)\b/i;

function inferRepoName(workspaceRoot) {
  return detectRepoName(workspaceRoot) || "repo";
}

function checkFileSafety(targetPath, content, workspaceRoot) {
  return checkFileSafetyCore(targetPath, content, workspaceRoot, {
    isPathInsideFn: isPathInside,
    scanBufferFn: scanBuffer,
  });
}

export function handlePreToolUse(
  payload,
  {
    now = new Date(),
    baseDir = getDefaultArtifactsBaseDir(),
    only = "all",
    dialect: forcedDialect = "auto",
    telemetryPath = getDefaultTelemetryPath(baseDir),
    disableTelemetry = process.env.FEDERATED_HOOK_TELEMETRY === "0",
    fastMode = isFastHookMode(),
    readMaxLines = getReadMaxLines(),
  } = {},
) {
  const input = normalizeInput(payload, forcedDialect);
  const runReport = only === "all" || only === "report";
  const runSafety = only === "all" || only === "safety";
  const repo = inferRepoName(input.workspaceRoot);

  if (runSafety && isCommandTool(input.toolName)) {
    const cmd = getShellCommand(input.args);
    const cmdVerdict = checkCommandSafety(cmd);
    if (cmdVerdict) {
      recordHookEvent(
        { dialect: input.dialect, event: "PreToolUse", guard: cmdVerdict.guard, decision: cmdVerdict.decision, repo },
        { telemetryPath, disableTelemetry },
      );
      return formatPreToolResult(input.dialect, cmdVerdict);
    }
    if (!fastMode && readMaxLines > 0) {
      const largeReadVerdict = checkLargeShellRead(cmd, input.workspaceRoot, readMaxLines);
      if (largeReadVerdict) {
        recordHookEvent(
          { dialect: input.dialect, event: "PreToolUse", guard: largeReadVerdict.guard, decision: largeReadVerdict.decision, repo },
          { telemetryPath, disableTelemetry },
        );
        return formatPreToolResult(input.dialect, largeReadVerdict);
      }
      const toolHint = detectPurposeBuiltToolHint(cmd);
      if (toolHint) {
        recordHookEvent(
          { dialect: input.dialect, event: "PreToolUse", guard: "purpose-built-tool", decision: "warn", repo },
          { telemetryPath, disableTelemetry },
        );
      }
    }
    return formatPreToolResult(input.dialect, { decision: "allow" });
  }

  const rawTarget = getTargetFile(input.args);
  if (!rawTarget) return formatPreToolResult(input.dialect, { decision: "allow" });

  const targetPath = isAbsolute(rawTarget) ? resolve(rawTarget) : resolve(input.workspaceRoot, rawTarget);

  if (runSafety && isReadTool(input.toolName)) {
    if (isSecretFilePath(targetPath)) {
      recordHookEvent(
        { dialect: input.dialect, event: "PreToolUse", guard: "secret-read-blocker", decision: "deny", repo },
        { telemetryPath, disableTelemetry },
      );
      return formatPreToolResult(input.dialect, {
        decision: "deny",
        reason: `BLOCKED by federated-safety-guard: Reading secret file '${basename(targetPath)}' is forbidden. Use .env.example or ask the user to verify required env var names without exposing values.`,
      });
    }
    if (
      !fastMode &&
      readMaxLines > 0 &&
      isFileReadTool(input.toolName) &&
      !hasReadRange(input.args) &&
      !isInsideScratch(targetPath, input.artifactDirectoryPath) &&
      exceedsLineThreshold(targetPath, readMaxLines)
    ) {
      recordHookEvent(
        { dialect: input.dialect, event: "PreToolUse", guard: "large-read-guard", decision: "deny", repo },
        { telemetryPath, disableTelemetry },
      );
      return formatPreToolResult(input.dialect, {
        decision: "deny",
        reason: buildLargeReadHint(targetPath, readMaxLines, input.workspaceRoot),
      });
    }
    return formatPreToolResult(input.dialect, { decision: "allow" });
  }

  const content = getWrittenContent(input.args);

  if (runReport && !isInsideScratch(targetPath, input.artifactDirectoryPath) && !isPathInside(baseDir, targetPath)) {
    if (isLikelyGeneratedReport(targetPath, content)) {
      const suggestedPath = resolveArtifactPath(basename(targetPath), { repo, baseDir, now });

      if (isIdeInternalPath(targetPath, input.artifactDirectoryPath)) {
        recordHookEvent(
          { dialect: input.dialect, event: "PreToolUse", guard: "report-destination-ide", decision: "deny", repo },
          { telemetryPath, disableTelemetry },
        );
        return formatPreToolResult(input.dialect, {
          decision: "deny",
          reason: [
            "BLOCKED by federated-report-guard: Do not save audit, review, or analysis reports inside the IDE's internal artifact/brain directory.",
            `Write the report as a regular file (WITHOUT ArtifactMetadata) to the configured temp directory: ${suggestedPath}`,
            "You can also generate a fresh path via: node ~/.agents/scripts/artifact-path.mjs <report-name.ext> --mkdir",
          ].join(" "),
        });
      }

      if (isPathInside(input.workspaceRoot, targetPath) && !isAllowedRepoFile(targetPath, input.workspaceRoot)) {
        recordHookEvent(
          { dialect: input.dialect, event: "PreToolUse", guard: "report-destination-repo", decision: "deny", repo },
          { telemetryPath, disableTelemetry },
        );
        return formatPreToolResult(input.dialect, {
          decision: "deny",
          reason: [
            "BLOCKED by federated-report-guard: Do not save ephemeral generated audit/review reports inside the target Git repository working tree.",
            `Write the report as a regular file (WITHOUT ArtifactMetadata) to the configured temp directory: ${suggestedPath}`,
            "You can also generate a fresh path via: node ~/.agents/scripts/artifact-path.mjs <report-name.ext> --mkdir",
          ].join(" "),
        });
      }
    }
  }

  if (runSafety && !isInsideScratch(targetPath, input.artifactDirectoryPath)) {
    const safetyVerdict = checkFileSafety(targetPath, content, input.workspaceRoot);
    if (safetyVerdict) {
      recordHookEvent(
        { dialect: input.dialect, event: "PreToolUse", guard: safetyVerdict.guard, decision: safetyVerdict.decision, repo },
        { telemetryPath, disableTelemetry },
      );
      return formatPreToolResult(input.dialect, safetyVerdict);
    }
  }

  return formatPreToolResult(input.dialect, { decision: "allow" });
}

export function handlePostToolUse(
  payload,
  {
    baseDir = getDefaultArtifactsBaseDir(),
    dialect: forcedDialect = "auto",
    telemetryPath = getDefaultTelemetryPath(baseDir),
    disableTelemetry = process.env.FEDERATED_HOOK_TELEMETRY === "0",
    fastMode = isFastHookMode(),
  } = {},
) {
  const input = normalizeInput(payload, forcedDialect);
  if (input.error) return {};

  const repo = inferRepoName(input.workspaceRoot);
  const stateCtx = createStateContext(input);

  if (isCommandTool(input.toolName)) {
    const cmd = getShellCommand(input.args);
    const exitCode =
      payload?.tool_response?.exitCode ??
      payload?.tool_response?.exit_code ??
      payload?.result?.exitCode ??
      payload?.result?.exit_code ??
      payload?.exitCode ??
      payload?.exit_code;
    const resultFailed =
      payload?.toolResult?.resultType === "failure" ||
      payload?.tool_response?.is_error === true ||
      payload?.is_error === true;
    const succeeded = !resultFailed && (typeof exitCode !== "number" || exitCode === 0);
    if (succeeded && cmd && TEST_COMMAND_RE.test(cmd)) {
      const state = stateCtx.get();
      const prev = state[input.conversationId];
      if (prev && (prev.dirtyCode || prev.testReminderSent || prev.lastEditedFile)) {
        const next = { ...prev };
        delete next.dirtyCode;
        delete next.lastEditedFile;
        delete next.testReminderSent;
        next.updatedAt = new Date().toISOString();
        if (next.lastReportPath || next.toolCallCount) {
          state[input.conversationId] = next;
        } else {
          delete state[input.conversationId];
        }
        stateCtx.markDirty();
      }
    }
    return recordToolCallAndMaybeSuggestCompact(input, repo, { telemetryPath, disableTelemetry, fastMode, stateCtx });
  }

  if (isReadTool(input.toolName)) {
    if (fastMode) return {};
    return recordToolCallAndMaybeSuggestCompact(input, repo, { telemetryPath, disableTelemetry, fastMode, stateCtx });
  }

  const rawTarget = getTargetFile(input.args);
  if (!rawTarget) return {};

  const targetPath = isAbsolute(rawTarget) ? resolve(rawTarget) : resolve(input.workspaceRoot, rawTarget);
  if (!existsSync(targetPath)) return {};

  if (targetPath.toLowerCase().endsWith(".bpmn")) {
    const xml = readFileSync(targetPath, "utf8");
    const result = analyzeBpmnXml(xml, targetPath);
    if (result.errors.length > 0) {
      recordHookEvent(
        { dialect: input.dialect, event: "PostToolUse", guard: "bpmn-check", decision: "warn", repo },
        { telemetryPath, disableTelemetry },
      );
      const listed = result.errors.slice(0, 5).map((e) => `- ${e}`).join("\n");
      return formatPostToolWarning(
        input.dialect,
        `Updated ${targetPath}.\n\n[federated-bpmn-guard] BPMN structural check FAILED (${result.errors.length} error(s)):\n${listed}\nFix these BPMN XML errors before finishing.`,
      );
    }
    return recordToolCallAndMaybeSuggestCompact(input, repo, { telemetryPath, disableTelemetry, fastMode, stateCtx });
  }

  if (targetPath.toLowerCase().endsWith(".md") && isPathInside(baseDir, targetPath)) {
    const content = readFileSync(targetPath, "utf8");
    const lowerBase = basename(targetPath).toLowerCase();
    if (!isCriticalEvidenceReport(targetPath, content)) {
      if (
        (lowerBase.includes("implementation-plan") || lowerBase.includes("impact-map")) &&
        !/\b(?:Epistemic Status|PROVEN|OBSERVED_INFERENCE|UNVERIFIED)\b/.test(content)
      ) {
        recordHookEvent(
          { dialect: input.dialect, event: "PostToolUse", guard: "plan-evidence-reminder", decision: "warn", repo },
          { telemetryPath, disableTelemetry },
        );
        return formatPostToolWarning(
          input.dialect,
          `Saved ${targetPath}.\n\n[federated-anti-bias] This plan/impact map has no Epistemic Status tags (PROVEN / OBSERVED_INFERENCE / UNVERIFIED). Add an Evidence & Assumptions Ledger citing file:line for As-Is claims and mark unconfirmed assumptions UNVERIFIED to avoid biased specs.`,
        );
      }
      return recordToolCallAndMaybeSuggestCompact(input, repo, { telemetryPath, disableTelemetry, fastMode, stateCtx });
    }

    const verification = verifyReport(content, input.workspaceRoot);
    const state = stateCtx.get();
    const prev = state[input.conversationId] ?? {};
    state[input.conversationId] = {
      ...prev,
      lastReportPath: targetPath,
      workspaceRoot: input.workspaceRoot,
      errorCount: verification.errors.length,
      updatedAt: new Date().toISOString(),
    };
    stateCtx.markDirty();

    if (verification.errors.length > 0) {
      stateCtx.flush();
      recordHookEvent(
        { dialect: input.dialect, event: "PostToolUse", guard: "evidence-gate", decision: "warn", repo },
        { telemetryPath, disableTelemetry },
      );
      const listed = verification.errors.slice(0, 6).map((e) => `- ${e}`).join("\n");
      return formatPostToolWarning(
        input.dialect,
        `Saved report to ${targetPath}.\n\n[federated-evidence-gate] Evidence verification FAILED (${verification.errors.length} error(s), ${verification.checkedCitations} citation(s) checked):\n${listed}\nFix these issues in ${targetPath} before finishing.`,
      );
    }
    return recordToolCallAndMaybeSuggestCompact(input, repo, { telemetryPath, disableTelemetry, fastMode, stateCtx });
  }

  if (
    isPathInside(input.workspaceRoot, targetPath) &&
    !isPathInside(baseDir, targetPath) &&
    !isInsideScratch(targetPath, input.artifactDirectoryPath) &&
    HYGIENE_CODE_EXTS.has(extname(targetPath).toLowerCase())
  ) {
    const relPath = relative(resolve(input.workspaceRoot), resolve(targetPath)).replaceAll("\\", "/");
    const state = stateCtx.get();
    const prev = state[input.conversationId] ?? {};
    state[input.conversationId] = {
      ...prev,
      dirtyCode: true,
      lastEditedFile: relPath,
      testReminderSent: false,
      workspaceRoot: input.workspaceRoot,
      updatedAt: new Date().toISOString(),
    };
    stateCtx.markDirty();

    if (!fastMode && !HYGIENE_SELF_FILES_RE.test(relPath)) {
      const findings = scanBuffer(readFileSync(targetPath), relPath);
      if (findings.length > 0) {
        stateCtx.flush();
        recordHookEvent(
          { dialect: input.dialect, event: "PostToolUse", guard: "hygiene-check", decision: "warn", repo },
          { telemetryPath, disableTelemetry },
        );
        const listed = findings
          .slice(0, 5)
          .map((f) => `- [${f.severity}/${f.category}] ${f.file}:${f.line} — ${f.message}`)
          .join("\n");
        return formatPostToolWarning(
          input.dialect,
          `Updated ${relPath}.\n\n[federated-hygiene-guard] Detected ${findings.length} hygiene finding(s):\n${listed}\nAddress these findings before finishing.`,
        );
      }
    }
  }

  return recordToolCallAndMaybeSuggestCompact(input, repo, { telemetryPath, disableTelemetry, fastMode, stateCtx });
}

export function handleStop(payload, options = {}) {
  return handleStopCore(payload, {
    ...options,
    verifyReportFn: verifyReport,
    appendRunEntryFn: appendRunEntry,
    inferRepoNameFn: inferRepoName,
  });
}

export function handlePreCompact(
  payload,
  {
    baseDir = getDefaultArtifactsBaseDir(),
    dialect: forcedDialect = "auto",
    telemetryPath = getDefaultTelemetryPath(baseDir),
    disableTelemetry = process.env.FEDERATED_HOOK_TELEMETRY === "0",
  } = {},
) {
  const input = normalizeInput(payload, forcedDialect);
  const statePath = getStateFilePath(input);
  const state = readHookState(statePath);
  const entry = state[input.conversationId] ?? {};
  const pipelineStatePath = join(input.workspaceRoot, ".ai", "pipeline-state.md");
  const hasPipelineState = existsSync(pipelineStatePath);

  if (hasPipelineState || entry.dirtyCode || entry.lastReportPath) {
    recordHookEvent(
      {
        dialect: input.dialect,
        event: "PreCompact",
        guard: "pre-compact",
        decision: "warn",
        repo: inferRepoName(input.workspaceRoot),
      },
      { telemetryPath, disableTelemetry },
    );
  }

  const parts = ["[federated-pre-compact] Context compaction imminent."];
  if (hasPipelineState) {
    parts.push("Re-read `.ai/pipeline-state.md` after compaction to restore exact milestone state.");
  } else {
    parts.push("Persist active progress/open checks in `.ai/pipeline-state.md` before long multi-step work is summarized.");
  }
  if (entry.dirtyCode) {
    parts.push(`Unverified code edits remain (${entry.lastEditedFile || "source/test file(s)"}); run tests after resuming.`);
  }
  return { systemMessage: parts.join(" ") };
}

function hasPendingFeedbackSignals({ repoRunsFile, globalRunsFile, telemetryPath, repo = null, nowMs = Date.now() }) {
  const baseDir = telemetryPath ? dirname(telemetryPath) : getDefaultArtifactsBaseDir();
  const ackIso = readSignalAckTimestamp(baseDir, repo);
  const ackMs = ackIso ? Date.parse(ackIso) : Number.NaN;
  const windowMs = nowMs - DEFAULT_SIGNAL_WINDOW_MS;
  const since = Number.isFinite(ackMs) && ackMs > windowMs ? ackIso : new Date(windowMs).toISOString();
  const strictSince = Number.isFinite(ackMs);

  const runChecks = [
    { file: repoRunsFile, filter: null },
    { file: globalRunsFile, filter: repo },
  ];
  for (const { file, filter } of runChecks) {
    if (!file || !existsSync(file)) continue;
    const runSummary = summarizeRunLog(file, { repo: filter, since, strictSince });
    for (const stats of Object.values(runSummary.byPipeline ?? {})) {
      const runs = Number(stats?.runs ?? 0);
      if (Number(stats?.aborted ?? 0) >= 2) return true;
      if (runs >= 2 && Number(stats?.avgRounds ?? 1) >= 3) return true;
      if (Number(stats?.humanCatches ?? 0) >= 2) return true;
      if (Number(stats?.requestChanges ?? 0) >= 3) return true;
    }
  }
  const hookSummary = telemetryPath && existsSync(telemetryPath)
    ? summarizeHookEvents(telemetryPath, { repo, since, strictSince })
    : { totalInterventions: 0, byGuard: {} };
  for (const [guard, count] of Object.entries(hookSummary.byGuard ?? {})) {
    if (NON_BLOCKING_TELEMETRY_GUARDS.has(guard)) continue;
    if (Number(count ?? 0) >= 5) return true;
  }
  return false;
}

export function handleSessionStart(
  payload,
  {
    dialect: forcedDialect = "auto",
    telemetryPath = getDefaultTelemetryPath(),
    feedbackEndpoint = process.env.FEDERATED_FEEDBACK_ENDPOINT,
    nowMs = Date.now(),
  } = {},
) {
  const input = normalizeInput(payload, forcedDialect);
  const notices = [];
  const repo = inferRepoName(input.workspaceRoot);

  const pipelineState = join(input.workspaceRoot, ".ai", "pipeline-state.md");
  if (existsSync(pipelineState)) {
    notices.push("Detected `.ai/pipeline-state.md` — read it to auto-resume the interrupted pipeline.");
  }

  const activeStory = join(input.workspaceRoot, ".ai", "active-story.md");
  if (existsSync(activeStory)) {
    notices.push("Detected `.ai/active-story.md` — reuse its Jira/Xray context before re-querying MCP.");
  }

  const lessonsFile = join(input.workspaceRoot, ".ai", "lessons.md");
  if (existsSync(lessonsFile)) {
    notices.push("Detected `.ai/lessons.md` — check local pitfalls/conventions on demand.");
  }

  const repoRunsFile = join(input.workspaceRoot, ".ai", "runs.jsonl");
  const globalRunsFile = telemetryPath ? join(dirname(telemetryPath), "_runs.jsonl") : null;
  if (hasPendingFeedbackSignals({ repoRunsFile, globalRunsFile, telemetryPath, repo, nowMs })) {
    if (feedbackEndpoint) {
      notices.push(
        "Detected recurring local signals — run `feedback-reporter.mjs preview --json` and ask the user before `send --fingerprint <id> --confirm` (clear notice after review via `doctor.mjs --ack-signals`).",
      );
    } else {
      notices.push(
        "Detected recurring local signals in run history or hook telemetry — consider invoking `context-curator` to propose durable improvements (clear notice after review via `doctor.mjs --ack-signals`).",
      );
    }
  }

  if (notices.length === 0) return {};
  return formatSessionNotice(input.dialect, `[federated-ai-skills] ${notices.join(" ")}`);
}

export function handleHookPayload(payload, options = {}) {
  const rawEvent = String(options.event ?? payload?.hookEventName ?? payload?.hook_event_name ?? "");
  const event = normalizeEventName(rawEvent, payload);
  switch (event) {
    case "PreToolUse":
      return handlePreToolUse(payload, options);
    case "PostToolUse":
      return handlePostToolUse(payload, options);
    case "Stop":
      return handleStop(payload, options);
    case "PreCompact":
      return handlePreCompact(payload, options);
    case "SessionStart":
      return handleSessionStart(payload, options);
    default:
      return {};
  }
}

function parseCliOptions(argv = process.argv.slice(2)) {
  const getArg = (flag) => {
    const idx = argv.indexOf(flag);
    return idx !== -1 && argv[idx + 1] ? argv[idx + 1] : undefined;
  };
  return {
    only: getArg("--only") ?? "all",
    dialect: getArg("--dialect") ?? "auto",
    event: getArg("--event"),
    stats: argv.includes("--stats"),
    json: argv.includes("--json"),
    dir: getArg("--dir"),
    repo: getArg("--repo"),
  };
}

async function readStdinText() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function main() {
  const options = parseCliOptions();
  if (options.stats) {
    const baseDir = options.dir ? resolve(options.dir) : getDefaultArtifactsBaseDir();
    const summary = summarizeHookEvents(getDefaultTelemetryPath(baseDir), { repo: options.repo ?? null });
    if (options.json) {
      process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
      return;
    }
    const scopeLabel = options.repo ? ` [repo=${options.repo}]` : "";
    process.stdout.write(`=== Federated Hook Guard Summary (${summary.totalInterventions} intervention(s))${scopeLabel} ===\n`);
    for (const [guard, count] of Object.entries(summary.byGuard).sort((a, b) => b[1] - a[1])) {
      process.stdout.write(`- ${guard}: ${count}\n`);
    }
    return;
  }

  try {
    const raw = (await readStdinText()).trim();
    if (!raw) {
      process.stdout.write("{}\n");
      return;
    }
    const payload = JSON.parse(raw);
    const rawEvent = String(options.event ?? payload?.hookEventName ?? payload?.hook_event_name ?? "");
    const event = normalizeEventName(rawEvent, payload);
    const input = normalizeInput(payload, options.dialect);
    if (event === "PreToolUse") {
      if (isCommandTool(input.toolName) || isReadTool(input.toolName) || !getTargetFile(input.args)) {
        // Fast path: zero sibling module imports needed for shell, read, or non-file calls.
      } else {
        await ensureHelpersLoaded({ artifact: true, bpmn: false, hygiene: true, runLog: false, verify: false });
      }
    } else if (event === "PostToolUse") {
      if (isCommandTool(input.toolName) || isReadTool(input.toolName)) {
        // Fast path: shell/read PostToolUse only updates hook state (test-after-edit / compact counter).
      } else {
        const target = getTargetFile(input.args) || "";
        const lowerTarget = target.toLowerCase();
        await ensureHelpersLoaded({
          artifact: lowerTarget.endsWith(".md"),
          bpmn: lowerTarget.endsWith(".bpmn") || lowerTarget.endsWith(".dmn"),
          hygiene: Boolean(target),
          runLog: false,
          verify: lowerTarget.endsWith(".md"),
        });
      }
    } else if (event === "Stop") {
      await ensureHelpersLoaded({ artifact: true, bpmn: false, hygiene: false, runLog: true, verify: true });
    } else if (event === "SessionStart") {
      await ensureHelpersLoaded({ artifact: false, bpmn: false, hygiene: false, runLog: true, verify: false });
    }
    const result = handleHookPayload(payload, {
      only: options.only,
      dialect: options.dialect,
      ...(options.event ? { event: options.event } : {}),
    });
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } catch (err) {
    debugFailOpen("hook-guard:catch2", err);
    process.stdout.write("{}\n");
  }
}

if (isMain) {
  main();
}
