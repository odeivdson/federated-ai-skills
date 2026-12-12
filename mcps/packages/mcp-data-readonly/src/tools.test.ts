import assert from "node:assert/strict";
import test from "node:test";
import { assertReadOnlySql, assertSafeIdentifier, assertSafeMongoFilter, inferDocumentSchema } from "./guards.js";

test("assertReadOnlySql permits single SELECT/WITH and blocks writes or chaining", () => {
  assert.equal(assertReadOnlySql("  SELECT id, status FROM orders; "), "SELECT id, status FROM orders");
  assert.match(assertReadOnlySql("WITH cte AS (SELECT 1 AS a) SELECT * FROM cte"), /^WITH cte/);

  for (const bad of [
    "DELETE FROM orders",
    "UPDATE orders SET status = 'PAID'",
    "DROP TABLE orders",
    "EXEC sp_help",
    "SELECT * FROM orders; DROP TABLE orders",
    "SELECT * INTO temp_orders FROM orders",
  ]) {
    assert.throws(() => assertReadOnlySql(bad));
  }
});

test("assertSafeIdentifier rejects injection characters", () => {
  assert.equal(assertSafeIdentifier("dbo.orders_v1"), "dbo.orders_v1");
  assert.throws(() => assertSafeIdentifier("orders; DROP TABLE x"));
  assert.throws(() => assertSafeIdentifier("orders' OR '1'='1"));
});

test("assertSafeMongoFilter blocks server-side JS operators", () => {
  assert.doesNotThrow(() => assertSafeMongoFilter({ status: "PENDING", amount: { $gt: 10 } }));
  assert.throws(() => assertSafeMongoFilter({ $where: "this.a > 1" }), /Forbidden MongoDB operator/);
  assert.throws(() => assertSafeMongoFilter({ nested: { $function: {} } }), /Forbidden MongoDB operator/);
});

test("inferDocumentSchema summarizes field types cleanly", () => {
  const schema = inferDocumentSchema([
    { _id: "1", amount: 100, tags: ["a"], note: null },
    { _id: "2", amount: 250, note: "ok" },
  ]);
  assert.deepEqual(schema, {
    _id: ["string"],
    amount: ["number"],
    tags: ["array"],
    note: ["null", "string"],
  });
});
