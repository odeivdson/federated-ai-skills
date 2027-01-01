import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildCreateChangePayload,
  buildExecutiveSummaryDescription,
  buildExecutiveSummaryHtml,
  findWindowConflicts,
  HttpFreshserviceClient,
  loadFreshserviceDefaults,
  validateChangePayloadAgainstSchema,
} from "./freshservice-client.js";

test("buildExecutiveSummaryDescription puts concise executive summary first with component versions", () => {
  const md = buildExecutiveSummaryDescription({
    whatChanges: "Add idempotent order validation and DLQ retry cap",
    originRef: "PROJ-123 / PR #45",
    affectedServices: ["order-api", "outbox-relay"],
    components: [
      { name: "order-api", previousVersion: "1.4.0", newVersion: "1.5.0" },
      { name: "outbox-relay", newVersion: "2.1.0" },
    ],
    impactNote: "Zero downtime rolling deploy",
    rollbackOneLiner: "Revert Helm release to 1.4.0",
  });

  assert.match(md, /^### Executive Summary/);
  assert.match(md, /order-api \(1\.4\.0 -> 1\.5\.0\)/);
  assert.match(md, /\| order-api \| 1\.4\.0 \| 1\.5\.0 \|/);
});

test("buildExecutiveSummaryHtml escapes HTML and renders structured list and table", () => {
  const html = buildExecutiveSummaryHtml({
    whatChanges: "Fix <script> escaping & validation",
    originRef: "PROJ-123",
    affectedServices: ["order-api"],
    components: [{ name: "order-api", previousVersion: "1.4.0", newVersion: "1.5.0" }],
    impactNote: "Low impact",
    rollbackOneLiner: "Rollback tag",
  });

  assert.match(html, /^<h3>Executive Summary<\/h3>/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /<table><thead><tr><th>Component<\/th>/);
});

test("buildCreateChangePayload merges local defaults and overrides cleanly", () => {
  const payload = buildCreateChangePayload(
    {
      subject: "[CHG] Deploy order-api 1.5.0",
      executiveSummary: {
        whatChanges: "Idempotency header enforcement",
        affectedServices: ["order-api"],
        components: [{ name: "order-api", previousVersion: "1.4.0", newVersion: "1.5.0" }],
        impactNote: "No downtime",
        rollbackOneLiner: "Rollback image tag to 1.4.0",
      },
      reasonForChange: "Prevent duplicate order processing",
      changeImpact: "Low",
      rolloutPlan: "Rolling update via CI/CD",
      backoutPlan: "Rollback deployment tag",
      plannedStartDate: "2026-12-15T22:00:00Z",
      plannedEndDate: "2026-12-15T23:00:00Z",
      associatedAssetIds: [101],
      customFields: { component_version: "1.5.0" },
    },
    {
      groupId: 50,
      departmentId: 12,
      customFields: { squad_name: "payments" },
    },
  );

  assert.equal(payload.group_id, 50);
  assert.equal(payload.department_id, 12);
  assert.deepEqual(payload.associated_assets, [{ display_id: 101 }]);
  assert.deepEqual(payload.custom_fields, { squad_name: "payments", component_version: "1.5.0" });
  assert.match(String(payload.description), /^<h3>Executive Summary<\/h3>/);
});

test("validateChangePayloadAgainstSchema detects missing required fields and invalid choices", () => {
  const result = validateChangePayloadAgainstSchema(
    { subject: "Deploy", custom_fields: { env: "dev" } },
    [
      { name: "env", label: "Environment", fieldType: "dropdown", required: true, choices: ["staging", "prod"] },
      { name: "service_owner", label: "Service Owner", fieldType: "text", required: true },
    ],
  );

  assert.equal(result.valid, false);
  assert.deepEqual(result.missingRequiredFields, [{ name: "service_owner", label: "Service Owner" }]);
  assert.deepEqual(result.invalidChoiceFields, [{ name: "env", value: "dev", allowedChoices: ["staging", "prod"] }]);
});

test("loadFreshserviceDefaults returns empty object when missing and parses JSON when present", () => {
  const dir = mkdtempSync(join(tmpdir(), "fs-defaults-"));
  try {
    assert.deepEqual(loadFreshserviceDefaults(join(dir, "missing.json")), {});
    const file = join(dir, "defaults.json");
    writeFileSync(file, JSON.stringify({ groupId: 77, customFields: { env: "prod" } }), "utf8");
    const loaded = loadFreshserviceDefaults(file);
    assert.equal(loaded.groupId, 77);
    assert.deepEqual(loaded.customFields, { env: "prod" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("findWindowConflicts detects overlapping changes for same group or shared asset", () => {
  const existing = [
    {
      id: 10,
      subject: "Deploy payment-worker",
      status: 1,
      priority: 1,
      impact: 1,
      risk: 1,
      changeType: 1,
      plannedStartDate: "2026-12-15T22:00:00Z",
      plannedEndDate: "2026-12-15T23:00:00Z",
      groupId: 50,
      descriptionText: "",
      associatedAssetIds: [101],
      customFields: {},
    },
    {
      id: 11,
      subject: "Unrelated window",
      status: 1,
      priority: 1,
      impact: 1,
      risk: 1,
      changeType: 1,
      plannedStartDate: "2026-12-16T02:00:00Z",
      plannedEndDate: "2026-12-16T03:00:00Z",
      groupId: 50,
      descriptionText: "",
      associatedAssetIds: [101],
      customFields: {},
    },
  ];

  const conflicts = findWindowConflicts(existing, "2026-12-15T22:30:00Z", "2026-12-15T23:30:00Z", 50, [101]);
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0]?.id, 10);
  assert.match(conflicts[0]?.reason ?? "", /same group/);
});

test("HttpFreshserviceClient sanitizes asset search query and handles mocked HTTP response", async () => {
  const origFetch = globalThis.fetch;
  let capturedUrl = "";
  globalThis.fetch = (async (url: string | URL | Request) => {
    capturedUrl = String(url);
    return new Response(JSON.stringify({ assets: [{ id: 1, display_id: 101, name: "orders-api" }] }), { status: 200 });
  }) as typeof fetch;

  try {
    const client = new HttpFreshserviceClient({
      baseUrl: "https://example.freshservice.com",
      apiKey: "dummy",
      timeoutMs: 5000,
    });
    const assets = await client.searchAssets("orders'; DROP", 5);
    assert.equal(assets.length, 1);
    assert.equal(assets[0]?.displayId, 101);
    assert.equal(capturedUrl.includes("'DROP"), false);
  } finally {
    globalThis.fetch = origFetch;
  }
});
