import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { diffContracts } from "./diff-contracts.mjs";

describe("diff-contracts", () => {
  it("detects BREAKING and ADDITIVE changes in OpenAPI documents", () => {
    const before = {
      openapi: "3.0.3",
      paths: {
        "/orders": {
          get: {
            parameters: [{ name: "limit", in: "query", required: false, schema: { type: "integer" } }],
          },
          delete: {},
        },
        "/legacy": { get: {} },
      },
      components: {
        schemas: {
          Order: {
            type: "object",
            required: ["id"],
            properties: {
              id: { type: "string" },
              status: { type: "string", enum: ["OPEN", "CLOSED"] },
              note: { type: "string" },
            },
          },
        },
      },
    };
    const after = {
      openapi: "3.0.3",
      paths: {
        "/orders": {
          get: {
            parameters: [{ name: "limit", in: "query", required: true, schema: { type: "string" } }],
          },
          post: {},
        },
        "/orders/v2": { get: {} },
      },
      components: {
        schemas: {
          Order: {
            type: "object",
            required: ["id", "customerId"],
            properties: {
              id: { type: "string" },
              customerId: { type: "string" },
              status: { type: "string", enum: ["OPEN", "CANCELLED"] },
              metadata: { type: "object" },
            },
          },
        },
      },
    };

    const res = diffContracts(before, after);
    assert.equal(res.ok, false);
    assert.equal(res.compatibility, "BREAKING");
    assert.ok(res.changes.some((c) => c.rule === "path-removed" && c.path === "/legacy"));
    assert.ok(res.changes.some((c) => c.rule === "operation-removed" && c.path === "DELETE /orders"));
    assert.ok(res.changes.some((c) => c.rule === "param-became-required"));
    assert.ok(res.changes.some((c) => c.rule === "enum-value-removed"));
    assert.ok(res.changes.some((c) => c.rule === "property-removed" && c.path === "schemas.Order.note"));
    assert.ok(res.changes.some((c) => c.rule === "required-field-added" && c.path === "schemas.Order.customerId"));
    assert.ok(res.changes.some((c) => c.kind === "ADDITIVE" && c.rule === "path-added"));
    assert.ok(res.changes.some((c) => c.kind === "ADDITIVE" && c.rule === "property-added"));
  });

  it("reports ADDITIVE when only optional schema fields are added", () => {
    const res = diffContracts(
      { type: "object", properties: { id: { type: "string" } } },
      { type: "object", properties: { id: { type: "string" }, tag: { type: "string" } } },
    );
    assert.equal(res.ok, true);
    assert.equal(res.compatibility, "ADDITIVE");
    assert.equal(res.breakingCount, 0);
    assert.equal(res.additiveCount, 1);
  });
});
