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

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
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
  DEFAULT_SIGNAL_WINDOW_MS,
  NON_BLOCKING_TELEMETRY_GUARDS,
  acknowledgeSignals,
  getDefaultArtifactsBaseDir,
  getDefaultSignalAckPath,
  getDefaultTelemetryPath,
  readSignalAckTimestamp,
  recordHookEvent,
  resolveEffectiveHookMode,
  summarizeHookEvents,
} from "./hook-telemetry.mjs";
import {
  COPILOT_EVENTS,
  CURSOR_EVENTS,
  GEMINI_CLI_EVENTS,
  formatPostToolWarning,
  formatPreToolResult,
  formatSessionNotice,
  formatStopContinue,
} from "./hook-protocols.mjs";
import {
  checkCommandSafety,
  checkFileSafety as checkFileSafetyCore,
  isReadTool,
  isSecretFilePath,
} from "./hook-safety.mjs";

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
  } catch {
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

const REPORT_FILENAME_RE =
  /(?:^|[-_.])(?:audit|auditoria|app-audit|security-audit|frontend-audit|concurrency-audit|code-review|review-report|impact-map|implementation-plan|postmortem|release-briefing|shift-handoff|threat-model|bluf-star|relatorio)(?=[-_.])(?:.*)\.(?:md|html)$/i;

const CRITICAL_REPORT_FILENAME_RE =
  /(?:^|[-_.])(?:audit|auditoria|app-audit|security-audit|frontend-audit|concurrency-audit|code-review|review-report)(?=[-_.])(?:.*)\.md$/i;

const REPORT_CONTENT_RE =
  /(?:#\s*(?:Proactive Application Audit Report|Code Review Report|Relat[oó]rio de Auditoria|Auditoria Proativa)|##\s*(?:\d+\.\s*)?(?:Health Scorecard|Scorecard de Sa[uú]de)|\|\s*Epistemic Status\s*\||\|\s*Falsification Check\s*\||\b(?:BLIND_SUBAGENT|SINGLE_SESSION_FALLBACK)\b)/i;

const ALLOWED_IDE_ARTIFACT_BASENAMES = new Set([
  "task.md",
  "implementation_plan.md",
  "walkthrough.md",
]);

const ALLOWED_REPO_SUBDIRS = [
  "templates/",
  "examples/",
  "skills/",
  "agents/",
  "docs/",
  ".ai/",
  ".github/",
];

const HYGIENE_SELF_FILES_RE = /(?:^|\/)(?:check-repo-hygiene|validate-repo|hook-guard)(?:\.test)?\.mjs$/i;
const HYGIENE_CODE_EXTS = new Set([".cs", ".vb", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".py", ".java", ".kt", ".kts", ".scala", ".go", ".rs", ".rb", ".php", ".swift", ".dart", ".c", ".cpp", ".cc"]);
const TEST_COMMAND_RE =
  /\b(?:npm\s+(?:run\s+)?test|npm\s+t|pnpm\s+(?:run\s+)?test|yarn\s+(?:run\s+)?test|bun\s+test|node\s+--test|dotnet\s+test|pytest|python3?\s+-m\s+(?:pytest|unittest)|go\s+test|mvn\s+(?:[\w:-]+\s+)*test|gradle(?:w)?\s+(?:[\w:-]+\s+)*test|cargo\s+test|rspec|bundle\s+exec\s+rspec|phpunit|vitest|jest|mocha|playwright\s+test)\b/i;
const DEFAULT_COMPACT_THRESHOLD = 50;
const DEFAULT_COMPACT_INTERVAL = 50;
const DEFAULT_COMPACT_MAX_PER_SESSION = 3;

function normalizePath(p) {
  return resolve(String(p)).replaceAll("\\", "/");
}

function isPathInside(parentDir, targetPath) {
  if (!parentDir || !targetPath) return false;
  const rel = relative(resolve(parentDir), resolve(targetPath));
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

function isIdeInternalPath(targetPath, artifactDirectoryPath) {
  if (artifactDirectoryPath && isPathInside(artifactDirectoryPath, targetPath)) {
    return true;
  }
  const normalized = normalizePath(targetPath).toLowerCase();
  return (
    normalized.includes("/.gemini/antigravity/") ||
    normalized.includes("/.gemini/jetski/brain/") ||
    normalized.includes("/.gemini/brain/") ||
    normalized.includes("/.claude/projects/")
  );
}

function parseMaybeJsonObject(value) {
  if (!value) return null;
  if (typeof value === "object" && !Array.isArray(value)) return value;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  return null;
}

export function detectHookDialect(payload, forcedDialect = "auto") {
  if (forcedDialect && forcedDialect !== "auto") return forcedDialect;
  if (!payload || typeof payload !== "object") return "antigravity";
  if (typeof payload.toolName === "string" || payload.toolArgs !== undefined) {
    return "copilot";
  }
  if (typeof payload.hook_event_name === "string") {
    if (GEMINI_CLI_EVENTS.has(payload.hook_event_name)) {
      return "gemini-cli";
    }
    if (CURSOR_EVENTS.has(payload.hook_event_name) || Array.isArray(payload.workspace_roots)) {
      return "cursor";
    }
    if (COPILOT_EVENTS.has(payload.hook_event_name)) {
      return "copilot";
    }
    if (!payload.hookEventName) return "claude";
  }
  return "antigravity";
}

function normalizeEventName(rawEvent, payload) {
  switch (rawEvent) {
    case "BeforeTool":
    case "beforeShellExecution":
    case "preToolUse":
      return "PreToolUse";
    case "AfterTool":
    case "afterFileEdit":
    case "postToolUse":
      return "PostToolUse";
    case "sessionStart":
      return "SessionStart";
    case "AfterAgent":
    case "agentStop":
    case "stop":
      return "Stop";
    default:
      if (!rawEvent && (typeof payload?.toolName === "string" || payload?.toolArgs !== undefined)) {
        return payload?.toolResult !== undefined ? "PostToolUse" : "PreToolUse";
      }
      return rawEvent;
  }
}

function normalizeInput(payload, forcedDialect = "auto") {
  const dialect = detectHookDialect(payload, forcedDialect);
  const rawEvent = String(payload?.hookEventName ?? payload?.hook_event_name ?? "");
  const event = normalizeEventName(rawEvent, payload);
  const toolName =
    rawEvent === "beforeShellExecution"
      ? "Bash"
      : rawEvent === "afterFileEdit"
        ? "Edit"
        : String(payload?.toolCall?.name ?? payload?.tool_name ?? payload?.toolName ?? "");
  const args =
    parseMaybeJsonObject(payload?.toolCall?.args) ??
    parseMaybeJsonObject(payload?.tool_input) ??
    parseMaybeJsonObject(payload?.toolArgs) ?? {
      ...(typeof payload?.command === "string" ? { command: payload.command } : {}),
      ...(typeof payload?.file_path === "string" ? { file_path: payload.file_path } : {}),
    };
  const conversationId = String(
    payload?.conversationId ?? payload?.conversation_id ?? payload?.sessionId ?? payload?.session_id ?? "default",
  );
  const continuationActive = Boolean(payload?.continuationActive ?? payload?.stop_hook_active ?? false);
  const terminationReason = String(payload?.terminationReason ?? "");
  const artifactDirectoryPath =
    typeof payload?.artifactDirectoryPath === "string" ? payload.artifactDirectoryPath : "";
  const cwd =
    typeof payload?.cwd === "string" && payload.cwd.trim()
      ? resolve(payload.cwd.trim())
      : Array.isArray(payload?.workspacePaths) && payload.workspacePaths.length > 0
        ? resolve(String(payload.workspacePaths[0]))
        : Array.isArray(payload?.workspace_roots) && payload.workspace_roots.length > 0
          ? resolve(String(payload.workspace_roots[0]))
          : process.cwd();

  return {
    dialect,
    rawEvent,
    event,
    toolName,
    args,
    conversationId,
    continuationActive,
    terminationReason,
    artifactDirectoryPath,
    workspaceRoot: cwd,
    error: payload?.error ?? null,
  };
}

function getTargetFile(args) {
  const raw =
    args.TargetFile ??
    args.targetFile ??
    args.AbsolutePath ??
    args.absolutePath ??
    args.file_path ??
    args.filePath ??
    args.path ??
    args.file ??
    "";
  return typeof raw === "string" && raw.trim() ? raw.trim() : null;
}

function getWrittenContent(args) {
  const raw =
    args.CodeContent ??
    args.codeContent ??
    args.ReplacementContent ??
    args.replacementContent ??
    args.content ??
    args.new_string ??
    args.new_str ??
    args.file_text ??
    "";
  return typeof raw === "string" ? raw : "";
}

function getShellCommand(args) {
  const raw = args.CommandLine ?? args.commandLine ?? args.command ?? args.cmd ?? args.script ?? "";
  return typeof raw === "string" ? raw : "";
}

function isCommandTool(toolName) {
  return /^(?:run_command|run_shell_command|run_in_terminal|bash|shell|powershell|pwsh|execute)$/i.test(toolName);
}

function inferRepoName(workspaceRoot) {
  return detectRepoName(workspaceRoot) || "repo";
}

function isLikelyGeneratedReport(targetPath, content) {
  const base = basename(targetPath);
  const lowerBase = base.toLowerCase();
  if (lowerBase.endsWith(".url.json") || ALLOWED_IDE_ARTIFACT_BASENAMES.has(lowerBase)) {
    return false;
  }
  if (!lowerBase.endsWith(".md") && !lowerBase.endsWith(".html")) {
    return false;
  }
  if (REPORT_FILENAME_RE.test(base)) {
    return true;
  }
  const head = content.slice(0, 2000);
  return REPORT_CONTENT_RE.test(head);
}

function isCriticalEvidenceReport(targetPath, content) {
  const base = basename(targetPath);
  const lowerBase = base.toLowerCase();
  if (!lowerBase.endsWith(".md")) return false;
  if (CRITICAL_REPORT_FILENAME_RE.test(base)) return true;
  if (lowerBase.includes("implementation-plan") || lowerBase.includes("impact-map")) return false;
  const head = content.slice(0, 2000);
  return REPORT_CONTENT_RE.test(head);
}

function isAllowedRepoFile(targetPath, workspaceRoot) {
  if (!workspaceRoot || !isPathInside(workspaceRoot, targetPath)) return false;
  const rel = relative(resolve(workspaceRoot), resolve(targetPath)).replaceAll("\\", "/");
  if (rel === "README.md" || rel === "CONTRIBUTING.md" || rel === "AGENTS.md" || rel === "GEMINI.md") {
    return true;
  }
  return ALLOWED_REPO_SUBDIRS.some((prefix) => rel.startsWith(prefix));
}

function isInsideScratch(targetPath, artifactDirectoryPath) {
  if (!artifactDirectoryPath) return false;
  return isPathInside(join(artifactDirectoryPath, "scratch"), targetPath);
}

function getStateFilePath(input) {
  if (input.artifactDirectoryPath) {
    return join(resolve(input.artifactDirectoryPath), "scratch", ".federated-hook-state.json");
  }
  return join(tmpdir(), "federated-ai-skills-hooks", ".federated-hook-state.json");
}

function readHookState(statePath) {
  if (!statePath || !existsSync(statePath)) return {};
  try {
    const parsed = JSON.parse(readFileSync(statePath, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeHookState(statePath, state) {
  if (!statePath) return;
  try {
    mkdirSync(dirname(statePath), { recursive: true });
    writeFileSync(statePath, `${JSON.stringify(state, null, 2)}\n`, "utf8");
  } catch {
    // Non-fatal: hooks must remain resilient if scratch dir is unavailable.
  }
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

function isFastHookMode(env = process.env) {
  return resolveEffectiveHookMode({ env }).hookMode === "fast";
}

function createStateContext(input) {
  const statePath = getStateFilePath(input);
  let loaded = false;
  let dirty = false;
  let state = {};
  return {
    get() {
      if (!loaded) {
        state = readHookState(statePath);
        loaded = true;
      }
      return state;
    },
    markDirty() {
      dirty = true;
    },
    flush() {
      if (dirty && loaded) {
        writeHookState(statePath, state);
        dirty = false;
      }
    },
  };
}

function recordToolCallAndMaybeSuggestCompact(input, repo, { telemetryPath, disableTelemetry, fastMode = false, stateCtx = null }) {
  if (fastMode) {
    stateCtx?.flush();
    return {};
  }
  const compactThresholdRaw = Number.parseInt(process.env.FEDERATED_COMPACT_THRESHOLD ?? "", 10);
  const compactThreshold = Number.isFinite(compactThresholdRaw) && compactThresholdRaw > 0
    ? compactThresholdRaw
    : DEFAULT_COMPACT_THRESHOLD;
  const ctx = stateCtx || createStateContext(input);
  const compactState = ctx.get();
  const compactPrev = compactState[input.conversationId] ?? {};
  const toolCallCount = (Number(compactPrev.toolCallCount) || 0) + 1;
  const prevWarnCount = Number(compactPrev.compactWarnCount) || 0;
  const shouldWarn =
    prevWarnCount < DEFAULT_COMPACT_MAX_PER_SESSION &&
    toolCallCount >= compactThreshold &&
    (toolCallCount - compactThreshold) % DEFAULT_COMPACT_INTERVAL === 0;
  compactState[input.conversationId] = {
    ...compactPrev,
    toolCallCount,
    compactWarnCount: shouldWarn ? prevWarnCount + 1 : prevWarnCount,
    workspaceRoot: input.workspaceRoot,
    updatedAt: new Date().toISOString(),
  };
  ctx.markDirty();
  ctx.flush();

  if (shouldWarn) {
    recordHookEvent(
      { dialect: input.dialect, event: "PostToolUse", guard: "strategic-compact", decision: "warn", repo },
      { telemetryPath, disableTelemetry },
    );
    return formatPostToolWarning(
      input.dialect,
      `[federated-strategic-compact] ${toolCallCount} tool calls reached in this session (${prevWarnCount + 1}/${DEFAULT_COMPACT_MAX_PER_SESSION}). Consider compacting context at a clean phase boundary (e.g., after approving a plan or completing a milestone/debug) after persisting .ai/pipeline-state.md — never mid-edit.`,
    );
  }
  return {};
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

function inferPipelineFromReportPath(reportPath) {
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

function inferReportOutcome(content) {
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

function recordAutoStopRun({ reportPath, content, rootDir, rounds, telemetryPath, disableTelemetry }) {
  if (disableTelemetry || typeof appendRunEntry !== "function") return;
  try {
    const repoRuns = join(rootDir, ".ai", "runs.jsonl");
    const runsLogPath = existsSync(repoRuns)
      ? repoRuns
      : telemetryPath
        ? join(dirname(telemetryPath), "_runs.jsonl")
        : null;
    if (!runsLogPath) return;
    const { verdict, risk } = inferReportOutcome(content);
    appendRunEntry(
      {
        pipeline: inferPipelineFromReportPath(reportPath),
        risk,
        verdict,
        rounds: Math.max(1, Number(rounds) || 1),
        repo: inferRepoName(rootDir),
        note: "auto:stop-report",
      },
      runsLogPath,
    );
  } catch {
    // Never block Stop hook on run-log I/O errors.
  }
}

const MAX_REPORT_STOP_ROUNDS = 2;

export function handleStop(
  payload,
  {
    baseDir = getDefaultArtifactsBaseDir(),
    dialect: forcedDialect = "auto",
    telemetryPath = getDefaultTelemetryPath(baseDir),
    disableTelemetry = process.env.FEDERATED_HOOK_TELEMETRY === "0",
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
    const verification = verifyReport(content, rootDir);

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
            repo: inferRepoName(rootDir),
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
          repo: inferRepoName(rootDir),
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
      });
      delete entry.lastReportPath;
      delete entry.errorCount;
      delete entry.reportRounds;
    }
  }

  if (entry.dirtyCode && !entry.testReminderSent) {
    const edited = entry.lastEditedFile || "source/test file(s)";
    const preserved = entry.toolCallCount ? { toolCallCount: entry.toolCallCount, workspaceRoot: rootDir, updatedAt: new Date().toISOString() } : null;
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
        repo: inferRepoName(rootDir),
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
  } catch {
    process.stdout.write("{}\n");
  }
}

if (isMain) {
  main();
}
