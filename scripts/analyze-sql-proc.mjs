#!/usr/bin/env node
/**
 * Database-agnostic static analyzer for legacy stored procedures & SQL scripts.
 * Zero external dependencies. Supports Sybase ASE, SQL Server (T-SQL),
 * PostgreSQL (PL/pgSQL), and Oracle (PL/SQL).
 *
 * Capabilities:
 *   1. Single-file analysis: child procs (counts/lines), #temp tables, tables read/written,
 *      OUTPUT params, transactions, cursors, dynamic SQL, destructive DDL, external/HTTP calls,
 *      and sibling variant files.
 *   2. Recursive trace (--trace --repo <dir>): resolves child -> grandchild -> ... trees
 *      (default --max-depth 12) with ancestor cycle/back-edge detection (A -> ... -> F -> A),
 *      shared #temp table contracts, unresolved procs, and aggregated tables read/written.
 *   3. Reverse-caller discovery (--find-callers <name> --repo <dir> [--prefix]): scans all
 *      SQL procedures and app/legacy caller files (.frm/.bas/.cls/.vb/.cs/.ts/.js/.py/.java/.go)
 *      for direct, dynamic-SQL, and cross-directory variant usages.
 *
 * Usage:
 *   node scripts/analyze-sql-proc.mjs <file.sql> [--json]
 *   node scripts/analyze-sql-proc.mjs <file.sql> --repo <dir> --trace [--max-depth 12] [--json]
 *   node scripts/analyze-sql-proc.mjs --find-callers <proc-or-prefix> --repo <dir> [--prefix] [--json]
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SQL_EXEC_IGNORE = new Set(["sp_executesql", "exec", "execute", "immediate", "format", "into", "from"]);
const SQL_TABLE_IGNORE = new Set([
  "select",
  "where",
  "set",
  "values",
  "into",
  "from",
  "join",
  "inner",
  "left",
  "right",
  "full",
  "outer",
  "cross",
  "on",
  "as",
  "and",
  "or",
  "not",
  "null",
  "case",
  "when",
  "then",
  "else",
  "end",
  "exists",
  "dual",
  "inserted",
  "deleted",
  "updated",
]);
const IGNORE_DIRS = new Set([".git", "node_modules", "dist", "bin", "obj", "coverage", ".venv", "__pycache__", ".vs", ".idea"]);
const APP_CALLER_EXTS = new Set([".frm", ".bas", ".cls", ".ctl", ".dsr", ".vb", ".cs", ".java", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".py", ".go"]);
const VARIANT_SUFFIX_RE = /(?:[_-](?:alfa|alpha|beta|v\d+|new|novo|old|bkp|bak|copy|tmp))$/i;

function readSqlTextWithFallback(absPath) {
  const rawBuf = readFileSync(absPath);
  const utf8Text = rawBuf.toString("utf8");
  return utf8Text.includes("\uFFFD") ? rawBuf.toString("latin1") : utf8Text;
}

function stripComments(sql) {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/--.*$/gm, "");
}

function normalizeProcName(rawName) {
  const cleaned = String(rawName ?? "")
    .trim()
    .replace(/[\[\]"`]/g, "")
    .toLowerCase();
  return cleaned;
}

function bareProcName(rawName) {
  const normalized = normalizeProcName(rawName);
  const parts = normalized.split(".");
  return parts[parts.length - 1] || normalized;
}

function stripVariantSuffix(stemLower) {
  return stemLower.replace(VARIANT_SUFFIX_RE, "");
}

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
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

function isValidTableIdent(raw) {
  if (!raw) return false;
  const cleaned = raw.trim().replace(/[\[\]"`]/g, "");
  if (!cleaned || cleaned.startsWith("#") || cleaned.startsWith("@") || cleaned.startsWith("(")) return false;
  const bare = cleaned.split(".").pop().toLowerCase();
  if (!bare || SQL_TABLE_IGNORE.has(bare)) return false;
  return /^[a-zA-Z_][a-zA-Z0-9_."[\]]*$/.test(raw.trim());
}

function collectTables(lines) {
  const readMap = new Map();
  const writeMap = new Map();
  const record = (map, raw, lineNo) => {
    if (!isValidTableIdent(raw)) return;
    const cleaned = raw.trim().replace(/[\[\]"`]/g, "");
    const key = cleaned.toLowerCase();
    if (!map.has(key)) map.set(key, { name: cleaned, firstLine: lineNo });
  };

  const readRe = /\b(?:FROM|JOIN)\s+([a-zA-Z0-9_."[\]]+)/gi;
  const writeRe = /\b(?:INSERT(?:\s+INTO)?|UPDATE|DELETE(?:\s+FROM)?|MERGE(?:\s+INTO)?|TRUNCATE\s+TABLE|SELECT\s+[^;\n]*?\s+INTO)\s+([a-zA-Z0-9_."[\]]+)/gi;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    readRe.lastIndex = 0;
    let m;
    while ((m = readRe.exec(line)) !== null) record(readMap, m[1], i + 1);

    writeRe.lastIndex = 0;
    while ((m = writeRe.exec(line)) !== null) record(writeMap, m[1], i + 1);
  }

  return {
    tablesRead: [...readMap.values()],
    tablesWritten: [...writeMap.values()],
  };
}

function walkRepoFiles(dir, { sqlFiles = [], appFiles = [] } = {}) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return { sqlFiles, appFiles };
  }
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (IGNORE_DIRS.has(entry.name)) continue;
      walkRepoFiles(full, { sqlFiles, appFiles });
    } else if (entry.isFile()) {
      const ext = extname(entry.name).toLowerCase();
      if (ext === ".sql") sqlFiles.push(full);
      else if (APP_CALLER_EXTS.has(ext)) appFiles.push(full);
    }
  }
  return { sqlFiles, appFiles };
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
  const baseStemLower = stripVariantSuffix(stemLower);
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

  const { tablesRead, tablesWritten } = collectTables(lines);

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
    tablesRead,
    tablesWritten,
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

function splitProcSegments(sqlText, displayPath) {
  const fullAnalysis = analyzeSqlProc(sqlText, displayPath, { siblingVariants: [] });
  if (fullAnalysis.declaredProcs.length <= 1) {
    return [fullAnalysis];
  }
  const rawLines = String(sqlText ?? "").split(/\r?\n/);
  const sorted = [...fullAnalysis.declaredProcs].sort((a, b) => a.firstLine - b.firstLine);
  const segments = [];

  for (let i = 0; i < sorted.length; i += 1) {
    const startIdx = Math.max(0, sorted[i].firstLine - 1);
    const endIdx = i + 1 < sorted.length ? Math.max(startIdx + 1, sorted[i + 1].firstLine - 1) : rawLines.length;
    const chunk = rawLines.slice(startIdx, endIdx).join("\n");
    const segAnalysis = analyzeSqlProc(chunk, displayPath, { siblingVariants: [] });
    if (segAnalysis.declaredProcs.length === 0) {
      segAnalysis.declaredProcs = [sorted[i]];
    }
    segAnalysis.lineOffset = startIdx;
    segments.push(segAnalysis);
  }
  return segments;
}

function normalizeRepoList(repoDirs) {
  const list = Array.isArray(repoDirs) ? repoDirs : [repoDirs];
  const seen = new Set();
  const out = [];
  for (const item of list) {
    if (!item) continue;
    for (const part of String(item).split(",")) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const abs = resolve(trimmed);
      const key = process.platform === "win32" ? abs.toLowerCase() : abs;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(abs);
    }
  }
  return out;
}

function formatRepoRelPath(root, absPath, multiRepo) {
  const rel = relative(root, absPath).replaceAll("\\", "/");
  return multiRepo ? `${basename(root)}/${rel}` : rel;
}

export function indexSqlRepositories(repoDirs) {
  const roots = normalizeRepoList(repoDirs);
  if (roots.length === 0) throw new Error("At least one repository directory is required.");
  for (const root of roots) {
    if (!existsSync(root)) throw new Error(`Repository directory not found: ${root}`);
  }
  const multiRepo = roots.length > 1;
  const sqlFileEntries = [];
  const appFileEntries = [];
  const byFullName = new Map();
  const byBareName = new Map();
  const recordsByFile = new Map();

  const addToMap = (map, key, entry) => {
    const existing = map.get(key);
    if (existing) existing.push(entry);
    else map.set(key, [entry]);
  };

  for (const root of roots) {
    const { sqlFiles, appFiles } = walkRepoFiles(root);
    const repoName = basename(root);
    for (const absPath of appFiles) {
      appFileEntries.push({ root, repoName, absPath, displayPath: formatRepoRelPath(root, absPath, multiRepo) });
    }
    for (const absPath of sqlFiles) {
      const displayPath = formatRepoRelPath(root, absPath, multiRepo);
      sqlFileEntries.push({ root, repoName, absPath, displayPath });
      const sqlText = readSqlTextWithFallback(absPath);
      const segments = splitProcSegments(sqlText, displayPath);
      const fileRecords = [];

      const fileStem = bareProcName(basename(absPath, extname(absPath)));
      for (let s = 0; s < segments.length; s += 1) {
        const analysis = segments[s];
        const procName = analysis.declaredProcs[0]?.name ?? basename(absPath, extname(absPath));
        const procKey = bareProcName(procName);
        const record = { root, repoName, absPath, relPath: displayPath, procName, procKey, analysis };
        fileRecords.push(record);
        addToMap(byFullName, normalizeProcName(procName), record);
        addToMap(byBareName, procKey, record);
        if (s === 0 && procKey !== fileStem) {
          addToMap(byBareName, fileStem, record);
        }
      }
      recordsByFile.set(absPath, fileRecords);
    }
  }

  return {
    root: roots[0],
    roots,
    multiRepo,
    sqlFiles: sqlFileEntries.map((e) => e.absPath),
    appFiles: appFileEntries.map((e) => e.absPath),
    sqlFileEntries,
    appFileEntries,
    byFullName,
    byBareName,
    recordsByFile,
  };
}

export function indexSqlRepository(repoDir) {
  return indexSqlRepositories([repoDir]);
}

function resolveProcTarget(procName, index) {
  const fullKey = normalizeProcName(procName);
  const fullHits = index.byFullName.get(fullKey);
  if (fullHits && fullHits.length > 0) return fullHits[0];
  const bareKey = bareProcName(procName);
  const bareHits = index.byBareName.get(bareKey);
  if (bareHits && bareHits.length > 0) return bareHits[0];
  return null;
}

export function traceProcTree(entryFile, repoDirs, { maxDepth = 12 } = {}) {
  const absEntry = resolve(entryFile);
  if (!existsSync(absEntry)) throw new Error(`Entry SQL file not found: ${absEntry}`);
  const index = indexSqlRepositories(repoDirs);
  let rootRecord = index.recordsByFile.get(absEntry)?.[0] ?? null;
  if (!rootRecord) {
    const relPath = formatRepoRelPath(index.root, absEntry, index.multiRepo);
    const sqlText = readSqlTextWithFallback(absEntry);
    const analysis = splitProcSegments(sqlText, relPath)[0];
    const procName = analysis.declaredProcs[0]?.name ?? basename(absEntry, extname(absEntry));
    rootRecord = {
      root: index.root,
      repoName: basename(index.root),
      absPath: absEntry,
      relPath,
      procName,
      procKey: bareProcName(procName),
      analysis,
    };
  }

  const nodesMap = new Map();
  const edges = [];
  const edgeKeys = new Set();
  const cycles = [];
  const cycleKeys = new Set();
  const unresolvedSet = new Set();
  const tempUsage = new Map();
  const allRead = new Set();
  const allWritten = new Set();
  const fullyVisited = new Set();
  const truncatedAt = [];
  let depthReached = 0;

  const visit = (record, depth, activeStack, activeNames) => {
    const procKey = record.procKey;
    const displayName = record.procName;
    if (depth > depthReached) depthReached = depth;

    if (!nodesMap.has(procKey)) {
      nodesMap.set(procKey, {
        key: procKey,
        name: displayName,
        file: record.relPath,
        depth,
        status: "RESOLVED",
        lineCount: record.analysis.lineCount,
        calledCount: record.analysis.calledProcs.length,
        tablesRead: record.analysis.tablesRead.map((t) => t.name),
        tablesWritten: record.analysis.tablesWritten.map((t) => t.name),
        tempTables: record.analysis.tempTables.map((t) => t.name),
        externalCalls: record.analysis.externalCalls.map((e) => e.name),
        counts: record.analysis.counts,
      });
      for (const t of record.analysis.tablesRead) allRead.add(t.name);
      for (const t of record.analysis.tablesWritten) allWritten.add(t.name);
      for (const tmp of record.analysis.tempTables) {
        const tk = tmp.name.toLowerCase();
        if (!tempUsage.has(tk)) tempUsage.set(tk, new Set());
        tempUsage.get(tk).add(procKey);
      }
    }

    if (depth >= maxDepth) {
      if (record.analysis.calledProcs.length > 0) {
        truncatedAt.push(displayName);
      }
      return;
    }

    activeStack.add(procKey);
    activeNames.push(displayName);

    for (const cp of record.analysis.calledProcs) {
      const targetRecord = resolveProcTarget(cp.name, index);
      const targetKey = targetRecord ? targetRecord.procKey : bareProcName(cp.name);
      const targetName = targetRecord ? targetRecord.procName : cp.name;
      const isCycleBackEdge = activeStack.has(targetKey);

      const edgeKey = `${procKey}->${targetKey}`;
      if (!edgeKeys.has(edgeKey)) {
        edgeKeys.add(edgeKey);
        edges.push({
          from: displayName,
          to: targetName,
          count: cp.count,
          lines: cp.lines,
          isCycleBackEdge,
          resolved: Boolean(targetRecord),
        });
      }

      if (isCycleBackEdge) {
        const targetIdx = activeNames.findIndex((n) => bareProcName(n) === targetKey);
        const cyclePath = [...activeNames.slice(Math.max(0, targetIdx)), targetName];
        const cycleSig = cyclePath.map(bareProcName).join("->");
        if (!cycleKeys.has(cycleSig)) {
          cycleKeys.add(cycleSig);
          cycles.push({ from: displayName, to: targetName, path: cyclePath });
        }
        continue;
      }

      if (!targetRecord) {
        unresolvedSet.add(cp.name);
        if (!nodesMap.has(targetKey)) {
          nodesMap.set(targetKey, {
            key: targetKey,
            name: cp.name,
            file: null,
            depth: depth + 1,
            status: "MISSING_SOURCE",
            lineCount: 0,
            calledCount: 0,
            tablesRead: [],
            tablesWritten: [],
            tempTables: [],
            externalCalls: [],
            counts: { transactions: 0, cursors: 0, dynamicSql: 0, errorHandlers: 0, destructiveDdl: 0 },
          });
        }
        continue;
      }

      if (!fullyVisited.has(targetKey)) {
        visit(targetRecord, depth + 1, activeStack, activeNames);
      }
    }

    activeNames.pop();
    activeStack.delete(procKey);
    fullyVisited.add(procKey);
  };

  visit(rootRecord, 0, new Set(), []);

  const sharedTempTables = [...tempUsage.entries()]
    .filter(([, procs]) => procs.size >= 2)
    .map(([name, procs]) => ({ name, procs: [...procs].sort() }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const warnings = [];
  if (cycles.length > 0) {
    for (const c of cycles) {
      warnings.push(`CYCLE DETECTED (reverse call back to ancestor): ${c.path.join(" -> ")}`);
    }
  }
  if (unresolvedSet.size > 0) {
    warnings.push(
      `Unresolved child procedure(s) not found in repo (${unresolvedSet.size}): ${[...unresolvedSet].slice(0, 10).join(", ")} — mark as UNVERIFIED.`,
    );
  }
  if (sharedTempTables.length > 0) {
    warnings.push(
      `Shared #temp/temp table(s) across multiple procedures: ${sharedTempTables.map((t) => `${t.name} (${t.procs.join(", ")})`).join("; ")}.`,
    );
  }
  if (truncatedAt.length > 0) {
    warnings.push(`Trace reached --max-depth=${maxDepth} at: ${[...new Set(truncatedAt)].slice(0, 6).join(", ")} — re-run with higher --max-depth.`);
  }

  return {
    root: rootRecord.procName,
    rootFile: rootRecord.relPath,
    repoDir: index.root,
    repoDirs: index.roots,
    maxDepth,
    depthReached,
    truncatedByDepth: truncatedAt.length > 0,
    totalNodes: nodesMap.size,
    totalEdges: edges.length,
    nodes: [...nodesMap.values()],
    edges,
    cycles,
    unresolvedProcs: [...unresolvedSet].sort(),
    sharedTempTables,
    allTablesRead: [...allRead].sort(),
    allTablesWritten: [...allWritten].sort(),
    warnings,
  };
}

function buildTargetMatcher(target, prefix = false) {
  const query = bareProcName(target);
  if (!query) throw new Error("Missing procedure name or prefix for --find-callers.");
  const esc = escapeRegex(query);
  return {
    target,
    query,
    execRe: prefix
      ? new RegExp(`\\b(?:EXEC(?:UTE)?|CALL|PERFORM)\\s+(?:@[a-zA-Z0-9_]+\\s*=\\s*)?(?:[a-zA-Z0-9_."\\[\\]]+\\.)?\\[?(${esc}[a-zA-Z0-9_]*)`, "gi")
      : new RegExp(`\\b(?:EXEC(?:UTE)?|CALL|PERFORM)\\s+(?:@[a-zA-Z0-9_]+\\s*=\\s*)?(?:[a-zA-Z0-9_."\\[\\]]+\\.)?\\[?(${esc})\\]?(?![a-zA-Z0-9_])`, "gi"),
    mentionRe: prefix
      ? new RegExp(`(?<![a-zA-Z0-9_])(${esc}[a-zA-Z0-9_]*)`, "gi")
      : new RegExp(`(?<![a-zA-Z0-9_])(${esc})(?![a-zA-Z0-9_])`, "gi"),
    sqlCallers: [],
    appCallers: [],
    commentedCallers: [],
    matchingVariants: [],
  };
}

function finalizeReverseCallerResult(state, index, prefix) {
  return {
    target: state.target,
    mode: prefix ? "prefix" : "exact",
    repoDir: index.root,
    repoDirs: index.roots,
    scannedSqlFiles: index.sqlFileEntries.length,
    scannedAppFiles: index.appFileEntries.length,
    sqlCallers: state.sqlCallers.sort((a, b) => a.file.localeCompare(b.file)),
    appCallers: state.appCallers.sort((a, b) => a.file.localeCompare(b.file)),
    commentedCallers: state.commentedCallers.sort((a, b) => a.file.localeCompare(b.file)),
    matchingVariants: state.matchingVariants.sort(),
  };
}

function scanReverseCallersSinglePass(targets, index, { prefix = false } = {}) {
  const declRe = /\bCREATE\s+(?:OR\s+REPLACE\s+)?(?:PROC(?:EDURE)?|FUNCTION|PACKAGE(?:\s+BODY)?)\s+/i;
  const dynamicLineRe = /\b(?:EXEC(?:UTE)?\s*\(|sp_executesql\b|EXECUTE\s+IMMEDIATE\b|EXECUTE\s+format\b)/i;
  const states = targets.map((t) => buildTargetMatcher(t, prefix));

  // Read each SQL file exactly once across all targets (O(1) extra memory)
  for (const entry of index.sqlFileEntries) {
    const relPath = entry.displayPath;
    const rawText = readSqlTextWithFallback(entry.absPath);
    const cleanText = stripComments(rawText);
    const rawLines = rawText.split(/\r?\n/);
    const cleanLines = cleanText.split(/\r?\n/);
    const fileStem = bareProcName(basename(entry.absPath, extname(entry.absPath)));
    const baseStem = stripVariantSuffix(fileStem);

    for (const st of states) {
      const isVariant = prefix
        ? fileStem.startsWith(st.query)
        : fileStem !== st.query && (baseStem === stripVariantSuffix(st.query) || fileStem.startsWith(`${st.query}_`) || fileStem.startsWith(`${st.query}-`));
      if (isVariant) st.matchingVariants.push(relPath);

      const directLines = [];
      const dynamicLines = [];
      const refLines = [];
      const commentLines = [];

      for (let i = 0; i < cleanLines.length; i += 1) {
        const l = cleanLines[i];
        const rawLine = rawLines[i] ?? "";
        const isDynamicLine = dynamicLineRe.test(l);
        st.execRe.lastIndex = 0;
        st.mentionRe.lastIndex = 0;
        if (isDynamicLine && st.mentionRe.test(l)) {
          dynamicLines.push(i + 1);
        } else if (st.execRe.test(l)) {
          directLines.push(i + 1);
        } else if (st.mentionRe.test(l) && !declRe.test(l)) {
          if (/['"`]/.test(l)) dynamicLines.push(i + 1);
          else refLines.push(i + 1);
        } else {
          st.mentionRe.lastIndex = 0;
          if (l.trim() !== rawLine.trim() && st.mentionRe.test(rawLine)) {
            commentLines.push(i + 1);
          }
        }
      }

      if (directLines.length > 0 || dynamicLines.length > 0 || refLines.length > 0) {
        st.sqlCallers.push({
          file: relPath,
          directLines: directLines.slice(0, 30),
          dynamicLines: dynamicLines.slice(0, 30),
          referenceLines: refLines.slice(0, 30),
          count: directLines.length + dynamicLines.length + refLines.length,
          kind: directLines.length > 0 ? "direct-exec" : dynamicLines.length > 0 ? "dynamic-sql" : "reference",
        });
      }
      if (commentLines.length > 0) {
        st.commentedCallers.push({ file: relPath, lines: commentLines.slice(0, 20) });
      }
    }
  }

  // Read each app/legacy file exactly once across all targets (O(1) extra memory)
  for (const entry of index.appFileEntries) {
    const relPath = entry.displayPath;
    let text;
    try {
      text = readSqlTextWithFallback(entry.absPath);
    } catch {
      continue;
    }
    const lines = text.split(/\r?\n/);
    for (const st of states) {
      const hitLines = [];
      for (let i = 0; i < lines.length; i += 1) {
        st.mentionRe.lastIndex = 0;
        if (st.mentionRe.test(lines[i])) {
          hitLines.push(i + 1);
          if (hitLines.length >= 30) break;
        }
      }
      if (hitLines.length > 0) {
        st.appCallers.push({ file: relPath, lines: hitLines, count: hitLines.length });
      }
    }
  }

  return states.map((st) => finalizeReverseCallerResult(st, index, prefix));
}

export function findReverseCallers(target, repoDirs, { prefix = false } = {}) {
  const index = indexSqlRepositories(repoDirs);
  return scanReverseCallersSinglePass([target], index, { prefix })[0];
}

export function findReverseCallersBatch(targets, repoDirs, { prefix = false } = {}) {
  const normalized = [...new Set(
    (Array.isArray(targets) ? targets : [targets])
      .flatMap((t) => String(t || "").split(","))
      .map((t) => t.trim())
      .filter(Boolean),
  )];
  if (normalized.length === 0) throw new Error("Missing procedure name(s) or prefix for --find-callers.");
  const index = indexSqlRepositories(repoDirs);
  const results = scanReverseCallersSinglePass(normalized, index, { prefix });
  return {
    targets: normalized,
    mode: prefix ? "prefix" : "exact",
    repoDirs: index.roots,
    scannedSqlFiles: index.sqlFileEntries.length,
    scannedAppFiles: index.appFileEntries.length,
    results,
  };
}

export function formatReverseCallersBatchSummary(batch) {
  const lines = [
    `# Reverse Callers Batch Summary (${batch.targets.length} targets, ${batch.mode})`,
    `- **Repos scanned (${batch.repoDirs.length}):** ${batch.repoDirs.map((r) => `\`${basename(r)}\``).join(", ")}`,
    `- **Files indexed once:** ${batch.scannedSqlFiles} SQL, ${batch.scannedAppFiles} app/legacy`,
  ];
  for (const r of batch.results) {
    lines.push(
      "",
      `## \`${r.target}\``,
      `- **SQL (${r.sqlCallers.length}):** ${r.sqlCallers.slice(0, 20).map((c) => `\`${c.file}\` (${c.kind}, x${c.count})`).join(", ") || "None"}`,
      `- **App/Legacy (${r.appCallers.length}):** ${r.appCallers.slice(0, 20).map((c) => `\`${c.file}\` (x${c.count})`).join(", ") || "None"}`,
      `- **Commented (${r.commentedCallers.length}):** ${r.commentedCallers.slice(0, 10).map((c) => `\`${c.file}\``).join(", ") || "None"}`,
      `- **Variants (${r.matchingVariants.length}):** ${r.matchingVariants.slice(0, 15).map((v) => `\`${v}\``).join(", ") || "None"}`,
    );
  }
  return lines.join("\n");
}

export function formatTraceSummary(report) {
  const lines = [
    `# SQL Trace Summary: \`${report.root}\``,
    `- **Entry file:** \`${report.rootFile}\``,
    `- **Repos scanned (${report.repoDirs.length}):** ${report.repoDirs.map((r) => `\`${basename(r)}\``).join(", ")}`,
    `- **Nodes:** ${report.totalNodes} | **Edges:** ${report.totalEdges} | **Depth:** ${report.depthReached}/${report.maxDepth}${report.truncatedByDepth ? " (TRUNCATED)" : ""}`,
  ];
  if (report.cycles.length > 0) {
    lines.push(`- **Cycles (${report.cycles.length}):**`);
    for (const c of report.cycles) lines.push(`  - \`${c.path.join(" -> ")}\``);
  } else {
    lines.push("- **Cycles:** None detected");
  }
  if (report.unresolvedProcs.length > 0) {
    lines.push(`- **Unresolved / \`UNVERIFIED\` (${report.unresolvedProcs.length}):** ${report.unresolvedProcs.slice(0, 20).map((p) => `\`${p}\``).join(", ")}`);
  }
  if (report.sharedTempTables.length > 0) {
    lines.push(`- **Shared \`#temp\` tables (${report.sharedTempTables.length}):** ${report.sharedTempTables.map((t) => `\`${t.name}\` (${t.procs.join(", ")})`).join("; ")}`);
  }
  lines.push(`- **Tables Written (${report.allTablesWritten.length}):** ${report.allTablesWritten.slice(0, 25).map((t) => `\`${t}\``).join(", ") || "None"}`);
  lines.push(`- **Tables Read (${report.allTablesRead.length}):** ${report.allTablesRead.slice(0, 25).map((t) => `\`${t}\``).join(", ") || "None"}`);

  const hotspots = [...report.nodes]
    .filter((n) => n.status === "RESOLVED")
    .sort((a, b) => (b.lineCount + b.calledCount * 20 + b.externalCalls.length * 100) - (a.lineCount + a.calledCount * 20 + a.externalCalls.length * 100))
    .slice(0, 10);
  if (hotspots.length > 0) {
    lines.push("## Top Hotspots");
    for (const h of hotspots) {
      const ext = h.externalCalls.length > 0 ? `, ext=[${h.externalCalls.join(",")}]` : "";
      lines.push(`- \`${h.name}\` (\`${h.file}\`, depth=${h.depth}, lines=${h.lineCount}, calls=${h.calledCount}, tx=${h.counts.transactions}${ext})`);
    }
  }
  if (report.warnings.length > 0) {
    lines.push("## Warnings");
    for (const w of report.warnings) lines.push(`- ${w}`);
  }
  return lines.join("\n");
}

export function formatReverseCallersSummary(report) {
  const lines = [
    `# Reverse Callers Summary: \`${report.target}\` (${report.mode})`,
    `- **Repos scanned (${report.repoDirs.length}):** ${report.repoDirs.map((r) => `\`${basename(r)}\``).join(", ")}`,
    `- **Files scanned:** ${report.scannedSqlFiles} SQL, ${report.scannedAppFiles} app/legacy`,
    `- **SQL callers (${report.sqlCallers.length}):** ${report.sqlCallers.slice(0, 25).map((c) => `\`${c.file}\` (${c.kind}, x${c.count})`).join(", ") || "None"}`,
    `- **App/Legacy callers (${report.appCallers.length}):** ${report.appCallers.slice(0, 25).map((c) => `\`${c.file}\` (x${c.count})`).join(", ") || "None"}`,
    `- **Commented-out SQL mentions (${report.commentedCallers.length}):** ${report.commentedCallers.slice(0, 15).map((c) => `\`${c.file}\``).join(", ") || "None"}`,
    `- **Matching variants (${report.matchingVariants.length}):** ${report.matchingVariants.slice(0, 20).map((v) => `\`${v}\``).join(", ") || "None"}`,
  ];
  return lines.join("\n");
}

function getFlag(args, flag) {
  const idx = args.indexOf(flag);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : null;
}

function getAllFlags(args, flag) {
  const out = [];
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === flag && args[i + 1]) {
      out.push(args[i + 1]);
      i += 1;
    }
  }
  return out;
}

function main(argv = process.argv.slice(2)) {
  const findCallersTargets = [...new Set(
    getAllFlags(argv, "--find-callers")
      .flatMap((t) => t.split(","))
      .map((t) => t.trim())
      .filter(Boolean),
  )];
  const repoDirs = getAllFlags(argv, "--repo");
  const traceMode = argv.includes("--trace");
  const prefixMode = argv.includes("--prefix");
  const summaryMode = argv.includes("--summary") || getFlag(argv, "--format") === "md";
  const maxDepthRaw = getFlag(argv, "--max-depth");
  const maxDepth = maxDepthRaw ? Math.max(1, Number.parseInt(maxDepthRaw, 10) || 12) : 12;

  if (findCallersTargets.length > 0) {
    if (repoDirs.length === 0) {
      console.error("Usage: node scripts/analyze-sql-proc.mjs --find-callers <proc-or-prefix[,p2...]> --repo <dir> [--repo <dir2>...] [--prefix] [--summary] [--json]");
      process.exit(1);
    }
    if (findCallersTargets.length === 1) {
      const report = findReverseCallers(findCallersTargets[0], repoDirs, { prefix: prefixMode });
      console.log(summaryMode ? formatReverseCallersSummary(report) : JSON.stringify(report, null, 2));
    } else {
      const batch = findReverseCallersBatch(findCallersTargets, repoDirs, { prefix: prefixMode });
      console.log(summaryMode ? formatReverseCallersBatchSummary(batch) : JSON.stringify(batch, null, 2));
    }
    return;
  }

  let target = null;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--repo" || argv[i] === "--find-callers" || argv[i] === "--max-depth" || argv[i] === "--format") {
      i += 1;
      continue;
    }
    if (!argv[i].startsWith("-")) {
      target = argv[i];
      break;
    }
  }
  if (!target) {
    console.error("Usage: node scripts/analyze-sql-proc.mjs <file.sql> [--repo <dir>... --trace [--max-depth 12] [--summary]] [--json]");
    process.exit(1);
  }
  const abs = resolve(target);
  if (!existsSync(abs)) {
    console.error(`SQL file not found: ${abs}`);
    process.exit(1);
  }
  if (traceMode) {
    const traceRepos = repoDirs.length > 0 ? repoDirs : [dirname(abs)];
    const report = traceProcTree(abs, traceRepos, { maxDepth });
    console.log(summaryMode ? formatTraceSummary(report) : JSON.stringify(report, null, 2));
    return;
  }
  const sqlText = readSqlTextWithFallback(abs);
  const report = analyzeSqlProc(sqlText, abs);
  console.log(JSON.stringify(report, null, 2));
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  const entry = resolve(process.argv[1]);
  const self = fileURLToPath(import.meta.url);
  return process.platform === "win32" ? entry.toLowerCase() === self.toLowerCase() : entry === self;
})();
if (isMain) main();
