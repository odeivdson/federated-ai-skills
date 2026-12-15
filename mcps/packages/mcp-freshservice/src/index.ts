#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadDotEnvIfPresent, logError, logInfo, optionalBool, optionalInt, registerGracefulShutdown, requireEnv } from "@dev-context-mcps/shared";
import { HttpFreshserviceClient } from "./freshservice-client.js";
import { registerFreshserviceTools } from "./tools.js";

async function main(): Promise<void> {
  loadDotEnvIfPresent();
  const baseUrl = requireEnv("FRESHSERVICE_BASE_URL");
  const apiKey = requireEnv("FRESHSERVICE_API_KEY");
  const allowWrites = optionalBool("FRESHSERVICE_ALLOW_WRITES", false);
  const timeoutMs = optionalInt("FRESHSERVICE_TIMEOUT_MS", 10000);
  const defaultsPath = process.env.FRESHSERVICE_DEFAULTS_PATH?.trim() || undefined;

  const client = new HttpFreshserviceClient({ baseUrl, apiKey, timeoutMs, defaultsPath });
  const server = new McpServer({ name: "mcp-freshservice", version: "0.1.0" });
  registerFreshserviceTools(server, client, { allowWrites, defaultsPath });

  const transport = new StdioServerTransport();
  await server.connect(transport);
  registerGracefulShutdown("mcp-freshservice", () => server.close());
  logInfo("mcp-freshservice", "Server running on stdio", { allowWrites });
}

main().catch((err) => {
  logError("mcp-freshservice", "Fatal startup error", err);
  process.exit(1);
});
