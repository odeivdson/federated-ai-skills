#!/usr/bin/env node
/**
 * Reusable zero-dependency repository hygiene checker for target repositories.
 * Checks:
 *   1. Mixed encodings (UTF-8 BOM / invalid UTF-8 byte sequences U+FFFD)
 *   2. Hardcoded secret/token patterns
 *   3. Coverage/static-analysis suppressions (context-aware for .NET boilerplate) & theater tests
 *   4. Non-UTC date / implicit culture smells & debug leftovers in source files
 *
 * Usage:
 *   node scripts/check-repo-hygiene.mjs [targetDir] [--diff] [--base <ref>] [--strict-coverage] [--json]
 */

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { debugFailOpen } from "./shared-utils.mjs";

const IGNORE_DIRS = new Set([".git", "node_modules", "dist", "bin", "obj", "coverage", ".venv", "__pycache__"]);
const TEXT_EXTS = new Set([".cs", ".vb", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".py", ".java", ".go", ".json", ".yaml", ".yml"]);
const TEST_FILE_RE = /(?:\.test\.|\.spec\.|Tests?\.cs$|_test\.go$|test_.*\.py$)/i;
const EXEMPT_COVERAGE_PATH_RE =
  /(?:^|\/)(?:Program|Startup)\.cs$|(?:^|\/)(?:DTOs?|Models?|Entities|Contracts?|Migrations?|Generated|DependencyInjection|Extensions?|Repositories|Configurations?|Settings|Options)\/|(?:Dto|Request|Response|Entity|Model|Options|Settings|Configuration|DependencyInjection)\.cs$/i;
const SAFE_GIT_REF_RE = /^[A-Za-z0-9._/@^~-]+$/;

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

