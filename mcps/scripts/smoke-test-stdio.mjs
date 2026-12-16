#!/usr/bin/env node
/**
 * Real JSON-RPC stdio smoke test for all 4 bundled MCP servers.
 * Spawns each server, sends initialize + notifications/initialized + tools/list,
 * and verifies expected tool registrations without requiring external credentials.
 */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const mcpsDir = resolve(scriptDir, "..");

async function testMcpServer(name, entryRelPath, env, expectedTools, toolCallCheck = null) {
  const entryPath = resolve(mcpsDir, entryRelPath);
  const child = spawn(process.execPath, [entryPath], {
    env: { ...process.env, ...env },
    stdio: ["pipe", "pipe", "pipe"],
  });

  let stdoutBuf = "";
  let stderrBuf = "";
  child.stdout.on("data", (d) => {
    stdoutBuf += d.toString("utf8");
  });
  child.stderr.on("data", (d) => {
    stderrBuf += d.toString("utf8");
  });

  const send = (msg) => {
    child.stdin.write(`${JSON.stringify(msg)}\n`);
  };

  send({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "smoke-test", version: "0.1.0" },
    },
  });
  send({ jsonrpc: "2.0", method: "notifications/initialized" });
  send({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
  if (toolCallCheck) {
    send({ jsonrpc: "2.0", id: 3, method: "tools/call", params: toolCallCheck });
  }

  const deadline = Date.now() + 5000;
  let toolsListResp;
  let toolCallResp;

  while (Date.now() < deadline) {
    const lines = stdoutBuf.split(/\r?\n/).filter(Boolean);
    for (const line of lines) {
      try {
        const parsed = JSON.parse(line);
        if (parsed.id === 2) toolsListResp = parsed;
        if (parsed.id === 3) toolCallResp = parsed;
      } catch {
        // wait for complete line
      }
    }
    if (toolsListResp && (!toolCallCheck || toolCallResp)) break;
    await new Promise((r) => setTimeout(r, 50));
  }

  child.kill();
  assert.ok(toolsListResp, `${name}: did not receive tools/list response. stderr=${stderrBuf}`);
  const toolNames = (toolsListResp.result?.tools ?? []).map((t) => t.name);
  for (const expected of expectedTools) {
    assert.ok(toolNames.includes(expected), `${name}: missing expected tool '${expected}' in [${toolNames.join(", ")}]`);
  }
  if (toolCallCheck) {
    assert.ok(toolCallResp && !toolCallResp.error, `${name}: tools/call failed: ${JSON.stringify(toolCallResp)}`);
    const text = toolCallResp.result?.content?.[0]?.text ?? "";
    assert.match(text, /"dryRun":true/);
  }
  console.log(`SMOKE OK: ${name} (${toolNames.length} tools registered${toolCallCheck ? ", dryRun call ok" : ""})`);
}

await testMcpServer(
  "mcp-jira",
  "packages/mcp-jira/dist/index.js",
  {
    JIRA_BASE_URL: "https://example.atlassian.net",
    JIRA_AUTH_MODE: "bearer",
    JIRA_API_TOKEN: "dummy-token",
    JIRA_ALLOW_WRITES: "false",
  },
  ["jira_get_issue", "jira_create_issue", "jira_update_issue", "xray_get_tests_for_story", "xray_create_test"],
  { name: "jira_add_comment", arguments: { issueKey: "PROJ-1", comment: "smoke dryRun check" } },
);

await testMcpServer(
  "mcp-observability",
  "packages/mcp-observability/dist/index.js",
  {},
  ["obs_search_logs", "obs_list_grafana_dashboards", "obs_get_dynatrace_problems"],
);

await testMcpServer(
  "mcp-data-readonly",
  "packages/mcp-data-readonly/dist/index.js",
  {},
  ["mongo_list_collections", "mongo_find_readonly", "sybase_list_tables", "sybase_query_readonly"],
);

await testMcpServer(
  "mcp-freshservice",
  "packages/mcp-freshservice/dist/index.js",
  {
    FRESHSERVICE_BASE_URL: "https://example.freshservice.com",
    FRESHSERVICE_API_KEY: "dummy-key",
    FRESHSERVICE_ALLOW_WRITES: "false",
  },
  [
    "freshservice_list_change_fields",
    "freshservice_search_assets",
    "freshservice_clone_template_from_change",
    "freshservice_check_window_conflicts",
    "freshservice_validate_change_payload",
    "freshservice_create_change",
    "freshservice_create_change_task",
    "freshservice_update_change_task",
  ],
);

await testMcpServer(
  "mcp-git-hosting",
  "packages/mcp-git-hosting/dist/index.js",
  { GIT_PROVIDER: "github", GIT_API_URL: "https://api.github.com" },
  ["git_get_pull_request", "git_list_pr_files", "git_get_pr_comments", "git_get_pipeline_status", "git_get_job_log_tail"],
);

await testMcpServer(
  "mcp-confluence-docs",
  "packages/mcp-confluence-docs/dist/index.js",
  {},
  ["docs_search_pages", "docs_get_page"],
);

await testMcpServer(
  "mcp-messaging-brokers",
  "packages/mcp-messaging-brokers/dist/index.js",
  {},
  ["broker_get_kafka_consumer_lag", "broker_list_rabbit_queues", "broker_peek_rabbit_dlq"],
);

await testMcpServer(
  "mcp-postgres-redis",
  "packages/mcp-postgres-redis/dist/index.js",
  {},
  ["postgres_query_readonly", "redis_inspect_key"],
);
