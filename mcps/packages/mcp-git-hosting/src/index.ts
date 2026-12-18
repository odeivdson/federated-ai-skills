#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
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

export function isTrustedGitTokenHost(host: string | undefined, env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.GIT_API_URL?.trim()) return true;
  if (!host) return true;
  const normalized = host.trim().toLowerCase();
  const knownPublic =
    normalized === "github.com" ||
    normalized === "api.github.com" ||
    normalized === "gitlab.com" ||
    normalized === "dev.azure.com" ||
    normalized.endsWith(".visualstudio.com");
  if (knownPublic) return true;

  const allowlist = (env.GIT_ALLOWED_HOSTS ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  return allowlist.includes(normalized);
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

  const rawEnvToken = process.env.GIT_TOKEN?.trim();
  const allowEnvToken = rawEnvToken && isTrustedGitTokenHost(inferredRemote?.host, process.env);
  const envToken = allowEnvToken ? rawEnvToken : undefined;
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

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    logError("mcp-git-hosting", "Fatal startup error", err);
    process.exit(1);
  });
}
