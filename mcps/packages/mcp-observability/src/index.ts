#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadDotEnvIfPresent, logError, logInfo, optionalInt, registerGracefulShutdown } from "@dev-context-mcps/shared";
import { HttpObservabilityClient } from "./clients.js";
import { registerObservabilityTools } from "./tools.js";

async function main(): Promise<void> {
  loadDotEnvIfPresent();
  const defaultEsIndex = process.env.ES_DEFAULT_INDEX?.trim() || "logs-*";
  const client = new HttpObservabilityClient({
    esUrl: process.env.ES_URL?.trim(),
    esApiKey: process.env.ES_API_KEY?.trim(),
    esUsername: process.env.ES_USERNAME?.trim(),
    esPassword: process.env.ES_PASSWORD?.trim(),
    grafanaUrl: process.env.GRAFANA_URL?.trim(),
    grafanaToken: process.env.GRAFANA_API_TOKEN?.trim(),
    dynatraceUrl: process.env.DYNATRACE_URL?.trim(),
    dynatraceToken: process.env.DYNATRACE_API_TOKEN?.trim(),
    timeoutMs: optionalInt("OBS_TIMEOUT_MS", 10000),
  });

  const server = new McpServer({
    name: "mcp-observability",
    version: "0.1.0",
  });

  registerObservabilityTools(server, client, defaultEsIndex);

  const transport = new StdioServerTransport();
  await server.connect(transport);
  registerGracefulShutdown("mcp-observability", () => server.close());
  logInfo("mcp-observability", "Observability MCP server connected over stdio", {
    hasElasticsearch: Boolean(process.env.ES_URL),
    hasGrafana: Boolean(process.env.GRAFANA_URL),
    hasDynatrace: Boolean(process.env.DYNATRACE_URL),
  });
}

main().catch((err) => {
  logError("mcp-observability", "Fatal startup error", err);
  process.exit(1);
});
