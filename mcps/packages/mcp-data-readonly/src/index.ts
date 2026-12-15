#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadDotEnvIfPresent, logError, logInfo, optionalInt, registerGracefulShutdown } from "@dev-context-mcps/shared";
import { LiveDataClient } from "./clients.js";
import { registerDataTools } from "./tools.js";

async function main(): Promise<void> {
  loadDotEnvIfPresent();
  const client = new LiveDataClient({
    mongoUri: process.env.MONGODB_URI?.trim(),
    mongoDb: process.env.MONGODB_DB?.trim(),
    sybaseConnectionString: process.env.SYBASE_CONNECTION_STRING?.trim(),
    timeoutMs: optionalInt("DATA_TIMEOUT_MS", 5000),
  });

  const server = new McpServer({
    name: "mcp-data-readonly",
    version: "0.1.0",
  });

  registerDataTools(server, client);

  const transport = new StdioServerTransport();
  await server.connect(transport);
  registerGracefulShutdown("mcp-data-readonly", async () => {
    await client.close();
    await server.close();
  });
  logInfo("mcp-data-readonly", "Read-only Data MCP server connected over stdio", {
    hasMongo: Boolean(process.env.MONGODB_URI),
    hasSybase: Boolean(process.env.SYBASE_CONNECTION_STRING),
  });
}

main().catch((err) => {
  logError("mcp-data-readonly", "Fatal startup error", err);
  process.exit(1);
});
