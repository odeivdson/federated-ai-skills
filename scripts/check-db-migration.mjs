#!/usr/bin/env node
/**
 * Zero-dependency database migration safety scanner.
 *
 * Scans SQL, EF Core (.cs), TypeORM/Prisma (.ts/.js) migration files for lock hazards,
 * destructive DDL, missing rollback/Down methods, and unsafe bulk UPDATE/DELETE statements.
 *
 * Usage:
 *   node scripts/check-db-migration.mjs <file-or-dir...> [--json] [--summary]
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const MIGRATION_EXTS = new Set([".sql", ".cs", ".ts", ".js", ".mjs"]);
const IGNORE_DIRS = new Set(["node_modules", ".git", "bin", "obj", "dist", "coverage"]);

const RULES = [
  { id: "drop-table", severity: "HIGH", re: /\bDROP\s+TABLE\b/i, msg: "Destructive DROP TABLE detected (verify expand-contract phase & backup)." },
  { id: "drop-column", severity: "HIGH", re: /\bDROP\s+COLUMN\b/i, msg: "Destructive DROP COLUMN detected (ensure old app versions no longer read it)." },
  { id: "truncate-table", severity: "HIGH", re: /\bTRUNCATE\s+TABLE\b/i, msg: "Destructive TRUNCATE TABLE detected." },
  { id: "lock-table", severity: "HIGH", re: /\bLOCK\s+TABLES?\b/i, msg: "Explicit table lock detected (risk of blocking production traffic)." },
  { id: "not-null-no-default", severity: "HIGH", re: /\bALTER\s+TABLE\b[\s\S]{0,120}\bSET\s+NOT\s+NULL\b/i, msg: "ALTER ... SET NOT NULL may lock and fail if NULL rows exist." },
  { id: "index-without-concurrently", severity: "MEDIUM", re: /\bCREATE\s+(?:UNIQUE\s+)?INDEX\s+(?!CONCURRENTLY\b)/i, msg: "CREATE INDEX without CONCURRENTLY may block writes on large tables (PostgreSQL)." },
  { id: "ef-drop-table", severity: "HIGH", re: /\.DropTable\s*\(/, msg: "EF Core DropTable detected." },
  { id: "ef-drop-column", severity: "HIGH", re: /\.DropColumn\s*\(/, msg: "EF Core DropColumn detected." },
  { id: "ef-add-column-nullable-false", severity: "MEDIUM", re: /\.AddColumn\b[\s\S]{0,200}nullable\s*:\s*false(?![\s\S]{0,120}defaultValue)/i, msg: "EF Core non-nullable AddColumn without visible defaultValue." },
];

export function scanMigrationContent(content, filePath = "migration.sql") {
  const findings = [];
  const lines = String(content || "").split(/\r?\n/);

  for (const rule of RULES) {
    if (rule.re.test(content)) {
      const lineIdx = lines.findIndex((l) => {
        const firstLineRe = new RegExp(rule.re.source.split("\\b")[0] ? rule.re.source : rule.re.source, rule.re.flags);
        return firstLineRe.test(l);
      });
      findings.push({
        file: filePath,
        line: lineIdx >= 0 ? lineIdx + 1 : 1,
        severity: rule.severity,
        rule: rule.id,
        message: rule.msg,
      });
    }
  }

  // Detect UPDATE / DELETE without WHERE in SQL statements
  if (extname(filePath).toLowerCase() === ".sql") {
    const statements = String(content || "").split(";");
    for (const stmt of statements) {
      const clean = stmt.replace(/--.*$/gm, "").trim();
      if (/^(?:UPDATE|DELETE\s+FROM)\s+\S+/i.test(clean) && !/\bWHERE\b/i.test(clean)) {
        findings.push({
          file: filePath,
          line: 1,
          severity: "HIGH",
          rule: "bulk-mutation-no-where",
          message: "SQL UPDATE/DELETE without WHERE clause detected.",
        });
      }
    }
  }

  // Check rollback / Down() presence for EF Core / TypeORM migrations
  const ext = extname(filePath).toLowerCase();
  if (ext === ".cs" && /:\s*Migration\b/.test(content) && !/\bprotected\s+override\s+void\s+Down\s*\(/.test(content)) {
    findings.push({ file: filePath, line: 1, severity: "MEDIUM", rule: "missing-down", message: "EF Core migration missing Down() rollback method." });
  }
  if ((ext === ".ts" || ext === ".js") && /\basync\s+up\s*\(/.test(content) && !/\basync\s+down\s*\(/.test(content)) {
    findings.push({ file: filePath, line: 1, severity: "MEDIUM", rule: "missing-down", message: "Migration missing down() rollback method." });
  }

  return findings;
}

function collectFiles(target, out = []) {
  if (!existsSync(target)) return out;
  const st = statSync(target);
  if (st.isFile()) {
    if (MIGRATION_EXTS.has(extname(target).toLowerCase())) out.push(target);
    return out;
  }
  for (const entry of readdirSync(target, { withFileTypes: true })) {
    if (IGNORE_DIRS.has(entry.name)) continue;
    const full = join(target, entry.name);
    if (entry.isDirectory()) collectFiles(full, out);
    else if (MIGRATION_EXTS.has(extname(entry.name).toLowerCase())) out.push(full);
  }
  return out;
}

export function checkDbMigrations(targets) {
  const files = [];
  for (const t of targets) collectFiles(resolve(t), files);
  const findings = [];
  for (const f of files) {
    findings.push(...scanMigrationContent(readFileSync(f, "utf8"), f));
  }
  const highCount = findings.filter((f) => f.severity === "HIGH").length;
  const mediumCount = findings.filter((f) => f.severity === "MEDIUM").length;
  return {
    ok: highCount === 0,
    filesScanned: files.length,
    highCount,
    mediumCount,
    findings,
  };
}

function formatSummary(res) {
  const lines = [
    `# DB Migration Safety Check — ${res.ok ? "PASS (with warnings)" : "REVIEW REQUIRED"}`,
    `- **Files scanned:** ${res.filesScanned} | **HIGH:** ${res.highCount} | **MEDIUM:** ${res.mediumCount}`,
  ];
  if (res.findings.length === 0) {
    lines.push("- No lock/destructive hazards detected.");
    return lines.join("\n");
  }
  lines.push("", "| Severity | Rule | Location | Message |", "| :--- | :--- | :--- | :--- |");
  for (const f of res.findings.slice(0, 60)) {
    lines.push(`| ${f.severity} | \`${f.rule}\` | \`${f.file}:${f.line}\` | ${f.message} |`);
  }
  return lines.join("\n");
}

function main(argv = process.argv.slice(2)) {
  const asJson = argv.includes("--json");
  const targets = argv.filter((a) => !a.startsWith("--"));
  if (targets.length === 0) {
    console.error("Usage: node scripts/check-db-migration.mjs <file-or-dir...> [--json] [--summary]");
    process.exit(1);
  }
  const res = checkDbMigrations(targets);
  console.log(asJson ? JSON.stringify(res, null, 2) : formatSummary(res));
  process.exit(res.ok ? 0 : 1);
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  const self = resolve(fileURLToPath(import.meta.url));
  const arg = resolve(process.argv[1]);
  return process.platform === "win32" ? self.toLowerCase() === arg.toLowerCase() : self === arg;
})();
if (isMain) main();
