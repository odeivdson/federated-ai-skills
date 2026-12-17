#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadDotEnvIfPresent, logError, logInfo, optionalInt, registerGracefulShutdown } from "@dev-context-mcps/shared";
import { GitProvider, HttpGitHostingClient } from "./clients.js";
import { inferLocalGitAuth, inferLocalGitRemote } from "./git-local.js";
import { registerGitHostingTools } from "./tools.js";

function resolveProvider(rawProvider: string | undefined, inferred: GitProvider | undefined): GitProvider {
  const normalized = rawProvider?.trim().toLowerCase();
  if (normalized === "gitlab") return "gitlab";
  if (normalized === "azure-devops" || normalized === "azure_devops" || normalized === "ado") {
    return "azure-devops";
  }
  if (normalized === "github") return "github";
  return inferred ?? "github";
}

function resolveAuthMode(rawMode: string | undefined, inferred?: "basic" | "bearer" | "extraheader") {
  const normalized = rawMode?.trim().toLowerCase();
  if (normalized === "basic" || normalized === "bearer") return normalized;
  return inferred;
}

async function main(): Promise<void> {
  loadDotEnvIfPresent();
  const inferredRemote = inferLocalGitRemote();
  const provider = resolveProvider(process.env.GIT_PROVIDER, inferredRemote?.provider);
  const defaultApiUrl =
    inferredRemote?.provider === provider && inferredRemote.apiUrl
      ? inferredRemote.apiUrl
      : provider === "gitlab"
        ? "https://gitlab.com/api/v4"
        : provider === "azure-devops"
          ? "https://dev.azure.com"
          : "https://api.github.com";

  const envToken = process.env.GIT_TOKEN?.trim();
  const inferredAuth = envToken ? {} : inferLocalGitAuth(inferredRemote);

  const client = new HttpGitHostingClient({
    provider,
    apiUrl: process.env.GIT_API_URL?.trim() || defaultApiUrl,
    token: envToken || inferredAuth.token,
    authHeader: inferredAuth.authHeader,
    authMode: resolveAuthMode(process.env.GIT_AUTH_MODE, inferredAuth.authMode),
    defaultRepo: inferredRemote?.defaultRepo,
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
    inferredFromLocalGit: Boolean(inferredRemote),
    hasAuth: Boolean(envToken || inferredAuth.token || inferredAuth.authHeader),
  });
}

main().catch((err) => {
  logError("mcp-git-hosting", "Fatal startup error", err);
  process.exit(1);
});
