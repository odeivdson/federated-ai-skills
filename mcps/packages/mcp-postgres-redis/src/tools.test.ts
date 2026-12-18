import assert from "node:assert/strict";
import test from "node:test";
import { assertReadOnlyPostgresSql, assertSafeRedisKey, maskSensitiveRows, ReadOnlyPostgresRedisClient } from "./clients.js";

test("assertReadOnlyPostgresSql allows SELECT/EXPLAIN with LIMIT and blocks mutations/stacked SQL", () => {
  assert.equal(assertReadOnlyPostgresSql("SELECT id FROM orders", 25), "SELECT id FROM orders LIMIT 25");
  assert.equal(assertReadOnlyPostgresSql("SELECT id FROM orders -- LIMIT 1", 25), "SELECT id FROM orders -- LIMIT 1 LIMIT 25");
  assert.equal(assertReadOnlyPostgresSql("EXPLAIN ANALYZE SELECT 1"), "EXPLAIN ANALYZE SELECT 1");
  assert.throws(() => assertReadOnlyPostgresSql("DELETE FROM orders"), /Only SELECT, WITH, or EXPLAIN/);
  assert.throws(() => assertReadOnlyPostgresSql("SELECT 1; DROP TABLE orders"), /Stacked SQL/);
  assert.throws(() => assertReadOnlyPostgresSql("WITH x AS (UPDATE orders SET a=1) SELECT * FROM x"), /mutating or privileged/);
});

test("maskSensitiveRows redacts sensitive keys and Bearer tokens recursively", () => {
  assert.deepEqual(
    maskSensitiveRows([{ id: 1, password: "secret", note: "Bearer my-token-value" }]),
    [{ id: 1, password: "[REDACTED]", note: "Bearer [REDACTED]" }],
  );
});

test("assertSafeRedisKey and missing env checks fail gracefully", async () => {
  assert.equal(assertSafeRedisKey("lock:order:123"), "lock:order:123");
  assert.throws(() => assertSafeRedisKey("bad\nkey"), /Invalid Redis key/);

  const client = new ReadOnlyPostgresRedisClient({ timeoutMs: 5000 });
  await assert.rejects(() => client.queryPostgres("SELECT 1"), /POSTGRES_URL is not configured/);
  await assert.rejects(() => client.inspectRedisKey("lock:order:123"), /REDIS_URL is not configured/);
});
