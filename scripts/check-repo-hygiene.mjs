#!/usr/bin/env node
/**
 * Reusable zero-dependency repository hygiene checker for target repositories.
 * Checks:
 *   1. Mixed encodings (UTF-8 BOM / non-UTF-8 bytes)
 *   2. Hardcoded secret/token patterns
 *   3. Coverage/static-analysis suppressions & obvious theater tests
 *   4. Non-UTC date / implicit culture smells in source files
 *
 * Usage:
 *   node scripts/check-repo-hygiene.mjs [targetDir] [--json]
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const IGNORE_DIRS = new Set([".git", "node_modules", "dist", "bin", "obj", "coverage", ".venv", "__pycache__"]);
const TEXT_EXTS = new Set([".cs", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".py", ".java", ".go", ".json", ".yaml", ".yml"]);
const TEST_FILE_RE = /(?:\.test\.|\.spec\.|Tests?\.cs$|_test\.go$|test_.*\.py$)/i;

const SECRET_PATTERNS = [
  { name: "AWS Access Key", re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: "Private Key Block", re: /-----BEGIN (?:RSA |EC |OPENSSH |)PRIVATE KEY-----/ },
  { name: "GitHub Token", re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36}\b/ },
];

const SUPPRESSION_PATTERNS = [
  { name: "ExcludeFromCodeCoverage", re: /\[ExcludeFromCodeCoverage\]/ },
  { name: "istanbul/c8 ignore", re: /\/\*\s*(?:istanbul|c8)\s+ignore\b/ },
  { name: "pragma: no cover", re: /#\s*pragma:\s*no\s+cover\b/ },
  { name: "NOSONAR", re: /\bNOSONAR\b/ },
];

const THEATER_PATTERNS = [
  { name: "Tautological Assert.True(true)", re: /\bAssert\.True\(\s*true\s*\)/ },
  { name: "Tautological expect(true).toBe(true)", re: /\bexpect\(\s*true\s*\)\.toBe\(\s*true\s*\)/ },
];

const PORTABILITY_PATTERNS = [
  { name: "Local DateTime.Now", re: /\bDateTime\.Now\b/ },
];

function walkFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (IGNORE_DIRS.has(entry.name)) continue;
      walkFiles(join(dir, entry.name), out);
    } else if (entry.isFile() && TEXT_EXTS.has(extname(entry.name))) {
      out.push(join(dir, entry.name));
    }
  }
  return out;
}

export function scanBuffer(buf, relPath) {
  const findings = [];
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    findings.push({ severity: "WARN", category: "encoding", file: relPath, line: 1, message: "UTF-8 BOM detected (normalize to UTF-8 without BOM)." });
  }
  const text = buf.toString("utf8");
  if (text.includes("\uFFFD")) {
    findings.push({ severity: "WARN", category: "encoding", file: relPath, line: 1, message: "Invalid UTF-8 byte sequence detected." });
  }

  const lines = text.split(/\r?\n/);
  const isTest = TEST_FILE_RE.test(relPath);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const lineNo = i + 1;

    for (const p of SECRET_PATTERNS) {
      if (p.re.test(line)) {
        findings.push({ severity: "ERROR", category: "secret", file: relPath, line: lineNo, message: `Potential hardcoded secret: ${p.name}` });
      }
    }
    for (const p of SUPPRESSION_PATTERNS) {
      if (p.re.test(line)) {
        findings.push({ severity: "WARN", category: "suppression", file: relPath, line: lineNo, message: `Coverage/quality suppression detected: ${p.name}` });
      }
    }
    if (isTest) {
      for (const p of THEATER_PATTERNS) {
        if (p.re.test(line)) {
          findings.push({ severity: "ERROR", category: "theater-test", file: relPath, line: lineNo, message: `Theater test pattern detected: ${p.name}` });
        }
      }
    } else {
      for (const p of PORTABILITY_PATTERNS) {
        if (p.re.test(line)) {
          findings.push({ severity: "WARN", category: "utc-portability", file: relPath, line: lineNo, message: `Non-UTC clock usage detected: ${p.name} (prefer DateTime.UtcNow / DateTimeOffset.UtcNow)` });
        }
      }
    }
  }

  return findings;
}

export function scanRepository(targetDir) {
  const root = resolve(targetDir);
  if (!existsSync(root)) throw new Error(`Target directory not found: ${root}`);
  const files = walkFiles(root);
  const findings = [];
  for (const file of files) {
    findings.push(...scanBuffer(readFileSync(file), relative(root, file).replaceAll("\\", "/")));
  }
  return {
    root,
    filesScanned: files.length,
    errors: findings.filter((f) => f.severity === "ERROR").length,
    warnings: findings.filter((f) => f.severity === "WARN").length,
    findings,
  };
}

function main(argv = process.argv.slice(2)) {
  const jsonMode = argv.includes("--json");
  const target = argv.find((a) => !a.startsWith("-")) ?? ".";
  const report = scanRepository(target);
  if (jsonMode) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`HYGIENE CHECK (${report.filesScanned} files): errors=${report.errors} warnings=${report.warnings}`);
    for (const f of report.findings) {
      console.log(`${f.severity} [${f.category}] ${f.file}:${f.line} — ${f.message}`);
    }
  }
  if (report.errors > 0) process.exit(1);
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main();
