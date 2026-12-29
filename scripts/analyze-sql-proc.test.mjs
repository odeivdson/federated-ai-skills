import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  analyzeSqlProc,
  findReverseCallers,
  findReverseCallersBatch,
  formatReverseCallersBatchSummary,
  formatReverseCallersSummary,
  formatTraceSummary,
  traceProcTree,
} from "./analyze-sql-proc.mjs";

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
    assert.ok(r.calledProcs.some((c) => c.name === "dbo.sp_child_validate" && c.count === 1));
    assert.ok(!r.calledProcs.some((c) => c.name === "ignored_comment_proc"));
    assert.ok(r.tempTables.some((t) => t.name === "#tmp_orders"));
    assert.ok(r.externalCalls.some((e) => e.name.toLowerCase() === "sp_oacreate"));
    assert.ok(r.outputParams.some((p) => p.name === "@status"));
    assert.ok(r.warnings.some((w) => w.includes("External/HTTP call")));
    assert.ok(r.warnings.some((w) => w.includes("shared #temp")));
    assert.ok(r.warnings.some((w) => w.includes("Dynamic SQL")));
  });

  it("tracks all multi-call lines, flags non-temp DROP TABLE (ignoring #temp), and discovers sibling variants", () => {
    const dir = mkdtempSync(join(tmpdir(), "sql-proc-var-"));
    try {
      const mainFile = join(dir, "P_Approve.sql");
      writeFileSync(mainFile, "-- main\n", "utf8");
      writeFileSync(join(dir, "P_Approve_alpha.sql"), "-- variant\n", "utf8");
      writeFileSync(join(dir, "P_Other.sql"), "-- unrelated\n", "utf8");

      const sql = `
        CREATE PROC dbo.P_Approve AS
        BEGIN
          EXEC dbo.P_Settle 1
          EXEC dbo.P_Settle 2
          EXEC dbo.P_Settle 3
          DROP TABLE #tmp_safe
          DROP TABLE dbo.queue_pending
        END
      `;
      const r = analyzeSqlProc(sql, mainFile);
      const settle = r.calledProcs.find((c) => c.name === "dbo.P_Settle");
      assert.equal(settle.count, 3);
      assert.equal(settle.lines.length, 3);
      assert.equal(r.counts.destructiveDdl, 1);
      assert.deepEqual(r.siblingVariants, ["P_Approve_alpha.sql"]);
      assert.ok(r.warnings.some((w) => w.includes("called 3 times")));
      assert.ok(r.warnings.some((w) => w.includes("Destructive non-temp DDL")));
      assert.ok(r.warnings.some((w) => w.includes("P_Approve_alpha.sql")));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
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

  it("traces 7-level deep child procs, detects reverse cycle back to an ancestor, shared #temp tables, tables read/written, and unresolved procs", () => {
    const dir = mkdtempSync(join(tmpdir(), "sql-proc-trace-"));
    try {
      mkdirSync(join(dir, "procs", "sub"), { recursive: true });
      writeFileSync(
        join(dir, "procs", "sp_step1.sql"),
        "CREATE PROC dbo.sp_step1 AS BEGIN CREATE TABLE #shared_ctx (id int) SELECT id FROM dbo.orders EXEC dbo.sp_step2 END\n",
        "utf8",
      );
      writeFileSync(
        join(dir, "procs", "sp_step2.sql"),
        "CREATE PROC dbo.sp_step2 AS BEGIN INSERT INTO dbo.audit_log VALUES (1) EXEC dbo.sp_step3 END\n",
        "utf8",
      );
      writeFileSync(
        join(dir, "procs", "sub", "sp_step3.sql"),
        "CREATE PROC dbo.sp_step3 AS BEGIN EXEC dbo.sp_step4 END\n",
        "utf8",
      );
      writeFileSync(
        join(dir, "procs", "sub", "sp_step4.sql"),
        "CREATE PROC dbo.sp_step4 AS BEGIN EXEC dbo.sp_step5 END\n",
        "utf8",
      );
      writeFileSync(
        join(dir, "procs", "sub", "sp_step5.sql"),
        "CREATE PROC dbo.sp_step5 AS BEGIN EXEC dbo.sp_step6 END\n",
        "utf8",
      );
      writeFileSync(
        join(dir, "procs", "sub", "sp_step6.sql"),
        "CREATE PROC dbo.sp_step6 AS BEGIN SELECT id FROM #shared_ctx EXEC dbo.sp_step7 EXEC dbo.sp_external_missing END\n",
        "utf8",
      );
      writeFileSync(
        join(dir, "procs", "sub", "sp_step7.sql"),
        "CREATE PROC dbo.sp_step7 AS BEGIN UPDATE dbo.orders SET status = 'DONE' EXEC dbo.sp_step2 END\n",
        "utf8",
      );

      const report = traceProcTree(join(dir, "procs", "sp_step1.sql"), dir);
      assert.equal(report.depthReached, 6);
      assert.equal(report.truncatedByDepth, false);
      assert.equal(report.cycles.length, 1);
      assert.deepEqual(
        report.cycles[0].path.map((n) => n.toLowerCase()),
        ["dbo.sp_step2", "dbo.sp_step3", "dbo.sp_step4", "dbo.sp_step5", "dbo.sp_step6", "dbo.sp_step7", "dbo.sp_step2"],
      );
      assert.ok(report.unresolvedProcs.includes("dbo.sp_external_missing"));
      assert.deepEqual(report.sharedTempTables, [{ name: "#shared_ctx", procs: ["sp_step1", "sp_step6"] }]);
      assert.ok(report.allTablesRead.includes("dbo.orders"));
      assert.ok(report.allTablesWritten.includes("dbo.audit_log"));
      assert.ok(report.allTablesWritten.includes("dbo.orders"));
      assert.ok(report.warnings.some((w) => w.includes("CYCLE DETECTED")));

      const shallow = traceProcTree(join(dir, "procs", "sp_step1.sql"), dir, { maxDepth: 3 });
      assert.equal(shallow.truncatedByDepth, true);
      assert.ok(shallow.warnings.some((w) => w.includes("--max-depth=3")));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("finds reverse callers across SQL (direct, dynamic, commented), cross-dir variants, and VB6/C# app files", () => {
    const dir = mkdtempSync(join(tmpdir(), "sql-proc-callers-"));
    try {
      mkdirSync(join(dir, "sql", "billing"), { recursive: true });
      mkdirSync(join(dir, "sql", "legacy"), { recursive: true });
      mkdirSync(join(dir, "vb6"), { recursive: true });
      mkdirSync(join(dir, "api"), { recursive: true });

      writeFileSync(join(dir, "sql", "billing", "sp_calc_fee.sql"), "CREATE PROC dbo.sp_calc_fee AS SELECT 1\n", "utf8");
      writeFileSync(join(dir, "sql", "legacy", "sp_calc_fee_alpha.sql"), "CREATE PROC dbo.sp_calc_fee_alpha AS SELECT 2\n", "utf8");
      writeFileSync(join(dir, "sql", "billing", "sp_direct_caller.sql"), "CREATE PROC dbo.sp_direct_caller AS BEGIN EXEC dbo.sp_calc_fee END\n", "utf8");
      writeFileSync(join(dir, "sql", "legacy", "sp_dynamic_caller.sql"), "CREATE PROC dbo.sp_dynamic_caller AS BEGIN EXEC('EXEC sp_calc_fee') END\n", "utf8");
      writeFileSync(join(dir, "sql", "legacy", "sp_comment_caller.sql"), "CREATE PROC dbo.sp_comment_caller AS BEGIN -- EXEC sp_calc_fee\nSELECT 1 END\n", "utf8");
      writeFileSync(join(dir, "vb6", "frmOrder.frm"), 'cmd.CommandText = "dbo.sp_calc_fee"\n', "utf8");
      writeFileSync(join(dir, "api", "OrderRepo.cs"), 'const string proc = "sp_calc_fee";\n', "utf8");

      const exact = findReverseCallers("sp_calc_fee", dir);
      assert.equal(exact.mode, "exact");
      assert.deepEqual(
        exact.sqlCallers.map((c) => `${c.file}:${c.kind}`),
        ["sql/billing/sp_direct_caller.sql:direct-exec", "sql/legacy/sp_dynamic_caller.sql:dynamic-sql"],
      );
      assert.deepEqual(exact.appCallers.map((c) => c.file), ["api/OrderRepo.cs", "vb6/frmOrder.frm"]);
      assert.deepEqual(exact.commentedCallers.map((c) => c.file), ["sql/legacy/sp_comment_caller.sql"]);
      assert.deepEqual(exact.matchingVariants, ["sql/legacy/sp_calc_fee_alpha.sql"]);

      const byPrefix = findReverseCallers("sp_calc_", dir, { prefix: true });
      assert.equal(byPrefix.mode, "prefix");
      assert.deepEqual(byPrefix.matchingVariants, ["sql/billing/sp_calc_fee.sql", "sql/legacy/sp_calc_fee_alpha.sql"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("finds reverse callers across multiple repos and formats compact Markdown summary", () => {
    const root = mkdtempSync(join(tmpdir(), "sql-proc-multirepo-"));
    try {
      const procsRepo = join(root, "procs-repo");
      const vb6Repo = join(root, "vb6-repo");
      mkdirSync(join(procsRepo, "sql"), { recursive: true });
      mkdirSync(join(vb6Repo, "forms"), { recursive: true });

      writeFileSync(join(procsRepo, "sql", "sp_settle.sql"), "CREATE PROC dbo.sp_settle AS SELECT 1\n", "utf8");
      writeFileSync(
        join(procsRepo, "sql", "sp_batch.sql"),
        "CREATE PROC dbo.sp_batch AS BEGIN EXEC dbo.sp_settle END\n",
        "utf8",
      );
      writeFileSync(
        join(vb6Repo, "forms", "frmBilling.frm"),
        'cmd.CommandText = "dbo.sp_settle"\n',
        "utf8",
      );

      const report = findReverseCallers("sp_settle", [procsRepo, vb6Repo]);
      assert.equal(report.repoDirs.length, 2);
      assert.deepEqual(report.sqlCallers.map((c) => c.file), ["procs-repo/sql/sp_batch.sql"]);
      assert.deepEqual(report.appCallers.map((c) => c.file), ["vb6-repo/forms/frmBilling.frm"]);

      const summary = formatReverseCallersSummary(report);
      assert.match(summary, /# Reverse Callers Summary: `sp_settle` \(exact\)/);
      assert.match(summary, /Repos scanned \(2\):.*`procs-repo`.*`vb6-repo`/);
      assert.match(summary, /`procs-repo\/sql\/sp_batch\.sql`/);
      assert.match(summary, /`vb6-repo\/forms\/frmBilling\.frm`/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("splits multiple CREATE PROC blocks in a single file into distinct trace nodes and formats trace summary", () => {
    const dir = mkdtempSync(join(tmpdir(), "sql-proc-multiseg-"));
    try {
      const bundle = join(dir, "bundle.sql");
      writeFileSync(
        bundle,
        [
          "CREATE PROC dbo.sp_entry AS",
          "BEGIN",
          "  EXEC dbo.sp_helper",
          "END",
          "GO",
          "CREATE PROC dbo.sp_helper AS",
          "BEGIN",
          "  SELECT id FROM dbo.invoices",
          "END",
          "GO",
        ].join("\n"),
        "utf8",
      );

      const report = traceProcTree(bundle, dir);
      assert.equal(report.totalNodes, 2);
      assert.equal(report.totalEdges, 1);
      assert.equal(report.cycles.length, 0);
      assert.deepEqual(report.unresolvedProcs, []);
      assert.ok(report.nodes.some((n) => n.name === "dbo.sp_entry" && n.depth === 0));
      assert.ok(report.nodes.some((n) => n.name === "dbo.sp_helper" && n.depth === 1));
      assert.ok(report.allTablesRead.includes("dbo.invoices"));

      const summary = formatTraceSummary(report);
      assert.match(summary, /# SQL Trace Summary: `dbo\.sp_entry`/);
      assert.match(summary, /\*\*Nodes:\*\* 2 \| \*\*Edges:\*\* 1/);
      assert.match(summary, /\*\*Cycles:\*\* None detected/);
      assert.match(summary, /`dbo\.invoices`/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("sweeps multiple reverse-caller targets in a single pass with findReverseCallersBatch", () => {
    const root = mkdtempSync(join(tmpdir(), "sql-proc-batch-"));
    try {
      const sqlRepo = join(root, "sql-repo");
      const appRepo = join(root, "app-repo");
      mkdirSync(sqlRepo, { recursive: true });
      mkdirSync(appRepo, { recursive: true });

      writeFileSync(join(sqlRepo, "sp_alpha.sql"), "CREATE PROC dbo.sp_alpha AS SELECT 1\n", "utf8");
      writeFileSync(join(sqlRepo, "sp_beta.sql"), "CREATE PROC dbo.sp_beta AS SELECT 2\n", "utf8");
      writeFileSync(join(sqlRepo, "sp_driver.sql"), "CREATE PROC dbo.sp_driver AS BEGIN EXEC dbo.sp_alpha END\n", "utf8");
      writeFileSync(join(appRepo, "BillingClient.cs"), 'const string p = "sp_beta";\n', "utf8");

      const batch = findReverseCallersBatch("sp_alpha,sp_beta", [sqlRepo, appRepo]);
      assert.deepEqual(batch.targets, ["sp_alpha", "sp_beta"]);
      assert.equal(batch.results.length, 2);
      assert.equal(batch.results[0].sqlCallers[0].file, "sql-repo/sp_driver.sql");
      assert.equal(batch.results[1].appCallers[0].file, "app-repo/BillingClient.cs");

      const md = formatReverseCallersBatchSummary(batch);
      assert.match(md, /# Reverse Callers Batch Summary \(2 targets, exact\)/);
      assert.match(md, /Files indexed once:/);
      assert.match(md, /## `sp_alpha`/);
      assert.match(md, /## `sp_beta`/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
