#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadDotEnvIfPresent, logError, logInfo, optionalBool, optionalInt, registerGracefulShutdown, requireEnv } from "@dev-context-mcps/shared";
import { HttpJiraClient } from "./jira-client.js";
import { registerJiraTools } from "./tools.js";

async function main(): Promise<void> {
  loadDotEnvIfPresent();
  const baseUrl = requireEnv("JIRA_BASE_URL");
  const apiToken = requireEnv("JIRA_API_TOKEN");
  const authModeRaw = (process.env.JIRA_AUTH_MODE ?? "cloud").trim().toLowerCase();
  const authMode = authModeRaw === "bearer" ? "bearer" : "cloud";
  const email = process.env.JIRA_EMAIL?.trim();
  const allowWrites = optionalBool("JIRA_ALLOW_WRITES", false);
  const timeoutMs = optionalInt("JIRA_TIMEOUT_MS", 10000);

  const client = new HttpJiraClient({
    baseUrl,
    authMode,
    email,
    apiToken,
    timeoutMs,
    xrayCloudBaseUrl: process.env.XRAY_CLOUD_BASE_URL?.trim(),
    xrayClientId: process.env.XRAY_CLIENT_ID?.trim(),
    xrayClientSecret: process.env.XRAY_CLIENT_SECRET?.trim(),
  });

  const server = new McpServer({
    name: "mcp-jira",
    version: "0.1.0",
  });

  registerJiraTools(server, client, { allowWrites });

  const transport = new StdioServerTransport();
  await server.connect(transport);
  registerGracefulShutdown("mcp-jira", () => server.close());
  logInfo("mcp-jira", "Jira MCP server connected over stdio", { authMode, allowWrites });
}

main().catch((err) => {
  logError("mcp-jira", "Fatal startup error", err);
  process.exit(1);
});
