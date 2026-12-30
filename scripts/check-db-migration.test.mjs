import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { scanMigrationContent } from "./check-db-migration.mjs";

describe("check-db-migration", () => {
  it("flags destructive DDL, non-concurrent index, and missing WHERE clause in SQL", () => {
    const sql = `
      CREATE INDEX idx_orders_user ON orders(user_id);
      ALTER TABLE orders ALTER COLUMN status SET NOT NULL;
      DROP COLUMN old_flag;
      UPDATE orders SET status = 'archived';
    `;
    const findings = scanMigrationContent(sql, "001_alter.sql");
    const rules = new Set(findings.map((f) => f.rule));
    assert.ok(rules.has("index-without-concurrently"));
    assert.ok(rules.has("not-null-no-default"));
    assert.ok(rules.has("drop-column"));
    assert.ok(rules.has("bulk-mutation-no-where"));
  });

  it("flags missing Down() method and DropTable in EF Core migrations", () => {
    const cs = `
      public partial class RemoveLegacy : Migration {
        protected override void Up(MigrationBuilder mb) {
          mb.DropTable("LegacyItems");
        }
      }
    `;
    const findings = scanMigrationContent(cs, "20261230_RemoveLegacy.cs");
    const rules = new Set(findings.map((f) => f.rule));
    assert.ok(rules.has("ef-drop-table"));
    assert.ok(rules.has("missing-down"));
  });

  it("passes safe additive PostgreSQL migration with CONCURRENTLY and WHERE", () => {
    const sql = `
      CREATE INDEX CONCURRENTLY idx_orders_created ON orders(created_at);
      UPDATE orders SET status = 'open' WHERE status IS NULL;
    `;
    const findings = scanMigrationContent(sql, "002_safe.sql");
    assert.equal(findings.length, 0);
  });
});
