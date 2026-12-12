# `@dev-context-mcps/mcp-observability`

Read-only Model Context Protocol (MCP) server connecting local AI agents to **Kibana / Elasticsearch**, **Grafana**, and **Dynatrace** for incident triage and correlation-ID log/metric lookup.

## Tools (Strictly Read-Only)

| Tool | Provider | Description |
| --- | --- | --- |
| `obs_search_logs` | Elasticsearch / Kibana | Search logs by service, `correlationId`, or query string within a bounded time window (`max 50` hits) |
| `obs_list_grafana_dashboards` | Grafana | List dashboards matching an optional search query |
| `obs_get_grafana_alerts` | Grafana | Fetch currently firing/active Grafana Alertmanager alerts |
| `obs_get_dynatrace_problems` | Dynatrace | Fetch open/recent Dynatrace problems (`API v2`) |
| `obs_query_dynatrace_metrics` | Dynatrace | Query a Dynatrace metric selector over a bounded timeframe |

## Environment Variables (Configure Only What You Use)

- **Elasticsearch / Kibana:** `ES_URL`, `ES_API_KEY` (or `ES_USERNAME` + `ES_PASSWORD`), `ES_DEFAULT_INDEX` (default: `logs-*`)
- **Grafana:** `GRAFANA_URL`, `GRAFANA_API_TOKEN`
- **Dynatrace:** `DYNATRACE_URL`, `DYNATRACE_API_TOKEN`
- **Shared:** `OBS_TIMEOUT_MS` (default: `10000`)
