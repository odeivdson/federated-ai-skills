/**
 * Hook session state persistence and strategic-compact counter helpers
 * extracted from scripts/hook-guard.mjs (zero external dependencies).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { formatPostToolWarning } from "./hook-protocols.mjs";
import { recordHookEvent, resolveEffectiveHookMode } from "./hook-telemetry.mjs";
import { debugFailOpen } from "./shared-utils.mjs";

export const DEFAULT_COMPACT_THRESHOLD = 50;
export const DEFAULT_COMPACT_INTERVAL = 50;
export const DEFAULT_COMPACT_MAX_PER_SESSION = 3;

export function getStateFilePath(input) {
  if (input.artifactDirectoryPath) {
    return join(resolve(input.artifactDirectoryPath), "scratch", ".federated-hook-state.json");
  }
  const envStateDir = process.env.FEDERATED_HOOK_STATE_DIR?.trim();
  const stateDir = envStateDir ? resolve(envStateDir) : join(tmpdir(), "federated-ai-skills-hooks");
  return join(stateDir, ".federated-hook-state.json");
}

export function readHookState(statePath) {
  if (!statePath || !existsSync(statePath)) return {};
  try {
    const parsed = JSON.parse(readFileSync(statePath, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (err) {
    debugFailOpen("hook-state:catch1", err);
    return {};
  }
}

export function writeHookState(statePath, state) {
  if (!statePath) return;
  try {
    mkdirSync(dirname(statePath), { recursive: true });
    writeFileSync(statePath, `${JSON.stringify(state, null, 2)}\n`, "utf8");
  } catch (err) {
    debugFailOpen("hook-state:catch2", err);
    // Non-fatal: hooks must remain resilient if scratch dir is unavailable.
  }
}

export function isFastHookMode(env = process.env) {
  return resolveEffectiveHookMode({ env }).hookMode === "fast";
}

export function createStateContext(input) {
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

export function recordToolCallAndMaybeSuggestCompact(
  input,
  repo,
  { telemetryPath, disableTelemetry, fastMode = false, stateCtx = null },
) {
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

if (process.argv[1] && (await import("node:path")).resolve(process.argv[1]).toLowerCase() === (await import("node:url")).fileURLToPath(import.meta.url).toLowerCase()) {
  console.error("Internal helper module. Run: node scripts/hook-guard.mjs");
  process.exit(1);
}
