#!/usr/bin/env node
/**
 * Zero-dependency deterministic Spec-First context aggregator & P/M/G tier classifier.
 * Reuses existing repository scanners without duplicating scan logic.
 *
 * Usage:
 *   node scripts/spec-context.mjs --repo <dir> [--files a.ts,b.sql] [--business-rule] [--timeout-ms 1500] [--json]
 */
import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { scanMigrationContent } from "./check-db-migration.mjs";
import { checkDeps } from "./check-deps.mjs";
import { buildRepoSnapshot } from "./repo-snapshot.mjs";
import { analyzeSourceHotspot } from "./scan-god-classes.mjs";
import { debugFailOpen } from "./shared-utils.mjs";

const HIGH_RISK_PATH_RE =
  /(?:^|\/)(?:contracts?|migrations?|auth|security|infra|terraform|helm|k8s)\/|\.(?:sql|bpmn|dmn|proto|avsc|tf)$|(?:openapi|swagger|asyncapi|values[.-]prod)[^/]*\.(?:ya?ml|json)$/i;
const DOC_OR_TRIVIAL_RE = /\.(?:md|txt|css|scss)$/i;

/**
 * Deterministic P / M / G tier classifier for Spec-First UX:
 * - G (Full Spec): >=4 files, new business rule, or high-risk domain path
 * - M (Mini-Spec in chat): 2-3 files, or 1 file >=400 lines
 * - P (Fast Track): single small file / doc / trivial change
 */
export function classifySpecTier({ targetFiles = [], businessRule = false, hotspots = [] } = {}) {
  const reasons = [];
  const fileCount = targetFiles.length;

  if (businessRule) reasons.push("introduces or changes a business rule");
  if (fileCount >= 4) reasons.push(`touches ${fileCount} files (>= 4)`);
  if (targetFiles.some((f) => HIGH_RISK_PATH_RE.test(String(f).replaceAll("\\", "/")))) {
    reasons.push("touches contract, database/migration, auth, BPMN, or IaC file");
  }

  if (reasons.length > 0) {
    return { tier: "G", tierReasons: reasons };
  }

  const mReasons = [];
  if (fileCount >= 2) mReasons.push(`touches ${fileCount} files (2-3)`);
  if (hotspots.length > 0) mReasons.push("touches hotspot file (>= 400 lines)");

  if (mReasons.length > 0) {
    return { tier: "M", tierReasons: mReasons };
  }

  const singleDoc = fileCount === 1 && DOC_OR_TRIVIAL_RE.test(String(targetFiles[0]));
  return {
    tier: "P",
    tierReasons: [singleDoc ? "single documentation/style file" : "single small non-critical file"],
  };
}

