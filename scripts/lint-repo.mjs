#!/usr/bin/env node
/**
 * Zero-external-dependency repository linter (Node.js stdlib + existing mcps TypeScript).
 *
 * Checks:
 * 1. `node --check` syntax validation on all `scripts/*.mjs` and `mcps/scripts/*.mjs`
 * 2. File encoding & BOM consistency (UTF-8 without BOM; flags UTF-8-BOM, UTF-16 BOM, and ANSI/non-UTF-8 bytes)
 * 3. AST checks via TypeScript (when `mcps/node_modules/typescript` is installed):
 *    - `eqeqeq` (`===`/`!==`, allowing `== null` / `!= null`)
 *    - `no-console` (`console.log`/`info`/`debug` blocked in `mcps/packages/mcp-<name>/src/` stdio servers)
 *    - `noUnusedLocals` and `noUnusedParameters` across `mcps/packages/<pkg>/tsconfig.json`
 */

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(__dirname, "..");

function collectFiles(dir, ext, results = []) {
  if (!existsSync(dir)) return results;
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "dist" || entry === ".git") continue;
    const full = resolve(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      collectFiles(full, ext, results);
    } else if (full.endsWith(ext)) {
      results.push(full);
    }
  }
  return results;
}

const UTF8_DECODER = new TextDecoder("utf-8", { fatal: true });

export function checkFileEncodings(files, root = ROOT) {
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
      UTF8_DECODER.decode(buf);
    } catch {
      errors.push(`encoding: non-UTF-8 (e.g. ANSI/Windows-1252) bytes detected in ${rel}; convert to UTF-8 without BOM.`);
    }
  }
  return errors;
}

function checkMjsSyntax(files) {
  const errors = [];
  for (const file of files) {
    try {
      execFileSync(process.execPath, ["--check", file], { stdio: ["ignore", "ignore", "pipe"] });
    } catch (err) {
      const stderr = err?.stderr ? String(err.stderr).trim() : String(err);
      errors.push(`Syntax error in ${relative(ROOT, file).replaceAll("\\", "/")}: ${stderr}`);
    }
  }
  return errors;
}

function isNullLiteral(ts, node) {
  return node.kind === ts.SyntaxKind.NullKeyword;
}

function checkAstRules(ts, filePath, root = ROOT) {
  const errors = [];
  const rel = relative(root, filePath).replaceAll("\\", "/");
  const isMcpRuntime = /^mcps\/packages\/mcp-[^/]+\/src\//.test(rel) && !rel.endsWith(".test.ts");
  const content = readFileSync(filePath, "utf8");
  const kind = filePath.endsWith(".ts") ? ts.ScriptKind.TS : ts.ScriptKind.JS;
  const sf = ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true, kind);

  const blockedConsoleMethods = new Set(["log", "info", "debug", "dir", "trace"]);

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

function checkUnusedDiagnostics(ts, root = ROOT) {
  const errors = [];
  const packagesDir = resolve(root, "mcps", "packages");
  if (!existsSync(packagesDir)) return errors;

  for (const pkg of readdirSync(packagesDir)) {
    const tsconfigPath = resolve(packagesDir, pkg, "tsconfig.json");
    if (!existsSync(tsconfigPath)) continue;

    const configFile = ts.readConfigFile(tsconfigPath, (p) => readFileSync(p, "utf8"));
    if (configFile.error) {
      errors.push(`Failed to read ${relative(root, tsconfigPath)}: ${ts.flattenDiagnosticMessageText(configFile.error.messageText, "\n")}`);
      continue;
    }

    const parsed = ts.parseJsonConfigFileContent(configFile.config, ts.sys, dirname(tsconfigPath), {
      noEmit: true,
      noUnusedLocals: true,
      noUnusedParameters: true,
    });

    const program = ts.createProgram(parsed.fileNames, parsed.options);
    const diagnostics = ts.getPreEmitDiagnostics(program);
    for (const d of diagnostics) {
      if (d.code !== 6133 && d.code !== 6192 && d.code !== 6196) continue; // unused local/import/param
      const msg = ts.flattenDiagnosticMessageText(d.messageText, " ");
      if (d.file && d.start !== undefined) {
        const { line } = d.file.getLineAndCharacterOfPosition(d.start);
        const rel = relative(root, d.file.fileName).replaceAll("\\", "/");
        errors.push(`unused: ${rel}:${line + 1} — ${msg}`);
      } else {
        errors.push(`unused: ${msg}`);
      }
    }
  }

  return errors;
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
  ];
  const errors = [
    ...checkMjsSyntax(mjsFiles),
    ...checkFileEncodings([...mjsFiles, ...tsFiles, ...mdFiles], root),
  ];

  const tsEntry = resolve(root, "mcps", "node_modules", "typescript", "lib", "typescript.js");
  if (existsSync(tsEntry)) {
    const tsMod = await import(pathToFileURL(tsEntry).href);
    const ts = tsMod.default ?? tsMod;
    for (const file of [...mjsFiles, ...tsFiles]) {
      errors.push(...checkAstRules(ts, file, root));
    }
    errors.push(...checkUnusedDiagnostics(ts, root));
  }

  return { errors, checkedFiles: mjsFiles.length };
}

async function main() {
  const { errors, checkedFiles } = await lintRepo(ROOT);
  if (errors.length > 0) {
    console.error("LINT FAILED:");
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }
  console.log(`LINT PASSED: ${checkedFiles} .mjs file(s) and mcps TypeScript packages verified (0 errors).`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
