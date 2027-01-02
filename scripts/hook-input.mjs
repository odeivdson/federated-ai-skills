/**
 * Dialect detection, payload/event normalization, path guards, and report classifiers
 * extracted from scripts/hook-guard.mjs (zero external dependencies).
 */
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import { COPILOT_EVENTS, CURSOR_EVENTS, GEMINI_CLI_EVENTS } from "./hook-protocols.mjs";
import { debugFailOpen } from "./shared-utils.mjs";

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

export function normalizePath(p) {
  return resolve(String(p)).replaceAll("\\", "/");
}

export function isPathInside(parentDir, targetPath) {
  if (!parentDir || !targetPath) return false;
  const rel = relative(resolve(parentDir), resolve(targetPath));
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

export function isIdeInternalPath(targetPath, artifactDirectoryPath) {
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

export function parseMaybeJsonObject(value) {
  if (!value) return null;
  if (typeof value === "object" && !Array.isArray(value)) return value;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
    } catch (err) {
      debugFailOpen("hook-input:catch1", err);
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

export function normalizeEventName(rawEvent, payload) {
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

export function normalizeInput(payload, forcedDialect = "auto") {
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

export function getTargetFile(args) {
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

export function getWrittenContent(args) {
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

export function getShellCommand(args) {
  const raw = args.CommandLine ?? args.commandLine ?? args.command ?? args.cmd ?? args.script ?? "";
  return typeof raw === "string" ? raw : "";
}

export function isCommandTool(toolName) {
  return /^(?:run_command|run_shell_command|run_in_terminal|bash|shell|powershell|pwsh|execute)$/i.test(toolName);
}

export function isLikelyGeneratedReport(targetPath, content) {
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

export function isCriticalEvidenceReport(targetPath, content) {
  const base = basename(targetPath);
  const lowerBase = base.toLowerCase();
  if (!lowerBase.endsWith(".md")) return false;
  if (CRITICAL_REPORT_FILENAME_RE.test(base)) return true;
  if (lowerBase.includes("implementation-plan") || lowerBase.includes("impact-map")) return false;
  const head = content.slice(0, 2000);
  return REPORT_CONTENT_RE.test(head);
}

export function isAllowedRepoFile(targetPath, workspaceRoot) {
  if (!workspaceRoot || !isPathInside(workspaceRoot, targetPath)) return false;
  const rel = relative(resolve(workspaceRoot), resolve(targetPath)).replaceAll("\\", "/");
  if (rel === "README.md" || rel === "CONTRIBUTING.md" || rel === "AGENTS.md" || rel === "GEMINI.md") {
    return true;
  }
  return ALLOWED_REPO_SUBDIRS.some((prefix) => rel.startsWith(prefix));
}

export function isInsideScratch(targetPath, artifactDirectoryPath) {
  if (!artifactDirectoryPath) return false;
  return isPathInside(join(artifactDirectoryPath, "scratch"), targetPath);
}

if (process.argv[1] && (await import("node:path")).resolve(process.argv[1]).toLowerCase() === (await import("node:url")).fileURLToPath(import.meta.url).toLowerCase()) {
  console.error("Internal helper module. Run: node scripts/hook-guard.mjs");
  process.exit(1);
}
