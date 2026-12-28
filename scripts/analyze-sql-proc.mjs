#!/usr/bin/env node
/**
 * Database-agnostic static analyzer for legacy stored procedures & SQL scripts.
 * Zero external dependencies. Supports Sybase ASE, SQL Server (T-SQL),
 * PostgreSQL (PL/pgSQL), and Oracle (PL/SQL).
 *
 * Extracts a compact JSON dependency & risk map so agents avoid ingesting
 * thousands of lines of SQL before tracing child procs, temp tables,
 * transactions, cursors, error flags, and external/HTTP calls.
 *
 * Usage:
 *   node scripts/analyze-sql-proc.mjs <file.sql> [--json]
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SQL_EXEC_IGNORE = new Set(["sp_executesql", "exec", "execute", "immediate", "format", "into", "from"]);

function stripComments(sql) {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/--.*$/gm, "");
}

function detectDialect(clean) {
  const isOracle = /\b(?:CREATE\s+OR\s+REPLACE\s+PACKAGE|UTL_HTTP|DBMS_|SYS_REFCURSOR|PRAGMA\s+AUTONOMOUS_TRANSACTION)\b/i.test(clean);
  const isPostgres = /\b(?:PLPGSQL|PERFORM\s+|RAISE\s+(?:EXCEPTION|NOTICE)|CREATE\s+TEMP(?:ORARY)?\s+TABLE|PG_NOTIFY|DBLINK)\b/i.test(clean) || /\$\$/.test(clean);
  const isTsql = /@@(?:ERROR|ROWCOUNT|TRANCOUNT)\b|\bSP_OA[A-Z]+\b|\bBEGIN\s+TRAN(?:SACTION)?\b|#[A-Za-z_][A-Za-z0-9_]*/i.test(clean);
  if (isOracle && !isTsql && !isPostgres) return "oracle-plsql";
  if (isPostgres && !isTsql && !isOracle) return "postgres-plpgsql";
  if (isTsql && !isOracle && !isPostgres) return "sybase-or-tsql";
  if (isOracle || isPostgres || isTsql) return "mixed-or-ambiguous";
  return "generic-sql";
}

function collectUnique(lines, re, groupIdx = 1, transform = (s) => s) {
  const map = new Map();
  for (let i = 0; i < lines.length; i += 1) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(lines[i])) !== null) {
      const raw = m[groupIdx];
      if (!raw) continue;
      const val = transform(raw.trim());
      if (!val) continue;
      if (!map.has(val)) map.set(val, i + 1);
    }
  }
  return [...map.entries()].map(([name, firstLine]) => ({ name, firstLine }));
}

function collectOccurrences(lines, re, groupIdx = 1, transform = (s) => s) {
  const map = new Map();
  for (let i = 0; i < lines.length; i += 1) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(lines[i])) !== null) {
      const raw = m[groupIdx];
      if (!raw) continue;
      const val = transform(raw.trim());
      if (!val) continue;
      const key = val.toLowerCase();
      if (!map.has(key)) {
        map.set(key, { name: val, firstLine: i + 1, count: 1, lines: [i + 1] });
      } else {
        const entry = map.get(key);
        entry.count += 1;
        if (entry.lines.length < 30) entry.lines.push(i + 1);
      }
    }
  }
  return [...map.values()];
}

export function findSiblingVariants(filePath) {
  if (!filePath || filePath === "<memory>") return [];
  const abs = resolve(filePath);
  const dir = dirname(abs);
  if (!existsSync(dir)) return [];
  const ext = extname(abs);
  const base = basename(abs);
  const stem = ext ? base.slice(0, -ext.length) : base;
  const stemLower = stem.toLowerCase();
  const baseStemLower = stemLower.replace(/(?:[_-](?:alfa|alpha|beta|v\d+|new|novo|old|bkp|bak|copy|tmp))$/i, "");
  if (!baseStemLower || baseStemLower.length < 3) return [];

  try {
    return readdirSync(dir)
      .filter((name) => {
        if (name.toLowerCase() === base.toLowerCase()) return false;
        if (!/\.sql$/i.test(name)) return false;
        const otherStem = name.slice(0, -extname(name).length).toLowerCase();
        return (
          otherStem === baseStemLower ||
          otherStem.startsWith(`${baseStemLower}_`) ||
          otherStem.startsWith(`${baseStemLower}-`) ||
          otherStem.startsWith(`${baseStemLower}.`)
        );
      })
      .sort();
  } catch {
    return [];
  }
}

