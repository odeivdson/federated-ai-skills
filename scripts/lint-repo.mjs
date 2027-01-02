#!/usr/bin/env node
/**
 * Zero-external-dependency repository linter (Node.js stdlib + existing mcps TypeScript).
 *
 * Checks:
 * 1. `node --check` syntax validation on all `scripts/*.mjs` and `mcps/scripts/*.mjs`
 * 2. File encoding & BOM consistency (UTF-8 without BOM; flags UTF-8-BOM, UTF-16 BOM, and ANSI/non-UTF-8 bytes)
 * 3. AST checks via TypeScript (when `mcps/node_modules/typescript` is installed):
 *    - `eqeqeq` (`===`/`!==`, allowing `== null` / `!= null`)
 *    - `no-console` (stdout methods blocked in `mcps/packages/mcp-<name>/src/` stdio servers)
 */

import { execFile } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { collectFiles as collectFilesShared, debugFailOpen } from "./shared-utils.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(__dirname, "..");

const LINT_IGNORE_DIRS = new Set(["node_modules", "dist", ".git"]);
const collectFiles = (dir, ext) => collectFilesShared(dir, (_p, name) => name.endsWith(ext), { ignoreDirs: LINT_IGNORE_DIRS });

const UTF8_DECODER = new TextDecoder("utf-8", { fatal: true });

export function checkFileEncodings(files, root = ROOT, decodedCache = null) {
  const errors = [];
  for (const filePath of files) {
    const rel = relative(root, filePath).replaceAll("\\", "/");
    const buf = readFileSync(filePath);
    if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
      errors.push(`encoding: UTF-8 BOM detected in ${rel}; normalize to UTF-8 without BOM.`);
      continue;
    }
    if (buf.length >= 2 && ((buf[0] === 0xff && buf[1] === 0xfe) || (buf[0] === 0xfe && buf[1] === 0xff))) {
      errors.push(`encoding: UTF-16 BOM detected in ${rel}; normalize to UTF-8 without BOM.`);
      continue;
    }
    try {
      const text = UTF8_DECODER.decode(buf);
      if (decodedCache) decodedCache.set(filePath, text);
    } catch (err) {
      debugFailOpen("lint-repo:catch1", err);
      errors.push(`encoding: non-UTF-8 (e.g. ANSI/Windows-1252) bytes detected in ${rel}; convert to UTF-8 without BOM.`);
    }
  }
  return errors;
}

async function checkMjsSyntax(files, concurrency = 8) {
  const results = new Array(files.length);
  let nextIdx = 0;

  async function worker() {
    while (nextIdx < files.length) {
      const idx = nextIdx++;
      const file = files[idx];
      await new Promise((res) => {
        execFile(process.execPath, ["--check", file], { stdio: ["ignore", "ignore", "pipe"] }, (err, _stdout, stderr) => {
          if (err) {
            const msg = stderr ? String(stderr).trim() : String(err);
            results[idx] = `Syntax error in ${relative(ROOT, file).replaceAll("\\", "/")}: ${msg}`;
          }
          res();
        });
      });
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, files.length) }, () => worker());
  await Promise.all(workers);
  return results.filter(Boolean);
}

function isNullLiteral(ts, node) {
  return node.kind === ts.SyntaxKind.NullKeyword;
}

function checkAstRules(ts, filePath, root = ROOT, preDecoded = undefined) {
  const errors = [];
  const rel = relative(root, filePath).replaceAll("\\", "/");
  const isMcpRuntime = /^mcps\/packages\/mcp-[^/]+\/src\//.test(rel) && !rel.endsWith(".test.ts");
  const content = preDecoded !== undefined ? preDecoded : readFileSync(filePath, "utf8");
  const kind = filePath.endsWith(".ts") ? ts.ScriptKind.TS : ts.ScriptKind.JS;
  const sf = ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true, kind);

  const blockedConsoleMethods = new Set([
    "log",
    "info",
    "debug",
    "dir",
    "dirxml",
    "trace",
    "table",
    "count",
    "countReset",
    "time",
    "timeEnd",
    "timeLog",
    "group",
    "groupCollapsed",
    "groupEnd",
  ]);

  function visit(node) {
    if (
      ts.isBinaryExpression(node) &&
      (node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsToken ||
        node.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsToken)
    ) {
      if (!isNullLiteral(ts, node.left) && !isNullLiteral(ts, node.right)) {
        const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
        errors.push(`eqeqeq: use '===' / '!==' in ${rel}:${line + 1}`);
      }
    }

    if (
      isMcpRuntime &&
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === "console" &&
      blockedConsoleMethods.has(node.expression.name.text)
    ) {
      const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
      errors.push(
        `no-console: 'console.${node.expression.name.text}' is forbidden in stdio MCP server (${rel}:${line + 1}); use stderr or shared logger.`,
      );
    }

    ts.forEachChild(node, visit);
  }

  visit(sf);
  return errors;
}

export const TOKEN_BUDGET_LIMITS = Object.freeze({
  maxCatalogSummaryChars: 220,
  maxPromptDocLines: 240,
});

