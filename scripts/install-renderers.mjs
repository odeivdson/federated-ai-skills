/**
 * Pure rendering helpers for global skill and agent installation across IDEs.
 * Extracted from install-global.mjs to keep filesystem/CLI orchestration focused.
 */

export function buildYamlFrontmatter(fields) {
  const lines = ["---"];
  for (const [key, value] of Object.entries(fields)) {
    if (Array.isArray(value)) {
      lines.push(`${key}:`);
      for (const item of value) {
        lines.push(`  - ${item}`);
      }
    } else if (typeof value === "boolean") {
      lines.push(`${key}: ${value}`);
    } else {
      lines.push(`${key}: ${JSON.stringify(String(value ?? ""))}`);
    }
  }
  lines.push("---");
  return lines.join("\n");
}

export const VERSION_CHECK_PROTOCOL = [
  "## Version Check Protocol",
  "",
  "1. On load, check if a newer version of skills, agents, or MCPs is available in git:",
  "   `node ~/.agents/federated-update.mjs --check-only --json` (skip silently if offline; on Windows without `node` in `PATH`, fall back to `$env:NVM_SYMLINK\\node.exe`, newest `$env:LOCALAPPDATA\\nvm\\*\\node.exe`, or `$env:ProgramFiles\\nodejs\\node.exe`).",
  "2. If `hasUpdates` is `true`, list the updated items (`kind`, `name`, `from -> to`) and ask the user if they want to download and replace the installed files in `~` by running:",
  "   `node ~/.agents/federated-update.mjs --apply`",
].join("\n");

export const ANTIGRAVITY_WRITE_TOOLS = [
  "read_file",
  "edit_file",
  "write_file",
  "run_command",
  "invoke_subagent",
  "send_message",
  "manage_subagents",
  "manage_task",
  "search_web",
  "ask_question",
  "update_steps",
  "update_focus",
];

export const ANTIGRAVITY_REVIEW_TOOLS = ["read_file", "run_command", "search_web", "ask_question"];

export function renderSkillMarkdown(name, description, resolvedBody, meta) {
  const fm = buildYamlFrontmatter({
    name,
    description,
    version: meta.version,
    catalog_version: meta.catalogVersion,
    source: meta.gitRemote,
  });
  return `${fm}\n\n${resolvedBody}\n`;
}

export function renderAgentForTool(toolId, name, description, resolvedBody, meta) {
  const bodyWithUpdate =
    name === "engineering-orchestrator" ? `${resolvedBody}\n\n${VERSION_CHECK_PROTOCOL}` : resolvedBody;

  if (toolId === "cursor") {
    const fm = [
      "---",
      `description: ${JSON.stringify(String(description ?? ""))}`,
      `version: "${meta.version}"`,
      `catalog_version: "${meta.catalogVersion}"`,
      `source: "${meta.gitRemote}"`,
      `alwaysApply: ${name === "engineering-orchestrator" ? "true" : "false"}`,
      "---",
    ].join("\n");
    return `${fm}\n\n${bodyWithUpdate}\n`;
  }

  const fields = {
    name,
    description,
    version: meta.version,
    catalog_version: meta.catalogVersion,
    source: meta.gitRemote,
  };

  if (toolId === "antigravity") {
    fields.mainAgent = true;
    fields.subagent = true;
    fields.inheritMcp = true;
    fields.tools = name === "pr-reviewer" ? ANTIGRAVITY_REVIEW_TOOLS : ANTIGRAVITY_WRITE_TOOLS;
  }

  const fm = buildYamlFrontmatter(fields);
  return `${fm}\n\n${bodyWithUpdate}\n`;
}

export function buildAntigravityHooksConfig() {
  return {
    "federated-report-guard": {
      PreToolUse: [
        {
          matcher: "write_to_file|write_file",
          hooks: [
            {
              type: "command",
              command: "node scripts/hook-guard.mjs --only report",
              timeout: 30,
            },
          ],
        },
      ],
    },
    "federated-safety-guard": {
      PreToolUse: [
        {
          matcher: "write_to_file|write_file|replace_file_content|edit_file|run_command|view_file",
          hooks: [
            {
              type: "command",
              command: "node scripts/hook-guard.mjs --only safety",
              timeout: 30,
            },
          ],
        },
      ],
    },
    "federated-evidence-gate": {
      PostToolUse: [
        {
          matcher: "write_to_file|write_file|replace_file_content|edit_file|run_command",
          hooks: [
            {
              type: "command",
              command: "node scripts/hook-guard.mjs",
              timeout: 30,
            },
          ],
        },
      ],
      Stop: [
        {
          type: "command",
          command: "node scripts/hook-guard.mjs",
          timeout: 30,
        },
      ],
    },
    "federated-session-resume": {
      SessionStart: [
        {
          type: "command",
          command: "node scripts/hook-guard.mjs",
          timeout: 30,
        },
      ],
    },
  };
}

