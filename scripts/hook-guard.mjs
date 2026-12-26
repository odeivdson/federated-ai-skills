#!/usr/bin/env node
/**
 * Deterministic lifecycle hook handler for federated-ai-skills (Node.js stdlib only).
 *
 * Compatible with Antigravity hooks.json (stdin JSON -> stdout protojson):
 *   - PreToolUse (write_to_file|write_file):
 *       Blocks saving generated audit/review/analysis reports inside IDE-internal
 *       artifact directories (e.g., Antigravity brain/) or inside a target Git
 *       repository working tree, returning the exact timestamped path from
 *       artifact-path.mjs.
 *   - PostToolUse (write_to_file|write_file|replace_file_content|edit_file):
 *       Runs verify-evidence.mjs on saved reports under the configured temp dir
 *       and check-bpmn.mjs on edited .bpmn files, surfacing errors immediately.
 *   - Stop:
 *       Re-checks the last saved report in this conversation via verify-evidence.mjs
 *       and requests continuation (once, guarded by continuationActive) if evidence
 *       verification still fails.
 *   - SessionStart:
 *       Injects a concise auto-resume reminder if .ai/pipeline-state.md or
 *       .ai/active-story.md exists in the workspace (zero output otherwise).
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveArtifactPath } from "./artifact-path.mjs";
import { analyzeBpmnXml } from "./check-bpmn.mjs";
import { verifyReport } from "./verify-evidence.mjs";

const REPORT_FILENAME_RE =
  /(?:^|[-_.])(?:audit|auditoria|app-audit|security-audit|frontend-audit|concurrency-audit|code-review|review-report|impact-map|postmortem|release-briefing|threat-model|bluf-star|relatorio)(?=[-_.])(?:.*)\.(?:md|html)$/i;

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

function normalizePath(p) {
  return resolve(String(p)).replaceAll("\\", "/");
}

function isPathInside(parentDir, targetPath) {
  if (!parentDir || !targetPath) return false;
  const rel = relative(resolve(parentDir), resolve(targetPath));
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

function getDefaultArtifactsBaseDir() {
  return (
    process.env.FEDERATED_ARTIFACTS_DIR?.trim() ||
    (process.platform === "win32"
      ? join(`${process.env.SystemDrive || "C:"}\\`, "temp", "federated-ai-skills")
      : "/tmp/federated-ai-skills")
  );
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

function getToolArgs(payload) {
  return payload?.toolCall?.args && typeof payload.toolCall.args === "object"
    ? payload.toolCall.args
    : {};
}

function getTargetFile(args) {
  const raw =
    args.TargetFile ??
    args.targetFile ??
    args.file_path ??
    args.filePath ??
    args.path ??
    "";
  return typeof raw === "string" && raw.trim() ? raw.trim() : null;
}

function getWrittenContent(args) {
  const raw = args.CodeContent ?? args.codeContent ?? args.content ?? "";
  return typeof raw === "string" ? raw : "";
}

function getWorkspaceRoot(payload) {
  if (typeof payload?.cwd === "string" && payload.cwd.trim()) {
    return resolve(payload.cwd.trim());
  }
  if (Array.isArray(payload?.workspacePaths) && payload.workspacePaths.length > 0) {
    return resolve(String(payload.workspacePaths[0]));
  }
  return process.cwd();
}

function inferRepoName(workspaceRoot) {
  return basename(workspaceRoot) || "repo";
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
  if (!base.toLowerCase().endsWith(".md")) return false;
  if (CRITICAL_REPORT_FILENAME_RE.test(base)) return true;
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

function getStateFilePath(payload) {
  const artifactDir = payload?.artifactDirectoryPath;
  if (typeof artifactDir === "string" && artifactDir.trim()) {
    return join(resolve(artifactDir.trim()), "scratch", ".federated-hook-state.json");
  }
  return null;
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

export function handlePreToolUse(payload, { now = new Date(), baseDir = getDefaultArtifactsBaseDir() } = {}) {
  const args = getToolArgs(payload);
  const rawTarget = getTargetFile(args);
  if (!rawTarget) return { decision: "allow" };

  const workspaceRoot = getWorkspaceRoot(payload);
  const targetPath = isAbsolute(rawTarget) ? resolve(rawTarget) : resolve(workspaceRoot, rawTarget);
  const artifactDir = typeof payload?.artifactDirectoryPath === "string" ? payload.artifactDirectoryPath : "";

  if (isInsideScratch(targetPath, artifactDir)) {
    return { decision: "allow" };
  }

  // Already writing inside the configured federated-ai-skills temp base directory.
  if (isPathInside(baseDir, targetPath)) {
    return { decision: "allow" };
  }

  const content = getWrittenContent(args);
  if (!isLikelyGeneratedReport(targetPath, content)) {
    return { decision: "allow" };
  }

  const suggestedPath = resolveArtifactPath(basename(targetPath), {
    repo: inferRepoName(workspaceRoot),
    baseDir,
    now,
  });

  if (isIdeInternalPath(targetPath, artifactDir)) {
    return {
      decision: "deny",
      reason: [
        "BLOCKED by federated-report-guard: Do not save audit, review, or analysis reports inside the IDE's internal artifact/brain directory.",
        `Write the report as a regular file (WITHOUT ArtifactMetadata) to the configured temp directory: ${suggestedPath}`,
        "You can also generate a fresh path via: node ~/.agents/scripts/artifact-path.mjs <report-name.ext> --mkdir",
      ].join(" "),
    };
  }

  if (isPathInside(workspaceRoot, targetPath) && !isAllowedRepoFile(targetPath, workspaceRoot)) {
    return {
      decision: "deny",
      reason: [
        "BLOCKED by federated-report-guard: Do not save ephemeral generated audit/review reports inside the target Git repository working tree.",
        `Write the report as a regular file (WITHOUT ArtifactMetadata) to the configured temp directory: ${suggestedPath}`,
        "You can also generate a fresh path via: node ~/.agents/scripts/artifact-path.mjs <report-name.ext> --mkdir",
      ].join(" "),
    };
  }

  return { decision: "allow" };
}

export function handlePostToolUse(payload, { baseDir = getDefaultArtifactsBaseDir() } = {}) {
  if (payload?.error) return {};

  const args = getToolArgs(payload);
  const rawTarget = getTargetFile(args);
  if (!rawTarget) return {};

  const workspaceRoot = getWorkspaceRoot(payload);
  const targetPath = isAbsolute(rawTarget) ? resolve(rawTarget) : resolve(workspaceRoot, rawTarget);
  if (!existsSync(targetPath)) return {};

  // 1. BPMN structural check whenever a .bpmn file is written/edited.
  if (targetPath.toLowerCase().endsWith(".bpmn")) {
    const xml = readFileSync(targetPath, "utf8");
    const result = analyzeBpmnXml(xml, targetPath);
    if (result.errors.length > 0) {
      const listed = result.errors.slice(0, 5).map((e) => `- ${e}`).join("\n");
      return {
        overwriteResult: `Updated ${targetPath}.\n\n[federated-bpmn-guard] BPMN structural check FAILED (${result.errors.length} error(s)):\n${listed}\nFix these BPMN XML errors before finishing.`,
      };
    }
    return {};
  }

  // 2. Evidence verification on critical Markdown audit/review reports saved under the configured temp base directory.
  if (targetPath.toLowerCase().endsWith(".md") && isPathInside(baseDir, targetPath)) {
    const content = readFileSync(targetPath, "utf8");
    if (!isCriticalEvidenceReport(targetPath, content)) {
      return {};
    }

    const verification = verifyReport(content, workspaceRoot);
    const statePath = getStateFilePath(payload);
    const convId = String(payload?.conversationId ?? "default");
    const state = readHookState(statePath);
    state[convId] = {
      lastReportPath: targetPath,
      workspaceRoot,
      errorCount: verification.errors.length,
      updatedAt: new Date().toISOString(),
    };
    writeHookState(statePath, state);

    if (verification.errors.length > 0) {
      const listed = verification.errors.slice(0, 6).map((e) => `- ${e}`).join("\n");
      return {
        overwriteResult: `Saved report to ${targetPath}.\n\n[federated-evidence-gate] Evidence verification FAILED (${verification.errors.length} error(s), ${verification.checkedCitations} citation(s) checked):\n${listed}\nFix these issues in ${targetPath} before finishing.`,
      };
    }
  }

  return {};
}

export function handleStop(payload) {
  // Never loop: only block stop once per turn and only on normal completion.
  if (payload?.continuationActive === true) return {};
  if (payload?.terminationReason && payload.terminationReason !== "NO_TOOL_CALL") return {};

  const statePath = getStateFilePath(payload);
  const convId = String(payload?.conversationId ?? "default");
  const state = readHookState(statePath);
  const entry = state[convId];

  if (!entry?.lastReportPath || !existsSync(entry.lastReportPath)) {
    return {};
  }

  const rootDir = entry.workspaceRoot || getWorkspaceRoot(payload);
  const content = readFileSync(entry.lastReportPath, "utf8");
  const verification = verifyReport(content, rootDir);

  if (verification.errors.length > 0) {
    const sample = verification.errors.slice(0, 4).join(" | ");
    return {
      decision: "continue",
      reason: `[federated-evidence-gate] Report ${entry.lastReportPath} still has ${verification.errors.length} evidence verification error(s): ${sample}. Fix these issues in the report before concluding.`,
    };
  }

  delete state[convId];
  writeHookState(statePath, state);
  return {};
}

export function handleSessionStart(payload) {
  const workspaceRoot = getWorkspaceRoot(payload);
  const notices = [];

  const pipelineState = join(workspaceRoot, ".ai", "pipeline-state.md");
  if (existsSync(pipelineState)) {
    notices.push("Detected `.ai/pipeline-state.md` — read it to auto-resume the interrupted pipeline.");
  }

  const activeStory = join(workspaceRoot, ".ai", "active-story.md");
  if (existsSync(activeStory)) {
    notices.push("Detected `.ai/active-story.md` — reuse its Jira/Xray context before re-querying MCP.");
  }

  if (notices.length === 0) return {};

  return {
    injectSteps: [
      {
        systemMessage: {
          systemMessage: `[federated-ai-skills] ${notices.join(" ")}`,
        },
      },
    ],
  };
}

export function handleHookPayload(payload, options = {}) {
  const event = String(payload?.hookEventName ?? "");
  switch (event) {
    case "PreToolUse":
      return handlePreToolUse(payload, options);
    case "PostToolUse":
      return handlePostToolUse(payload, options);
    case "Stop":
      return handleStop(payload);
    case "SessionStart":
      return handleSessionStart(payload);
    default:
      return {};
  }
}

async function readStdinText() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function main() {
  try {
    const raw = (await readStdinText()).trim();
    if (!raw) {
      process.stdout.write("{}\n");
      return;
    }
    const payload = JSON.parse(raw);
    const result = handleHookPayload(payload);
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } catch {
    // Fail open cleanly with valid empty JSON so a malformed payload never crashes the hook runner.
    process.stdout.write("{}\n");
  }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main();
}