export function checkTokenBudgets(root = ROOT, limits = TOKEN_BUDGET_LIMITS) {
  const warnings = [];
  const catalogPath = resolve(root, "catalog.json");
  if (existsSync(catalogPath)) {
    try {
      const catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
      for (const group of ["skills", "agents"]) {
        for (const item of catalog[group] ?? []) {
          const summary = String(item?.summary ?? "");
          if (summary.length > limits.maxCatalogSummaryChars) {
            warnings.push(
              `token-budget: catalog.json ${group}[${item.name}].summary is ${summary.length} chars (recommended <= ${limits.maxCatalogSummaryChars}).`,
            );
          }
        }
      }
    } catch (err) {
      debugFailOpen("lint-repo:catch2", err);
      // Syntax/schema errors are handled by validate-repo.mjs
    }
  }

  const promptDocs = [
    ...collectFiles(resolve(root, "skills"), "SKILL.md"),
    ...collectFiles(resolve(root, "agents"), ".md"),
  ];
  for (const filePath of promptDocs) {
    const lineCount = readFileSync(filePath, "utf8").split(/\r?\n/).length;
    if (lineCount > limits.maxPromptDocLines) {
      const rel = relative(root, filePath).replaceAll("\\", "/");
      warnings.push(
        `token-budget: ${rel} has ${lineCount} lines (recommended <= ${limits.maxPromptDocLines}; move details to references/templates).`,
      );
    }
  }

  return warnings;
}

export function checkScriptSizeBudgets(mjsFiles, root = ROOT, maxLines = 800, decodedCache = null) {
  const warnings = [];
  for (const filePath of mjsFiles) {
    const rel = relative(root, filePath).replaceAll("\\", "/");
    if (!rel.startsWith("scripts/") || rel.endsWith(".test.mjs") || rel.includes("fixtures")) continue;
    const text = decodedCache?.has(filePath) ? decodedCache.get(filePath) : readFileSync(filePath, "utf8");
    const lineCount = text.split(/\r?\n/).length;
    if (lineCount > maxLines) {
      warnings.push(
        `script-size: ${rel} has ${lineCount} lines (recommended <= ${maxLines}; consider extracting a focused helper module).`,
      );
    }
  }
  return warnings;
}

export async function lintRepo(root = ROOT) {
  const mjsFiles = [
    ...collectFiles(resolve(root, "scripts"), ".mjs"),
    ...collectFiles(resolve(root, "mcps", "scripts"), ".mjs"),
  ];
  const tsFiles = collectFiles(resolve(root, "mcps", "packages"), ".ts");
  const mdFiles = [
    ...collectFiles(resolve(root, "skills"), ".md"),
    ...collectFiles(resolve(root, "agents"), ".md"),
    ...collectFiles(resolve(root, "templates"), ".md"),
    ...collectFiles(resolve(root, "docs"), ".md"),
    ...collectFiles(resolve(root, "examples"), ".md"),
    ...collectFiles(resolve(root, "mcps"), ".md"),
    ...["README.md", "CONTRIBUTING.md"].map((f) => resolve(root, f)).filter((p) => existsSync(p)),
  ];
  const decodedCache = new Map();
  const errors = [
    ...(await checkMjsSyntax(mjsFiles)),
    ...checkFileEncodings([...mjsFiles, ...tsFiles, ...mdFiles], root, decodedCache),
  ];

  const tsEntry = resolve(root, "mcps", "node_modules", "typescript", "lib", "typescript.js");
  if (existsSync(tsEntry)) {
    const tsMod = await import(pathToFileURL(tsEntry).href);
    const ts = tsMod.default ?? tsMod;
    for (const file of [...mjsFiles, ...tsFiles]) {
      errors.push(...checkAstRules(ts, file, root, decodedCache.get(file)));
    }
  }

  const warnings = [
    ...checkTokenBudgets(root),
    ...checkScriptSizeBudgets(mjsFiles, root, 800, decodedCache),
  ];
  return { errors, warnings, checkedFiles: mjsFiles.length };
}

async function main(argv = process.argv.slice(2)) {
  const start = Date.now();
  const asJson = argv.includes("--json");
  const { errors, warnings, checkedFiles } = await lintRepo(ROOT);
  const exitCode = errors.length > 0 ? 1 : 0;
  if (asJson) {
    console.log(JSON.stringify({ ok: exitCode === 0, warnings, errors, durationMs: Date.now() - start, exitCode, checkedFiles }, null, 2));
    process.exit(exitCode);
  }
  if (warnings.length > 0) {
    console.warn(`LINT WARNINGS (${warnings.length}):`);
    for (const warn of warnings) {
      console.warn(`  - ${warn}`);
    }
  }
  if (errors.length > 0) {
    console.error("LINT FAILED:");
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }
  console.log(`LINT PASSED: ${checkedFiles} .mjs file(s) and mcps TypeScript packages verified (0 errors, ${warnings.length} warning(s)).`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.slice(2).some((a) => a === "--help" || a === "-h")) { console.log("Usage: node scripts/lint-repo.mjs [options]"); process.exit(0); }
  main();
}