const SLOW_TEST_PATTERNS = [
  { name: "Thread.Sleep()", re: /\bThread\.Sleep\s*\(/, matchExt: (ext) => ext === ".cs" || ext === ".vb" },
  { name: "Task.Delay()", re: /\bTask\.Delay\s*\(/, matchExt: (ext) => ext === ".cs" || ext === ".vb" },
  { name: "DisableParallelization = true", re: /\bDisableParallelization\s*=\s*true\b/, matchExt: (ext) => ext === ".cs" || ext === ".vb" },
  { name: "[NonParallelizable]", re: /\[\s*NonParallelizable\s*\]/, matchExt: (ext) => ext === ".cs" || ext === ".vb" },
  { name: "setTimeout()", re: /\bsetTimeout\s*\(/, matchExt: (ext) => JS_EXTS.has(ext) },
];

const PORTABILITY_PATTERNS = [
  { name: "Local DateTime.Now", re: /\bDateTime\.Now\b/ },
];

const CLI_SCRIPT_RE = /(?:^|\/)(?:scripts|examples|templates|fixtures)\//i;
const JS_EXTS = new Set([".js", ".jsx", ".mjs", ".ts", ".tsx"]);
const DEBUG_LEFTOVER_PATTERNS = [
  { name: "console.log()", re: /\bconsole\.log\s*\(/, matchExt: (ext) => JS_EXTS.has(ext) },
  { name: "debugger statement", re: /^\s*debugger\s*;?\s*$/, matchExt: (ext) => JS_EXTS.has(ext) },
  { name: "Console.WriteLine()/Write()", re: /\bConsole\.Write(?:Line)?\s*\(/, matchExt: (ext) => ext === ".cs" || ext === ".vb" },
  { name: "Debug.WriteLine()", re: /\bDebug\.WriteLine\s*\(/, matchExt: (ext) => ext === ".cs" || ext === ".vb" },
  { name: "Debugger.Break()", re: /\bDebugger\.Break\s*\(/, matchExt: (ext) => ext === ".cs" || ext === ".vb" },
  { name: "breakpoint()", re: /\bbreakpoint\s*\(/, matchExt: (ext) => ext === ".py" },
  { name: "System.out.print", re: /\bSystem\.out\.print(?:ln|f)?\s*\(/, matchExt: (ext) => ext === ".java" },
  { name: "fmt.Print", re: /\bfmt\.Print(?:ln|f)?\s*\(/, matchExt: (ext) => ext === ".go" },
];

function walkFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (IGNORE_DIRS.has(entry.name)) continue;
      walkFiles(join(dir, entry.name), out);
    } else if (entry.isFile() && TEXT_EXTS.has(extname(entry.name).toLowerCase())) {
      out.push(join(dir, entry.name));
    }
  }
  return out;
}

export function isCoverageExemptPath(relPath) {
  const normalized = String(relPath ?? "").replaceAll("\\", "/");
  return TEST_FILE_RE.test(normalized) || EXEMPT_COVERAGE_PATH_RE.test(normalized);
}

export function getDiffFiles(root, baseRef = null) {
  if (baseRef !== null && (!SAFE_GIT_REF_RE.test(baseRef) || baseRef.startsWith("-"))) {
    throw new Error(`Invalid --base ref: ${baseRef}`);
  }
  const relSet = new Set();
  const collectLines = (args) => {
    const out = execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    for (const line of out.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed) relSet.add(trimmed);
    }
  };
  if (baseRef) {
    collectLines(["diff", "--name-only", "--diff-filter=ACMR", `${baseRef}...HEAD`]);
  }
  collectLines(["diff", "--name-only", "--diff-filter=ACMR"]);
  collectLines(["diff", "--cached", "--name-only", "--diff-filter=ACMR"]);
  collectLines(["ls-files", "--others", "--exclude-standard"]);

  const out = [];
  for (const rel of relSet) {
    const abs = resolve(root, rel);
    if (!existsSync(abs)) continue;
    try {
      if (!statSync(abs).isFile()) continue;
    } catch (err) {
      debugFailOpen("check-repo-hygiene:catch1", err);
      continue;
    }
    if (TEXT_EXTS.has(extname(basename(abs)).toLowerCase())) {
      out.push(abs);
    }
  }
  return out.sort();
}

export function detectDuplicateTestSuites(relPaths) {
  const groups = new Map();
  const TEST_SUITE_STEM_RE = /^(.+?)(?:(\.)|_)?(tests?|specs?)(\.[^.]+)$/i;

  for (const rawRel of relPaths) {
    const rel = String(rawRel ?? "").replaceAll("\\", "/");
    const base = basename(rel);
    const m = base.match(TEST_SUITE_STEM_RE);
    if (!m) continue;
    const dir = dirname(rel);
    const stem = m[1].toLowerCase();
    const sep = m[2] || "";
    const kind = m[3].toLowerCase().startsWith("spec") ? "spec" : "test";
    const ext = m[4].toLowerCase();
    const key = `${dir.toLowerCase()}::${stem}::${sep}::${kind}::${ext}`;
    const list = groups.get(key);
    if (list) list.push(rel);
    else groups.set(key, [rel]);
  }

  const findings = [];
  for (const list of groups.values()) {
    const unique = [...new Set(list)].sort();
    if (unique.length < 2) continue;
    const primary = unique[0];
    for (let i = 1; i < unique.length; i += 1) {
      findings.push({
        severity: "WARN",
        category: "duplicate-test-suite",
        file: unique[i],
        line: 1,
        message: `Sibling singular/plural test suite detected alongside '${primary}' (consolidate to avoid inconsistent CI test filter coverage).`,
      });
    }
  }
  return findings;
}

export function scanBuffer(buf, relPath, { strictCoverage = false } = {}) {
  const normalizedRel = String(relPath ?? "").replaceAll("\\", "/");
  const findings = [];
  const baseName = basename(normalizedRel);
  const hasSegmentEdgeSpace = normalizedRel.split("/").some((seg) => seg !== seg.trim());
  if (hasSegmentEdgeSpace || /\s+\.[A-Za-z0-9]+$/.test(baseName)) {
    findings.push({
      severity: "WARN",
      category: "filename-hygiene",
      file: normalizedRel,
      line: 1,
      message: "Filename or path segment contains leading/trailing whitespace or space before extension.",
    });
  }
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    findings.push({
      severity: "WARN",
      category: "encoding",
      file: normalizedRel,
      line: 1,
      message: "UTF-8 BOM detected (normalize to UTF-8 without BOM).",
    });
  }
  const text = buf.toString("utf8");
  const lines = text.split(/\r?\n/);

  let firstInvalidUtf8Line = 0;
  let invalidUtf8Count = 0;
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].includes("\uFFFD")) {
      if (!firstInvalidUtf8Line) firstInvalidUtf8Line = i + 1;
      invalidUtf8Count += 1;
    }
  }
  if (invalidUtf8Count > 0) {
    findings.push({
      severity: "WARN",
      category: "encoding",
      file: normalizedRel,
      line: firstInvalidUtf8Line,
      message: `Invalid UTF-8 byte sequence (U+FFFD) detected on ${invalidUtf8Count} line(s).`,
    });
  }

  const ext = extname(normalizedRel).toLowerCase();
  const isTest = TEST_FILE_RE.test(normalizedRel);
  const isScriptOrSample = CLI_SCRIPT_RE.test(normalizedRel);
  const coverageExempt = !strictCoverage && isCoverageExemptPath(normalizedRel);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const lineNo = i + 1;

    for (const p of SECRET_PATTERNS) {
      if (p.re.test(line)) {
        findings.push({ severity: "ERROR", category: "secret", file: normalizedRel, line: lineNo, message: `Potential hardcoded secret: ${p.name}` });
      }
    }
    for (const p of SUPPRESSION_PATTERNS) {
      if (p.re.test(line)) {
        if (p.name === "ExcludeFromCodeCoverage" && coverageExempt) continue;
        findings.push({ severity: "WARN", category: "suppression", file: normalizedRel, line: lineNo, message: `Coverage/quality suppression detected: ${p.name}` });
      }
    }
    if (isTest) {
      for (const p of THEATER_PATTERNS) {
        if (p.re.test(line)) {
          findings.push({ severity: "ERROR", category: "theater-test", file: normalizedRel, line: lineNo, message: `Theater test pattern detected: ${p.name}` });
        }
      }
      const isCommentLine = ext === ".py" ? /^\s*#/.test(line) : ext === ".vb" ? /^\s*'/.test(line) : /^\s*\/\//.test(line);
      if (!isCommentLine) {
        for (const p of SLOW_TEST_PATTERNS) {
          if (p.matchExt(ext) && p.re.test(line)) {
            findings.push({
              severity: "WARN",
              category: "slow-test",
              file: normalizedRel,
              line: lineNo,
              message: `Potential slow-test bottleneck: ${p.name} (prefer TimeProvider/fake clock, shared fixtures, or parallel-safe tests)`,
            });
          }
        }
      }
    } else {
      for (const p of PORTABILITY_PATTERNS) {
        if (p.re.test(line)) {
          findings.push({ severity: "WARN", category: "utc-portability", file: normalizedRel, line: lineNo, message: `Non-UTC clock usage detected: ${p.name} (prefer DateTime.UtcNow / DateTimeOffset.UtcNow)` });
        }
      }
      const isCommentLine = ext === ".py" ? /^\s*#/.test(line) : ext === ".vb" ? /^\s*'/.test(line) : /^\s*\/\//.test(line);
      if (!isScriptOrSample && !isCommentLine) {
        for (const p of DEBUG_LEFTOVER_PATTERNS) {
          if (p.matchExt(ext) && p.re.test(line)) {
            findings.push({ severity: "WARN", category: "debug-leftover", file: normalizedRel, line: lineNo, message: `Debug leftover detected: ${p.name} (remove or use structured logger before committing)` });
          }
        }
      }
    }
  }

  return findings;
}

export function scanRepository(targetDir, { diff = false, baseRef = null, strictCoverage = false } = {}) {
  const root = resolve(targetDir);
  if (!existsSync(root)) throw new Error(`Target directory not found: ${root}`);
  const files = diff ? getDiffFiles(root, baseRef) : walkFiles(root);
  const findings = [];
  const scannedRelSet = new Set();
  const siblingCandidates = new Set();

  for (const file of files) {
    const rel = relative(root, file).replaceAll("\\", "/");
    scannedRelSet.add(rel);
    siblingCandidates.add(rel);
    if (diff && TEST_FILE_RE.test(rel)) {
      try {
        for (const entry of readdirSync(dirname(file), { withFileTypes: true })) {
          if (entry.isFile()) {
            siblingCandidates.add(relative(root, join(dirname(file), entry.name)).replaceAll("\\", "/"));
          }
        }
      } catch (err) {
        debugFailOpen("check-repo-hygiene:catch2", err);
        // Ignore unreadable sibling dir
      }
    }
    findings.push(...scanBuffer(readFileSync(file), rel, { strictCoverage }));
  }

  for (const dup of detectDuplicateTestSuites([...siblingCandidates])) {
    if (!diff || scannedRelSet.has(dup.file) || [...scannedRelSet].some((r) => dup.message.includes(`'${r}'`))) {
      findings.push(dup);
    }
  }

  return {
    root,
    mode: diff ? "diff" : "full",
    filesScanned: files.length,
    errors: findings.filter((f) => f.severity === "ERROR").length,
    warnings: findings.filter((f) => f.severity === "WARN").length,
    findings,
  };
}

function main(argv = process.argv.slice(2)) {
  const jsonMode = argv.includes("--json");
  const diff = argv.includes("--diff");
  const strictCoverage = argv.includes("--strict-coverage");
  const baseIdx = argv.indexOf("--base");
  const baseRef = baseIdx !== -1 && argv[baseIdx + 1] ? argv[baseIdx + 1] : null;
  let target = ".";
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--base") {
      i += 1;
      continue;
    }
    if (!argv[i].startsWith("-")) {
      target = argv[i];
      break;
    }
  }
  const report = scanRepository(target, { diff, baseRef, strictCoverage });
  if (jsonMode) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    const modeTag = report.mode === "diff" ? " [diff]" : "";
    console.log(`HYGIENE CHECK${modeTag} (${report.filesScanned} files): errors=${report.errors} warnings=${report.warnings}`);
    for (const f of report.findings) {
      console.log(`${f.severity} [${f.category}] ${f.file}:${f.line} — ${f.message}`);
    }
  }
  if (report.errors > 0) process.exit(1);
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  const entry = resolve(process.argv[1]);
  const self = fileURLToPath(import.meta.url);
  return process.platform === "win32" ? entry.toLowerCase() === self.toLowerCase() : entry === self;
})();
if (isMain) main();
