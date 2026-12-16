#!/usr/bin/env node
/**
 * Connectivity and readiness doctor for bundled MCP servers.
 * Usage: npm run doctor
 */

import { existsSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadDotEnvIfPresent } from "../packages/shared/dist/index.js";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const mcpsDir = resolve(scriptDir, "..");

loadDotEnvIfPresent([resolve(mcpsDir, ".env")]);

async function probeHttp(label, url, headers = {}) {
  try {
    const resp = await fetch(url, { headers, signal: AbortSignal.timeout(5000) });
    if (resp.ok) {
      console.log(`[OK]   ${label} (${resp.status})`);
    } else {
      console.log(`[WARN] ${label} returned HTTP ${resp.status}`);
    }
  } catch (err) {
    console.log(`[FAIL] ${label}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

console.log("=== MCP Environment Doctor ===");
console.log(`Node.js: ${process.version}`);

const packagesDir = resolve(mcpsDir, "packages");
const discoveredPackages = readdirSync(packagesDir, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(resolve(packagesDir, d.name, "package.json")))
  .map((d) => d.name)
  .sort();

for (const pkg of discoveredPackages) {
  const built = existsSync(resolve(packagesDir, pkg, "dist", "index.js"));
  console.log(`${built ? "[OK]  " : "[MISS]"} packages/${pkg}/dist/index.js`);
}

if (process.env.JIRA_BASE_URL && process.env.JIRA_API_TOKEN) {
  const base = process.env.JIRA_BASE_URL.replace(/\/+$/, "");
  const authMode = (process.env.JIRA_AUTH_MODE ?? "cloud").toLowerCase();
  const authHeader =
    authMode === "cloud" && process.env.JIRA_EMAIL
      ? `Basic ${Buffer.from(`${process.env.JIRA_EMAIL}:${process.env.JIRA_API_TOKEN}`).toString("base64")}`
      : `Bearer ${process.env.JIRA_API_TOKEN}`;
  const apiVer = authMode === "cloud" ? "3" : "2";
  await probeHttp("Jira", `${base}/rest/api/${apiVer}/myself`, { Authorization: authHeader, Accept: "application/json" });
} else {
  console.log("[SKIP] Jira (JIRA_BASE_URL / JIRA_API_TOKEN not set)");
}

if (process.env.ES_URL) {
  const headers = process.env.ES_API_KEY ? { Authorization: `ApiKey ${process.env.ES_API_KEY}` } : {};
  await probeHttp("Elasticsearch/Kibana", `${process.env.ES_URL.replace(/\/+$/, "")}/_cluster/health`, headers);
} else {
  console.log("[SKIP] Elasticsearch/Kibana (ES_URL not set)");
}

if (process.env.GRAFANA_URL && process.env.GRAFANA_API_TOKEN) {
  await probeHttp("Grafana", `${process.env.GRAFANA_URL.replace(/\/+$/, "")}/api/health`, {
    Authorization: `Bearer ${process.env.GRAFANA_API_TOKEN}`,
  });
} else {
  console.log("[SKIP] Grafana (GRAFANA_URL / GRAFANA_API_TOKEN not set)");
}

if (process.env.DYNATRACE_URL && process.env.DYNATRACE_API_TOKEN) {
  await probeHttp("Dynatrace", `${process.env.DYNATRACE_URL.replace(/\/+$/, "")}/api/v1/time`, {
    Authorization: `Api-Token ${process.env.DYNATRACE_API_TOKEN}`,
  });
} else {
  console.log("[SKIP] Dynatrace (DYNATRACE_URL / DYNATRACE_API_TOKEN not set)");
}

console.log(
  process.env.MONGODB_URI
    ? "[CFG]  MongoDB URI configured"
    : "[SKIP] MongoDB (MONGODB_URI not set)",
);
console.log(
  process.env.SYBASE_CONNECTION_STRING
    ? "[CFG]  Sybase connection string configured"
    : "[SKIP] Sybase (SYBASE_CONNECTION_STRING not set)",
);

if (process.env.FRESHSERVICE_BASE_URL && process.env.FRESHSERVICE_API_KEY) {
  const base = process.env.FRESHSERVICE_BASE_URL.replace(/\/+$/, "");
  const auth = Buffer.from(`${process.env.FRESHSERVICE_API_KEY}:X`).toString("base64");
  await probeHttp("Freshservice", `${base}/api/v2/change_form_fields`, {
    Authorization: `Basic ${auth}`,
    Accept: "application/json",
  });
} else {
  console.log("[SKIP] Freshservice (FRESHSERVICE_BASE_URL / FRESHSERVICE_API_KEY not set)");
}

console.log(
  process.env.GIT_TOKEN
    ? `[CFG]  Git Hosting (${process.env.GIT_PROVIDER ?? "github"}) token configured`
    : "[SKIP] Git Hosting (GIT_TOKEN not set)",
);
console.log(
  process.env.CONFLUENCE_BASE_URL && process.env.CONFLUENCE_API_TOKEN
    ? "[CFG]  Confluence Docs configured"
    : "[SKIP] Confluence Docs (CONFLUENCE_BASE_URL / CONFLUENCE_API_TOKEN not set)",
);
console.log(
  process.env.KAFKA_REST_URL
    ? "[CFG]  Kafka REST Proxy configured"
    : "[SKIP] Kafka REST Proxy (KAFKA_REST_URL not set)",
);
console.log(
  process.env.RABBITMQ_MGMT_URL
    ? "[CFG]  RabbitMQ Management configured"
    : "[SKIP] RabbitMQ Management (RABBITMQ_MGMT_URL not set)",
);
console.log(
  process.env.POSTGRES_URL
    ? "[CFG]  PostgreSQL URL configured"
    : "[SKIP] PostgreSQL (POSTGRES_URL not set)",
);
console.log(
  process.env.REDIS_URL
    ? "[CFG]  Redis URL configured"
    : "[SKIP] Redis (REDIS_URL not set)",
);