export function buildClaudeHooksConfig(hookScriptPath) {
  const normalizedScript = String(hookScriptPath).replaceAll("\\", "/");
  const cmd = `node "${normalizedScript}"`;
  return {
    PreToolUse: [
      {
        matcher: "Write|Edit|Bash|Read",
        hooks: [{ type: "command", command: cmd, timeout: 30 }],
      },
    ],
    PostToolUse: [
      {
        matcher: "Write|Edit|Bash",
        hooks: [{ type: "command", command: cmd, timeout: 30 }],
      },
    ],
    Stop: [
      {
        hooks: [{ type: "command", command: cmd, timeout: 30 }],
      },
    ],
    SessionStart: [
      {
        hooks: [{ type: "command", command: cmd, timeout: 30 }],
      },
    ],
    PreCompact: [
      {
        hooks: [{ type: "command", command: cmd, timeout: 30 }],
      },
    ],
  };
}

export function buildCodexHooksConfig(hookScriptPath) {
  const normalizedScript = String(hookScriptPath).replaceAll("\\", "/");
  const cmd = `node "${normalizedScript}" --dialect codex`;
  return {
    PreToolUse: [
      {
        matcher: "Bash",
        hooks: [{ type: "command", command: cmd, timeout: 30 }],
      },
    ],
    PostToolUse: [
      {
        matcher: "Bash",
        hooks: [{ type: "command", command: cmd, timeout: 30 }],
      },
    ],
    Stop: [
      {
        hooks: [{ type: "command", command: cmd, timeout: 30 }],
      },
    ],
    SessionStart: [
      {
        hooks: [{ type: "command", command: cmd, timeout: 30 }],
      },
    ],
  };
}

export function buildCursorHooksConfig(hookScriptPath) {
  const normalizedScript = String(hookScriptPath).replaceAll("\\", "/");
  return {
    beforeShellExecution: [
      {
        command: `node "${normalizedScript}" --only safety --dialect cursor`,
      },
    ],
    afterFileEdit: [
      {
        command: `node "${normalizedScript}" --dialect cursor`,
      },
    ],
  };
}

export function buildCopilotHooksConfig(
  hookScriptPath,
  { platform = process.platform, nodeExecPath = process.execPath } = {},
) {
  const normalizedScript = String(hookScriptPath).replaceAll("\\", "/");
  const normalizedNode = String(nodeExecPath || "").replaceAll("\\", "/");
  const entry = (eventName, timeoutSec) => {
    const bashCmd = `node "${normalizedScript}" --dialect copilot --event ${eventName}`;
    const psCmd =
      platform === "win32" && normalizedNode
        ? `if (Get-Command node -ErrorAction SilentlyContinue) { node "${normalizedScript}" --dialect copilot --event ${eventName} } elseif ($env:NVM_SYMLINK -and (Test-Path (Join-Path $env:NVM_SYMLINK node.exe))) { & (Join-Path $env:NVM_SYMLINK node.exe) "${normalizedScript}" --dialect copilot --event ${eventName} } elseif (Test-Path "${normalizedNode}") { & "${normalizedNode}" "${normalizedScript}" --dialect copilot --event ${eventName} } else { '{}' }`
        : bashCmd;
    return {
      type: "command",
      bash: bashCmd,
      powershell: psCmd,
      timeoutSec,
    };
  };
  return {
    version: 1,
    hooks: {
      sessionStart: [entry("SessionStart", 30)],
      preToolUse: [entry("PreToolUse", 30)],
      postToolUse: [entry("PostToolUse", 30)],
      agentStop: [entry("Stop", 30)],
    },
  };
}

export function buildGeminiCliHooksConfig(hookScriptPath) {
  const normalizedScript = String(hookScriptPath).replaceAll("\\", "/");
  const cmd = `node "${normalizedScript}" --dialect gemini-cli`;
  return {
    BeforeTool: [
      {
        matcher: "run_shell_command|write_file|replace|read_file",
        hooks: [{ type: "command", name: "federated-safety-and-report-guard", command: cmd, timeout: 30000 }],
      },
    ],
    AfterTool: [
      {
        matcher: "write_file|replace|run_shell_command",
        hooks: [{ type: "command", name: "federated-evidence-and-hygiene-guard", command: cmd, timeout: 30000 }],
      },
    ],
    AfterAgent: [
      {
        hooks: [{ type: "command", name: "federated-evidence-gate-stop", command: cmd, timeout: 30000 }],
      },
    ],
    SessionStart: [
      {
        hooks: [{ type: "command", name: "federated-session-resume", command: cmd, timeout: 30000 }],
      },
    ],
  };
}

if (process.argv[1] && (await import("node:path")).resolve(process.argv[1]).toLowerCase() === (await import("node:url")).fileURLToPath(import.meta.url).toLowerCase()) {
  console.error("Internal helper module. Run: node scripts/install-global.mjs");
  process.exit(1);
}
