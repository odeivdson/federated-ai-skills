import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { analyzeSqlProc } from "./analyze-sql-proc.mjs";

describe("analyze-sql-proc", () => {
  it("extracts Sybase/T-SQL child procs, temp tables, transactions, and external calls", () => {
    const sql = `
      -- EXEC ignored_comment_proc
      CREATE PROC dbo.sp_order_sync
        @order_id int,
        @status varchar(20) OUTPUT
      AS
      BEGIN
        CREATE TABLE #tmp_orders (id int)
        BEGIN TRAN
          EXEC dbo.sp_child_validate @order_id
          EXEC sp_OACreate 'MSXML2.ServerXMLHTTP', @hr OUT
          IF @@error <> 0 ROLLBACK TRAN
          EXEC('SELECT * FROM orders WHERE id = ' + @order_id)
        COMMIT TRAN
      END
    `;
    const r = analyzeSqlProc(sql, "sp_order_sync.sql");
    assert.equal(r.dialect, "sybase-or-tsql");
    assert.equal(r.declaredProcs[0].name, "dbo.sp_order_sync");
    assert.ok(r.calledProcs.some((c) => c.name === "dbo.sp_child_validate"));
    assert.ok(!r.calledProcs.some((c) => c.name === "ignored_comment_proc"));
    assert.ok(r.tempTables.some((t) => t.name === "#tmp_orders"));
    assert.ok(r.externalCalls.some((e) => e.name.toLowerCase() === "sp_oacreate"));
    assert.ok(r.outputParams.some((p) => p.name === "@status"));
    assert.ok(r.warnings.some((w) => w.includes("External/HTTP call")));
    assert.ok(r.warnings.some((w) => w.includes("shared #temp")));
    assert.ok(r.warnings.some((w) => w.includes("Dynamic SQL")));
  });

  it("detects PostgreSQL PL/pgSQL procedures and dynamic SQL", () => {
    const sql = `
      CREATE OR REPLACE FUNCTION public.fn_sync_order(p_id int) RETURNS void AS $$
      BEGIN
        PERFORM public.fn_child(p_id);
        EXECUTE format('SELECT * FROM %I', 'orders');
      EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'failed: %', SQLERRM;
      END;
      $$ LANGUAGE plpgsql;
    `;
    const r = analyzeSqlProc(sql, "fn_sync_order.sql");
    assert.equal(r.dialect, "postgres-plpgsql");
    assert.ok(r.calledProcs.some((c) => c.name === "public.fn_child"));
    assert.equal(r.counts.dynamicSql, 1);
    assert.ok(r.counts.errorHandlers >= 1);
  });

  it("detects Oracle PL/SQL packages and UTL_HTTP calls", () => {
    const sql = `
      CREATE OR REPLACE PROCEDURE pkg_sync_api IS
        PRAGMA AUTONOMOUS_TRANSACTION;
      BEGIN
        UTL_HTTP.request('https://internal.example/api');
        COMMIT;
      END;
    `;
    const r = analyzeSqlProc(sql, "pkg_sync_api.sql");
    assert.equal(r.dialect, "oracle-plsql");
    assert.ok(r.externalCalls.some((e) => e.name.toLowerCase().includes("utl_http")));
    assert.ok(r.warnings.some((w) => w.includes("External/HTTP call")));
  });
});
