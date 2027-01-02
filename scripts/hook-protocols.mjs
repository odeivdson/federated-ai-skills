/**
 * Cross-IDE hook protocol formatting helpers extracted from scripts/hook-guard.mjs.
 * Supports Antigravity, Gemini CLI, Claude Code, Codex, Cursor, and GitHub Copilot.
 */
export const CURSOR_EVENTS = new Set(["beforeShellExecution", "afterFileEdit", "stop"]);
export const COPILOT_EVENTS = new Set(["sessionStart", "preToolUse", "postToolUse", "agentStop"]);
export const GEMINI_CLI_EVENTS = new Set(["BeforeTool", "AfterTool", "AfterAgent"]);

export function formatPreToolResult(dialect, { decision, reason }) {
  if (dialect === "gemini-cli") {
    if (decision === "allow") return {};
    // Gemini CLI BeforeTool supports allow/deny (no ask); map HITL force_ask safely to "deny".
    return {
      decision: "deny",
      reason,
    };
  }
  if (dialect === "copilot") {
    if (decision === "allow") return {};
    const mapped = decision === "force_ask" ? "ask" : decision;
    return {
      permissionDecision: mapped,
      permissionDecisionReason: reason,
    };
  }
  if (dialect === "cursor") {
    const permission = decision === "force_ask" ? "ask" : decision;
    if (permission === "allow") return { permission: "allow" };
    return { permission, user_message: reason, agent_message: reason };
  }
  if (dialect === "codex") {
    if (decision === "allow") return {};
    // Codex PreToolUse rejects permissionDecision "ask"; map HITL ask safely to "deny".
    return {
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: reason,
      },
    };
  }
  if (dialect === "claude") {
    if (decision === "allow") return {};
    const mapped = decision === "force_ask" ? "ask" : decision;
    return {
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: mapped,
        permissionDecisionReason: reason,
      },
    };
  }
  return reason ? { decision, reason } : { decision };
}

export function formatPostToolWarning(dialect, message) {
  if (dialect === "gemini-cli") {
    return { hookSpecificOutput: { additionalContext: message } };
  }
  if (dialect === "copilot") {
    return { additionalContext: message };
  }
  if (dialect === "claude" || dialect === "codex") {
    return { decision: "block", reason: message };
  }
  if (dialect === "cursor") {
    return { agent_message: message };
  }
  return { overwriteResult: message };
}

export function formatStopContinue(dialect, reason) {
  if (dialect === "gemini-cli") {
    return { decision: "deny", reason };
  }
  if (dialect === "claude" || dialect === "codex" || dialect === "copilot") {
    return { decision: "block", reason };
  }
  if (dialect === "cursor") {
    return { followup_message: reason };
  }
  return { decision: "continue", reason };
}

export function formatSessionNotice(dialect, message) {
  if (dialect === "gemini-cli") {
    return { hookSpecificOutput: { additionalContext: message } };
  }
  if (dialect === "copilot") {
    return { additionalContext: message };
  }
  if (dialect === "claude" || dialect === "codex") {
    return {
      hookSpecificOutput: {
        hookEventName: "SessionStart",
        additionalContext: message,
      },
    };
  }
  if (dialect === "cursor") {
    return { additional_context: message };
  }
  return {
    injectSteps: [
      {
        systemMessage: {
          systemMessage: message,
        },
      },
    ],
  };
}

if (process.argv[1] && (await import("node:path")).resolve(process.argv[1]).toLowerCase() === (await import("node:url")).fileURLToPath(import.meta.url).toLowerCase()) {
  console.error("Internal helper module. Run: node scripts/hook-guard.mjs");
  process.exit(1);
}
