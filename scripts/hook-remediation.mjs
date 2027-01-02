#!/usr/bin/env node
/**
 * Extracted zero-dependency helper for LLM-optimized hook remediation hints,
 * declarative permission loading, retry safety, and purpose-built tool nudges.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { debugFailOpen } from "./shared-utils.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DEFAULT_PERMISSIONS_PATH = resolve(__dirname, "..", "schemas", "hook-permissions.json");

export function loadHookPermissions(filePath = DEFAULT_PERMISSIONS_PATH) {
  if (!existsSync(filePath)) {
    return {
      permissions: { deny: [], ask: [], allow: [] },
      retryPolicy: { safeToRetry: [], neverAutoRetry: [] },
      purposeBuiltToolHints: [],
    };
  }
  return JSON.parse(readFileSync(filePath, "utf8"));
}

/**
 * Format a compact, LLM-friendly remediation message that tells the agent
 * both why a guard fired and the exact safe next step to recover without looping.
 */
export function formatRemediation({ guard, reason, safeNextCommand = null }) {
  const parts = [`[${guard}] ${reason}`];
  if (safeNextCommand) {
    parts.push(`Next safe action: ${safeNextCommand}`);
  }
  return parts.join(" | ");
}

/**
 * Detect shell commands that are better handled by typed/native file tools
 * or bounded repo helpers.
 */
export function detectPurposeBuiltToolHint(command, policy = null) {
  const cmd = String(command || "").trim();
  if (!cmd) return null;
  const loaded = policy || loadHookPermissions();
  const hints = Array.isArray(loaded?.purposeBuiltToolHints) ? loaded.purposeBuiltToolHints : [];

  for (const h of hints) {
    if (!h?.pattern) continue;
    try {
      const re = new RegExp(h.pattern, "i");
      if (re.test(cmd)) {
        return {
          suggestedTool: h.suggestedTool,
          reason: h.reason,
          message: formatRemediation({
            guard: "purpose-built-tool",
            reason: h.reason,
            safeNextCommand: `Use ${h.suggestedTool}`,
          }),
        };
      }
    } catch (err) {
      debugFailOpen("hook-remediation:catch1", err);
      // Ignore malformed pattern entries
    }
  }
  return null;
}

/**
 * Determine whether an operation category is safe to auto-retry.
 * Defaults to false (fail-safe: never auto-retry unknown side effects).
 */
export function isSafeToRetry(actionName, policy = null) {
  const loaded = policy || loadHookPermissions();
  const never = new Set(loaded?.retryPolicy?.neverAutoRetry ?? []);
  if (never.has(actionName)) return false;
  const safe = new Set(loaded?.retryPolicy?.safeToRetry ?? []);
  return safe.has(actionName);
}

if (process.argv[1] && (await import("node:path")).resolve(process.argv[1]).toLowerCase() === (await import("node:url")).fileURLToPath(import.meta.url).toLowerCase()) {
  console.error("Internal helper module. Run: node scripts/hook-guard.mjs");
  process.exit(1);
}