export function analyzeSqlProc(sql, filePath = "<memory>", { siblingVariants = undefined } = {}) {
  const raw = String(sql ?? "");
  const clean = stripComments(raw);
  const lines = clean.split(/\r?\n/);
  const dialect = detectDialect(clean);

  const declaredProcs = collectUnique(
    lines,
    /\bCREATE\s+(?:OR\s+REPLACE\s+)?(?:PROC(?:EDURE)?|FUNCTION|PACKAGE(?:\s+BODY)?)\s+([a-zA-Z0-9_."[\]]+)/gi,
  );

  const calledProcs = collectOccurrences(
    lines,
    /\b(?:EXEC(?:UTE)?|CALL|PERFORM)\s+(?:@[a-zA-Z0-9_]+\s*=\s*)?([a-zA-Z0-9_."[\]]+)/gi,
  ).filter((c) => !SQL_EXEC_IGNORE.has(c.name.toLowerCase()));

  const tempTables = [
    ...collectUnique(lines, /(?<![a-zA-Z0-9_])(#[a-zA-Z_][a-zA-Z0-9_]*)\b/g),
    ...collectUnique(lines, /\bCREATE\s+(?:GLOBAL\s+)?TEMP(?:ORARY)?\s+TABLE\s+([a-zA-Z0-9_."[\]]+)/gi),
  ];

  const externalCalls = collectUnique(
    lines,
    /\b(sp_OA[A-Za-z]+|xp_cmdshell|UTL_HTTP\.[A-Za-z_]+|DBMS_[A-Za-z_]+\.[A-Za-z_]+|pg_notify|dblink(?:_exec)?|http_(?:get|post|put))\b/gi,
  );

  const outputParams = collectUnique(
    lines,
    /(@[a-zA-Z0-9_]+|[a-zA-Z_][a-zA-Z0-9_]*)\s+[a-zA-Z0-9_(),\s]{1,24}\b(?:OUTPUT|INOUT)\b/gi,
  );

  const transactionLines = [];
  const cursorLines = [];
  const dynamicSqlLines = [];
  const errorFlagLines = [];
  const destructiveDdlLines = [];

  for (let i = 0; i < lines.length; i += 1) {
    const l = lines[i];
    if (/\b(?:BEGIN\s+TRAN(?:SACTION)?|COMMIT(?:\s+TRAN(?:SACTION)?)?|ROLLBACK(?:\s+TRAN(?:SACTION)?)?|SAVE\s+TRAN(?:SACTION)?|SAVEPOINT|PRAGMA\s+AUTONOMOUS_TRANSACTION)\b/i.test(l)) {
      transactionLines.push(i + 1);
    }
    if (/\b(?:DECLARE\s+[a-zA-Z0-9_]+\s+CURSOR|CURSOR\s+[a-zA-Z0-9_]+\s+IS|OPEN\s+[a-zA-Z0-9_]+|FETCH\s+)\b/i.test(l)) {
      cursorLines.push(i + 1);
    }
    if (/\b(?:EXEC(?:UTE)?\s*\(|sp_executesql\b|EXECUTE\s+IMMEDIATE\b|EXECUTE\s+format\b)/i.test(l)) {
      dynamicSqlLines.push(i + 1);
    }
    if (/@@(?:ERROR|ROWCOUNT|TRANCOUNT)\b|\b(?:SQLERRM|SQLSTATE|EXCEPTION\s+WHEN|RAISE\s+EXCEPTION)\b/i.test(l)) {
      errorFlagLines.push(i + 1);
    }
    if (/\b(?:DROP|TRUNCATE)\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?!#)[a-zA-Z0-9_."[\]]+/i.test(l)) {
      destructiveDdlLines.push(i + 1);
    }
  }

  const variants = siblingVariants ?? findSiblingVariants(filePath);

  const warnings = [];
  if (transactionLines.length > 0 && externalCalls.length > 0) {
    warnings.push("External/HTTP call detected in the same procedure as transaction control — verify I/O does not run inside an open DB transaction.");
  }
  if (tempTables.length > 0 && calledProcs.length > 0) {
    warnings.push("Temp table(s) and child procedure call(s) coexist — check for implicit shared #temp / temp-table contracts across procedures.");
  }
  if (dynamicSqlLines.length > 0) {
    warnings.push(`Dynamic SQL detected on line(s) ${dynamicSqlLines.slice(0, 8).join(", ")} — hidden dependencies and SQL injection risk require manual inspection.`);
  }
  if (transactionLines.length >= 4) {
    warnings.push("Multiple transaction statements detected — verify nested BEGIN/COMMIT/ROLLBACK or savepoint semantics.");
  }
  if (cursorLines.length > 0) {
    warnings.push(`Cursor usage detected (${cursorLines.length} line(s)) — assess lock duration and row-by-row latency risk.`);
  }
  if (destructiveDdlLines.length > 0) {
    warnings.push(`Destructive non-temp DDL (DROP/TRUNCATE TABLE) on line(s) ${destructiveDdlLines.slice(0, 8).join(", ")} — verify queue/table persistence safety.`);
  }
  for (const cp of calledProcs) {
    if (cp.count >= 2) {
      warnings.push(
        `Child procedure '${cp.name}' called ${cp.count} times (lines ${cp.lines.slice(0, 12).join(", ")}${cp.count > 12 ? ", ..." : ""}) — verify ALL call sites are covered when redirecting or replacing it.`,
      );
    }
  }
  if (variants.length > 0) {
    warnings.push(
      `Sibling variant SQL file(s) found (${variants.slice(0, 6).join(", ")}) — audit for contract, parameter, or idempotency drift.`,
    );
  }

  return {
    file: filePath,
    lineCount: raw.split(/\r?\n/).length,
    dialect,
    declaredProcs,
    calledProcs,
    tempTables,
    externalCalls,
    outputParams,
    siblingVariants: variants,
    counts: {
      transactions: transactionLines.length,
      cursors: cursorLines.length,
      dynamicSql: dynamicSqlLines.length,
      errorHandlers: errorFlagLines.length,
      destructiveDdl: destructiveDdlLines.length,
    },
    warnings,
  };
}

function main(argv = process.argv.slice(2)) {
  const jsonMode = argv.includes("--json");
  const target = argv.find((a) => !a.startsWith("-"));
  if (!target) {
    console.error("Usage: node scripts/analyze-sql-proc.mjs <file.sql> [--json]");
    process.exit(1);
  }
  const abs = resolve(target);
  if (!existsSync(abs)) {
    console.error(`SQL file not found: ${abs}`);
    process.exit(1);
  }
  const rawBuf = readFileSync(abs);
  const utf8Text = rawBuf.toString("utf8");
  const sqlText = utf8Text.includes("\uFFFD") ? rawBuf.toString("latin1") : utf8Text;
  const report = analyzeSqlProc(sqlText, abs);
  if (jsonMode || true) {
    console.log(JSON.stringify(report, null, 2));
  }
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  const entry = resolve(process.argv[1]);
  const self = fileURLToPath(import.meta.url);
  return process.platform === "win32" ? entry.toLowerCase() === self.toLowerCase() : entry === self;
})();
if (isMain) main();
