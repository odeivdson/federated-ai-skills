import assert from "node:assert/strict";
import test from "node:test";
import {
  assertReadOnlySql,
  assertSafeIdentifier,
  assertSafeMongoFilter,
  assertSafeMongoProjection,
  inferDocumentSchema,
  maskSensitiveFields,
} from "./guards.js";

test("assertReadOnlySql permits single SELECT/WITH and blocks writes or chaining", () => {
  assert.equal(assertReadOnlySql("  SELECT id, status FROM orders; "), "SELECT id, status FROM orders");
  assert.match(assertReadOnlySql("WITH cte AS (SELECT 1 AS a) SELECT * FROM cte"), /^WITH cte/);
  assert.equal(
    assertReadOnlySql("/* leading comment */ SELECT 'a;b' AS txt, '--not comment' AS s FROM orders"),
    "/* leading comment */ SELECT 'a;b' AS txt, '--not comment' AS s FROM orders",
  );

  for (const bad of [
    "DELETE FROM orders",
    "UPDATE orders SET status = 'PAID'",
    "DROP TABLE orders",
    "EXEC sp_help",
    "SELECT * FROM orders; DROP TABLE orders",
    "SELECT * INTO temp_orders FROM orders",
    "SELECT 1; -- comment\nDROP TABLE orders",
    "SELECT /* unclosed",
    "SELECT 1 WAITFOR DELAY '00:00:10'",
    "SELECT * FROM orders FOR UPDATE",
    "CALL my_proc()",
  ]) {
    assert.throws(() => assertReadOnlySql(bad), `Expected failure for: ${bad}`);
  }
});

test("assertSafeIdentifier rejects injection characters", () => {
  assert.equal(assertSafeIdentifier("dbo.orders_v1"), "dbo.orders_v1");
  assert.throws(() => assertSafeIdentifier("orders; DROP TABLE x"));
  assert.throws(() => assertSafeIdentifier("orders' OR '1'='1"));
});

test("assertSafeMongoFilter blocks server-side JS, $expr, case variants, and unsafe $regex", () => {
  assert.doesNotThrow(() => assertSafeMongoFilter({ status: "PENDING", amount: { $gt: 10 }, name: { $regex: "^ord" } }));
  assert.throws(() => assertSafeMongoFilter({ $where: "this.a > 1" }), /Forbidden MongoDB operator/);
  assert.throws(() => assertSafeMongoFilter({ $EXPR: { $eq: ["$a", "$b"] } }), /Forbidden MongoDB operator/);
  assert.throws(() => assertSafeMongoFilter({ nested: { $function: {} } }), /Forbidden MongoDB operator/);
  assert.throws(() => assertSafeMongoFilter({ name: { $regex: "(a+)+" } }), /Unsafe or overly complex/);
});

test("assertSafeMongoProjection and maskSensitiveFields enforce projection & redaction", () => {
  assert.deepEqual(assertSafeMongoProjection({ id: 1, secret: false }), { id: 1, secret: 0 });
  assert.throws(() => assertSafeMongoProjection({ "bad;field": 1 }));
  assert.deepEqual(
    maskSensitiveFields({ user: "alice", password: "123", nested: { apiKey: "k", cpf: "000" } }),
    { user: "alice", password: "[REDACTED]", nested: { apiKey: "[REDACTED]", cpf: "[REDACTED]" } },
  );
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
