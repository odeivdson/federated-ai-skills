#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadDotEnvIfPresent, logError, logInfo, optionalInt, registerGracefulShutdown } from "@dev-context-mcps/shared";
import { GitProvider, HttpGitHostingClient } from "./clients.js";
import { registerGitHostingTools } from "./tools.js";

async function main(): Promise<void> {
  loadDotEnvIfPresent();
  const rawProvider = (process.env.GIT_PROVIDER?.trim().toLowerCase() || "github") as GitProvider;
  const provider: GitProvider = rawProvider === "gitlab" ? "gitlab" : "github";
  const defaultApiUrl = provider === "gitlab" ? "https://gitlab.com/api/v4" : "https://api.github.com";

  const client = new HttpGitHostingClient({
    provider,
    apiUrl: process.env.GIT_API_URL?.trim() || defaultApiUrl,
    token: process.env.GIT_TOKEN?.trim(),
    timeoutMs: optionalInt("GIT_TIMEOUT_MS", 10000),
  });

  const server = new McpServer({
    name: "mcp-git-hosting",
    version: "0.1.0",
  });

  registerGitHostingTools(server, client);

  const transport = new StdioServerTransport();
  await server.connect(transport);
  registerGracefulShutdown("mcp-git-hosting", () => server.close());
  logInfo("mcp-git-hosting", "Git Hosting MCP server connected over stdio", {
    provider,
    hasToken: Boolean(process.env.GIT_TOKEN),
  });
}

main().catch((err) => {
  logError("mcp-git-hosting", "Fatal startup error", err);
  process.exit(1);
});
