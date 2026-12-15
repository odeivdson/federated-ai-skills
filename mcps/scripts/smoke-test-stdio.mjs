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

async function testMcpServer(name, entryRelPath, env, expectedTools) {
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

  const deadline = Date.now() + 5000;
  let toolsListResp;

  while (Date.now() < deadline) {
    const lines = stdoutBuf.split(/\r?\n/).filter(Boolean);
    for (const line of lines) {
      try {
        const parsed = JSON.parse(line);
        if (parsed.id === 2) {
          toolsListResp = parsed;
          break;
        }
      } catch {
        // wait for complete line
      }
    }
    if (toolsListResp) break;
    await new Promise((r) => setTimeout(r, 50));
  }

  child.kill();
  assert.ok(toolsListResp, `${name}: did not receive tools/list response. stderr=${stderrBuf}`);
  const toolNames = (toolsListResp.result?.tools ?? []).map((t) => t.name);
  for (const expected of expectedTools) {
    assert.ok(toolNames.includes(expected), `${name}: missing expected tool '${expected}' in [${toolNames.join(", ")}]`);
  }
  console.log(`SMOKE OK: ${name} (${toolNames.length} tools registered)`);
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
