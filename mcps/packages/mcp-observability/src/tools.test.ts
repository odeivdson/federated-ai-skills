import assert from "node:assert/strict";
import test from "node:test";
import { buildElasticsearchQuery, HttpObservabilityClient } from "./clients.js";

test("buildElasticsearchQuery caps size and time range safely", () => {
  const q = buildElasticsearchQuery("correlationId:abc-123", 99999, 500);
  assert.equal(q.size, 50);
  const filter = (q.query as { bool: { filter: Array<{ range: { "@timestamp": { gte: string } } }> } }).bool.filter;
  assert.equal(filter[0]?.range["@timestamp"].gte, "now-1440m");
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

test("HttpObservabilityClient.searchLogs blocks _all, system indices, traversal, and enforces ES_ALLOWED_INDEX_PREFIXES", async () => {
  const client = new HttpObservabilityClient({ esUrl: "https://es.example.com", timeoutMs: 5000 });
  for (const badIndex of ["_all", "*", ".security-7", ".kibana_1", "../_all", "logs-*, .security"]) {
    await assert.rejects(
      () => client.searchLogs({ index: badIndex, query: "error", lastMinutes: 15, size: 10 }),
      /Forbidden Elasticsearch index|Invalid Elasticsearch index/,
    );
  }

  process.env.ES_ALLOWED_INDEX_PREFIXES = "app-logs-,payments-";
  try {
    await assert.rejects(
      () => client.searchLogs({ index: "other-logs-2026", query: "error", lastMinutes: 15, size: 10 }),
      /outside ES_ALLOWED_INDEX_PREFIXES/,
    );
  } finally {
    delete process.env.ES_ALLOWED_INDEX_PREFIXES;
  }
});
