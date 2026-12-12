import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { toToolErrorResult, toToolTextResult } from "@dev-context-mcps/shared";
import { z } from "zod";
import { ObservabilityClient } from "./clients.js";

export function registerObservabilityTools(
  server: McpServer,
  client: ObservabilityClient,
  defaultEsIndex: string,
): void {
  server.tool(
    "obs_search_logs",
    "Search Kibana / Elasticsearch logs by service, correlationId, or Lucene query (bounded read-only).",
    {
      query: z.string().min(1).max(500),
      index: z.string().min(1).default(defaultEsIndex),
      lastMinutes: z.number().int().min(1).max(1440).default(30),
      size: z.number().int().min(1).max(50).default(20),
    },
    async ({ query, index, lastMinutes, size }) => {
      try {
        const hits = await client.searchLogs({ index, query, lastMinutes, size });
        return toToolTextResult({ count: hits.length, hits });
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.tool(
    "obs_list_grafana_dashboards",
    "List Grafana dashboards matching an optional search query.",
    {
      query: z.string().default(""),
      limit: z.number().int().min(1).max(25).default(15),
    },
    async ({ query, limit }) => {
      try {
        const dashboards = await client.listGrafanaDashboards(query, limit);
        return toToolTextResult({ count: dashboards.length, dashboards });
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.tool(
    "obs_get_grafana_alerts",
    "Fetch currently active/firing Grafana alerts.",
    {},
    async () => {
      try {
        const alerts = await client.getGrafanaAlerts();
        return toToolTextResult({ count: alerts.length, alerts });
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.tool(
    "obs_get_dynatrace_problems",
    "Fetch open or recently closed Dynatrace problems (API v2).",
    {
      from: z.string().default("now-2h"),
      status: z.enum(["OPEN", "CLOSED"]).default("OPEN"),
    },
    async ({ from, status }) => {
      try {
        const problems = await client.getDynatraceProblems(from, status);
        return toToolTextResult({ count: problems.length, problems });
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.tool(
    "obs_query_dynatrace_metrics",
    "Query a Dynatrace metric selector over a bounded timeframe (read-only).",
    {
      metricSelector: z.string().min(3).max(500),
      from: z.string().default("now-1h"),
    },
    async ({ metricSelector, from }) => {
      try {
        const data = await client.queryDynatraceMetrics(metricSelector, from);
        return toToolTextResult(data);
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );
}
