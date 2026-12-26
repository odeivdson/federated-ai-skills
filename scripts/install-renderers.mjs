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
  "   `node ~/.agents/federated-update.mjs --check-only --json` (skip silently if offline).",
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
              command: "node scripts/hook-guard.mjs",
              timeout: 10,
            },
          ],
        },
      ],
    },
    "federated-evidence-gate": {
      PostToolUse: [
        {
          matcher: "write_to_file|write_file|replace_file_content|edit_file",
          hooks: [
            {
              type: "command",
              command: "node scripts/hook-guard.mjs",
              timeout: 15,
            },
          ],
        },
      ],
      Stop: [
        {
          type: "command",
          command: "node scripts/hook-guard.mjs",
          timeout: 15,
        },
      ],
    },
    "federated-session-resume": {
      SessionStart: [
        {
          type: "command",
          command: "node scripts/hook-guard.mjs",
          timeout: 10,
        },
      ],
    },
  };
}
