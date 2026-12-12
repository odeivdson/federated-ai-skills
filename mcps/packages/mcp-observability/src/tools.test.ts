import assert from "node:assert/strict";
import test from "node:test";
import { buildElasticsearchQuery, HttpObservabilityClient } from "./clients.js";

test("buildElasticsearchQuery caps size and time range safely", () => {
  const q = buildElasticsearchQuery("correlationId:abc-123", 99999, 500);
  assert.equal(q.size, 50);
  const filter = (q.query as { bool: { filter: Array<{ range: { "@timestamp": { gte: string } } }> } }).bool.filter;
  assert.equal(filter[0].range["@timestamp"].gte, "now-1440m");
});

test("HttpObservabilityClient fails gracefully when provider env vars are missing", async () => {
  const client = new HttpObservabilityClient({ timeoutMs: 5000 });
  await assert.rejects(
    () => client.searchLogs({ index: "logs-*", query: "error", lastMinutes: 15, size: 10 }),
    /ES_URL is not configured/,
  );
  await assert.rejects(() => client.getGrafanaAlerts(), /GRAFANA_URL/);
  await assert.rejects(() => client.getDynatraceProblems("now-1h", "OPEN"), /DYNATRACE_URL/);
});
