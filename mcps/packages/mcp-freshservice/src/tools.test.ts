import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildCreateChangePayload,
  buildExecutiveSummaryDescription,
  loadFreshserviceDefaults,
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
