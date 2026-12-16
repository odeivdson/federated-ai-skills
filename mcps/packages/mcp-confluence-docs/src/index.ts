#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadDotEnvIfPresent, logError, logInfo, optionalInt, registerGracefulShutdown } from "@dev-context-mcps/shared";
import { HttpConfluenceClient } from "./clients.js";
import { registerConfluenceTools } from "./tools.js";

async function main(): Promise<void> {
  loadDotEnvIfPresent();
  const client = new HttpConfluenceClient({
    baseUrl: process.env.CONFLUENCE_BASE_URL?.trim(),
    email: process.env.CONFLUENCE_EMAIL?.trim(),
    apiToken: process.env.CONFLUENCE_API_TOKEN?.trim(),
    timeoutMs: optionalInt("CONFLUENCE_TIMEOUT_MS", 10000),
  });

  const server = new McpServer({
    name: "mcp-confluence-docs",
    version: "0.1.0",
  });

  registerConfluenceTools(server, client);

  const transport = new StdioServerTransport();
  await server.connect(transport);
  registerGracefulShutdown("mcp-confluence-docs", () => server.close());
  logInfo("mcp-confluence-docs", "Confluence Docs MCP server connected over stdio", {
    hasBaseUrl: Boolean(process.env.CONFLUENCE_BASE_URL),
  });
}

main().catch((err) => {
  logError("mcp-confluence-docs", "Fatal startup error", err);
  process.exit(1);
});