function isInsideRoot(rootDir, absPath) {
  const rel = relative(rootDir, absPath);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

export function buildSpecContext({
  repo = ".",
  files = [],
  businessRule = false,
  timeoutMs = 1500,
} = {}) {
  const start = Date.now();
  const root = resolve(repo);
  const warnings = [];
  const errors = [];
  const gaps = [];
  const techDebt = [];
  let timedOut = false;

  const isExpired = () => Date.now() - start >= timeoutMs;

  if (!existsSync(root)) {
    return {
      ok: false,
      warnings,
      errors: [`Repository directory not found: ${root}`],
      durationMs: Date.now() - start,
      exitCode: 1,
      tier: "G",
      tierReasons: ["repository path not found"],
      timedOut: false,
      snapshot: null,
      targetFiles: [],
      gaps,
      techDebt,
    };
  }

  // Normalize target files and block path traversal outside --repo
  const targetFiles = [];
  for (const raw of files) {
    const clean = String(raw || "").trim();
    if (!clean) continue;
    const abs = isAbsolute(clean) ? resolve(clean) : resolve(root, clean);
    if (!isInsideRoot(root, abs)) {
      warnings.push(`Ignored out-of-repo target file: ${clean}`);
      continue;
    }
    targetFiles.push(relative(root, abs).replaceAll("\\", "/"));
  }

  let snapshot = null;
  if (!isExpired()) {
    const rawSnap = buildRepoSnapshot(root, { hotspotLines: 500, top: 8 });
    const testScripts = Object.keys(rawSnap.packageScripts || {}).filter((k) => /test/i.test(k));
    const hasTests = testScripts.length > 0 || (rawSnap.ciWorkflows?.length ?? 0) > 0;
    snapshot = {
      totalFiles: rawSnap.totalFiles,
      manifests: rawSnap.manifests,
      hasTests,
      testScripts,
      ciWorkflows: rawSnap.ciWorkflows,
      conventions: rawSnap.conventions,
      hotspots: rawSnap.hotspots,
    };
    if (!rawSnap.conventions?.agentsMd && !rawSnap.conventions?.aiContextYaml) {
      gaps.push({
        kind: "missing-context",
        severity: "LOW",
        disposition: "follow-up",
        message: "No AGENTS.md or .ai/context.yaml detected (run repo-bootstrap to document local conventions).",
      });
    }
    if (!hasTests) {
      gaps.push({
        kind: "missing-tests",
        severity: "MEDIUM",
        disposition: "follow-up",
        message: "No test script or CI workflow detected in repository root.",
      });
    }
  } else {
    timedOut = true;
    warnings.push(`Time budget (${timeoutMs}ms) reached before snapshot scan.`);
  }

  const targetHotspots = [];
  for (const relPath of targetFiles) {
    if (isExpired()) {
      timedOut = true;
      warnings.push(`Time budget (${timeoutMs}ms) reached during target file checks; returning partial results.`);
      break;
    }
    const abs = resolve(root, relPath);
    if (!existsSync(abs)) continue;
    let content;
    try {
      content = readFileSync(abs, "utf8");
    } catch (err) {
      debugFailOpen("spec-context:catch1", err);
      continue;
    }
    const hotspot = analyzeSourceHotspot(content, relPath, { minLines: 400 });
    if (hotspot) {
      targetHotspots.push(hotspot);
      techDebt.push({
        kind: "hotspot",
        file: relPath,
        severity: hotspot.risk,
        disposition: "follow-up",
        message: `${relPath} has ${hotspot.lines} lines (${hotspot.classes} classes, ${hotspot.methods} methods) — candidate for incremental decomposition.`,
      });
    }
    if (/\.(?:sql|cs|ts|js)$/i.test(relPath) && /(?:migration|alter|ddl|\.sql$)/i.test(relPath)) {
      const migFindings = scanMigrationContent(content, relPath);
      for (const f of migFindings) {
        gaps.push({
          kind: "migration-risk",
          file: relPath,
          line: f.line,
          severity: f.severity,
          disposition: f.severity === "HIGH" ? "fix-now" : "follow-up",
          message: `[${f.rule}] ${f.message}`,
        });
      }
    }
  }

  if (!timedOut && !isExpired() && snapshot?.manifests?.length > 0 && timeoutMs >= 300) {
    try {
      const depRes = checkDeps([root]);
      if (depRes.floatingCount > 0) {
        techDebt.push({
          kind: "floating-deps",
          severity: "MEDIUM",
          disposition: "follow-up",
          message: `${depRes.floatingCount} floating/wildcard dependency version(s) found in manifests.`,
        });
      }
      if (depRes.driftCount > 0) {
        techDebt.push({
          kind: "dep-drift",
          severity: "LOW",
          disposition: "follow-up",
          message: `${depRes.driftCount} dependency version drift(s) found across manifests.`,
        });
      }
    } catch (err) {
      debugFailOpen("spec-context:catch2", err);
      // Non-blocking enrichment
    }
  } else if (isExpired() && !timedOut) {
    timedOut = true;
    warnings.push(`Time budget (${timeoutMs}ms) reached before dependency check.`);
  }

  const { tier, tierReasons } = classifySpecTier({
    targetFiles,
    businessRule,
    hotspots: targetHotspots,
  });

  return {
    ok: errors.length === 0,
    warnings,
    errors,
    durationMs: Date.now() - start,
    exitCode: errors.length === 0 ? 0 : 1,
    tier,
    tierReasons,
    timedOut,
    snapshot,
    targetFiles,
    targetHotspots,
    gaps,
    techDebt,
  };
}

function formatTextSummary(res) {
  const lines = [
    `# Spec Context — Tier \`${res.tier}\` (${res.durationMs}ms${res.timedOut ? ", PARTIAL/TIMEOUT" : ""})`,
    `- **Reasons:** ${res.tierReasons.join("; ")}`,
  ];
  if (res.snapshot) {
    lines.push(
      `- **Repo:** ${res.snapshot.totalFiles} files | manifests=${res.snapshot.manifests.length} | tests=${res.snapshot.hasTests ? "yes" : "no"}`,
    );
  }
  if (res.gaps.length > 0) {
    lines.push("", `## Gaps (${res.gaps.length})`);
    for (const g of res.gaps) lines.push(`- [${g.disposition}] (${g.severity}) ${g.message}`);
  }
  if (res.techDebt.length > 0) {
    lines.push("", `## Technical Debt (${res.techDebt.length})`);
    for (const d of res.techDebt) lines.push(`- [${d.disposition}] (${d.severity}) ${d.message}`);
  }
  for (const w of res.warnings) lines.push(`- [WARN] ${w}`);
  return lines.join("\n");
}

function getFlag(args, flag) {
  const idx = args.indexOf(flag);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : null;
}

function main(argv = process.argv.slice(2)) {
  const asJson = argv.includes("--json");
  const repo = getFlag(argv, "--repo") || ".";
  const filesArg = getFlag(argv, "--files");
  const files = filesArg ? filesArg.split(",").map((s) => s.trim()).filter(Boolean) : [];
  const businessRule = argv.includes("--business-rule");
  const timeoutRaw = Number(getFlag(argv, "--timeout-ms"));
  const timeoutMs = Number.isFinite(timeoutRaw) && timeoutRaw >= 0 ? timeoutRaw : 1500;

  const result = buildSpecContext({ repo, files, businessRule, timeoutMs });
  console.log(asJson ? JSON.stringify(result, null, 2) : formatTextSummary(result));
  process.exit(result.exitCode);
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  const self = resolve(fileURLToPath(import.meta.url));
  const arg = resolve(process.argv[1]);
  return process.platform === "win32" ? self.toLowerCase() === arg.toLowerCase() : self === arg;
})();
if (isMain) {
  if (process.argv.slice(2).some((a) => a === "--help" || a === "-h")) { console.log("Usage: *   node scripts/spec-context.mjs --repo <dir> [--files a.ts,b.sql] [--business-rule] [--timeout-ms 1500] [--json]"); process.exit(0); }
  main();
}
