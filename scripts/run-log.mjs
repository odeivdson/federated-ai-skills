#!/usr/bin/env node
/**
 * Local, opt-in feedback loop for orchestrator/skill runs (Node.js stdlib only).
 * Uses <cwd>/.ai/runs.jsonl when present; otherwise defaults to out-of-repo
 * <artifactsBaseDir>/_runs.jsonl (alongside _hook-events.jsonl) so target Git
 * working trees stay clean without requiring .ai/ or .gitignore edits.
 *
 * Usage:
 *   node scripts/run-log.mjs record --pipeline pr-reviewer --risk HIGH --verdict REQUEST_CHANGES --rounds 2 --human-catch true [--spec-outcome approved_first_try|adjusted|expanded] [--repo <name>] [--file <path>]
 *   node scripts/run-log.mjs summary [--json] [--repo <name>] [--file <path>]
 *   node scripts/run-log.mjs export --format jsonl|csv [--out <path>] [--repo <name>] [--file <path>]
 */

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { debugFailOpen } from "./shared-utils.mjs";

const VALID_RISKS = new Set(["LOW", "MEDIUM", "HIGH"]);
const VALID_VERDICTS = new Set(["APPROVE", "COMMENT", "REQUEST_CHANGES", "PASS", "FAIL", "ABORTED"]);
const VALID_SPEC_OUTCOMES = new Set(["approved_first_try", "adjusted", "expanded"]);
export const DEFAULT_LOG_REL = ".ai/runs.jsonl";

function getFlag(args, flag) {
  const idx = args.indexOf(flag);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : null;
}

export function getDefaultArtifactsBaseDir() {
  return (
    process.env.FEDERATED_ARTIFACTS_DIR?.trim() ||
    (process.platform === "win32"
      ? join(`${process.env.SystemDrive || "C:"}\\`, "temp", "federated-ai-skills")
      : "/tmp/federated-ai-skills")
  );
}

export function getDefaultGlobalRunsPath(baseDir = getDefaultArtifactsBaseDir()) {
  return join(baseDir, "_runs.jsonl");
}

export function resolveDefaultRunLogPath({
  fileArg = null,
  cwd = process.cwd(),
  baseDir = getDefaultArtifactsBaseDir(),
} = {}) {
  if (fileArg) {
    return isAbsolute(fileArg) ? fileArg : resolve(cwd, fileArg);
  }
  const repoLocalPath = resolve(cwd, DEFAULT_LOG_REL);
  if (existsSync(repoLocalPath)) {
    return repoLocalPath;
  }
  return getDefaultGlobalRunsPath(baseDir);
}

export function appendRunEntry(entry, logPath) {
  const pipeline = (entry.pipeline ?? "").trim();
  if (!pipeline) {
    throw new Error("Missing required field: --pipeline");
  }
  const risk = (entry.risk ?? "MEDIUM").toUpperCase();
  if (!VALID_RISKS.has(risk)) {
    throw new Error(`Invalid risk '${risk}' (expected LOW | MEDIUM | HIGH).`);
  }
  const verdict = (entry.verdict ?? "PASS").toUpperCase();
  if (!VALID_VERDICTS.has(verdict)) {
    throw new Error(`Invalid verdict '${verdict}' (expected ${[...VALID_VERDICTS].join(" | ")}).`);
  }
  const rounds = Number.parseInt(String(entry.rounds ?? "1"), 10);
  if (!Number.isInteger(rounds) || rounds < 1) {
    throw new Error(`Invalid rounds '${entry.rounds}' (expected positive integer).`);
  }
  const humanCatch = entry.humanCatch === true || String(entry.humanCatch).toLowerCase() === "true";
  const repo = typeof entry.repo === "string" ? entry.repo.trim().slice(0, 64) : "";
  const rawSpecOutcome = entry.specOutcome ? String(entry.specOutcome).trim().toLowerCase() : "";
  if (rawSpecOutcome && !VALID_SPEC_OUTCOMES.has(rawSpecOutcome)) {
    throw new Error(`Invalid specOutcome '${entry.specOutcome}' (expected ${[...VALID_SPEC_OUTCOMES].join(" | ")}).`);
  }

  const record = {
    ts: entry.ts ?? new Date().toISOString(),
    pipeline,
    risk,
    verdict,
    rounds,
    humanCatch,
    ...(repo ? { repo } : {}),
    ...(rawSpecOutcome ? { specOutcome: rawSpecOutcome } : {}),
    note: (entry.note ?? "").slice(0, 160),
  };

  mkdirSync(dirname(logPath), { recursive: true });
  appendFileSync(logPath, `${JSON.stringify(record)}\n`, "utf8");
  return record;
}

export function summarizeRunLog(logPath, { repo = null, since = null, strictSince = false } = {}) {
  if (!logPath || !existsSync(logPath)) {
    return { totalRuns: 0, byPipeline: {}, byRepo: {} };
  }

  const repoFilter = repo ? String(repo).trim().toLowerCase() : null;
  const sinceMs = since ? Date.parse(since) : Number.NaN;
  const hasSince = Number.isFinite(sinceMs);
  const lines = readFileSync(logPath, "utf8").split(/\r?\n/).filter((l) => l.trim());
  const byPipeline = {};
  const byRepo = {};
  let totalRuns = 0;

  for (const line of lines) {
    let row;
    try {
      row = JSON.parse(line);
    } catch (err) {
      debugFailOpen("run-log:catch1", err);
      continue;
    }
    if (!row?.pipeline) continue;
    if (repoFilter && String(row.repo ?? "").trim().toLowerCase() !== repoFilter) {
      continue;
    }
    if (hasSince) {
      const rowMs = row.ts ? Date.parse(row.ts) : Number.NaN;
      if (Number.isFinite(rowMs)) {
        if (rowMs <= sinceMs) continue;
      } else if (strictSince) {
        continue;
      }
    }
    totalRuns++;
    const key = row.pipeline;
    if (!byPipeline[key]) {
      byPipeline[key] = {
        runs: 0,
        requestChanges: 0,
        aborted: 0,
        humanCatches: 0,
        totalRounds: 0,
      };
    }
    const stat = byPipeline[key];
    stat.runs++;
    stat.totalRounds += Number(row.rounds ?? 1);
    if (row.verdict === "REQUEST_CHANGES") stat.requestChanges++;
    if (row.verdict === "ABORTED") stat.aborted++;
    if (row.humanCatch) stat.humanCatches++;
    if (row.specOutcome && VALID_SPEC_OUTCOMES.has(row.specOutcome)) {
      if (!stat.specOutcomes) {
        stat.specOutcomes = { approved_first_try: 0, adjusted: 0, expanded: 0 };
      }
      stat.specOutcomes[row.specOutcome]++;
    }
    if (row.repo) byRepo[row.repo] = (byRepo[row.repo] ?? 0) + 1;
  }

  for (const stat of Object.values(byPipeline)) {
    stat.avgRounds = Number((stat.totalRounds / stat.runs).toFixed(2));
    delete stat.totalRounds;
  }

  return { totalRuns, byPipeline, byRepo };
}

export function formatSanitizedMetrics(summary, format = "jsonl") {
  const fmt = String(format || "jsonl").toLowerCase();
  const rows = Object.entries(summary?.byPipeline ?? {})
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([pipeline, s]) => ({
      pipeline,
      runs: Number(s.runs) || 0,
      avgRounds: Number(s.avgRounds) || 0,
      requestChanges: Number(s.requestChanges) || 0,
      aborted: Number(s.aborted) || 0,
      humanCatches: Number(s.humanCatches) || 0,
    }));

  if (fmt === "csv") {
    const csvCell = (val) => {
      const str = String(val ?? "");
      return /[",\r\n]/.test(str) ? `"${str.replaceAll('"', '""')}"` : str;
    };
    const header = "pipeline,runs,avgRounds,requestChanges,aborted,humanCatches";
    const body = rows.map((r) => [r.pipeline, r.runs, r.avgRounds, r.requestChanges, r.aborted, r.humanCatches].map(csvCell).join(","));
    return [header, ...body].join("\n") + "\n";
  }

  if (fmt === "jsonl") {
    return rows.map((r) => JSON.stringify(r)).join("\n") + (rows.length ? "\n" : "");
  }

  throw new Error(`Unsupported export format '${format}'. Use 'jsonl' or 'csv'.`);
}

function main() {
  const args = process.argv.slice(2);
  const cmd = args[0] ?? "summary";
  const cwd = process.cwd();
  const logPath = resolveDefaultRunLogPath({ fileArg: getFlag(args, "--file"), cwd });

  if (cmd === "record") {
    const repoName = getFlag(args, "--repo") ?? (basename(cwd) || "");
    const rec = appendRunEntry(
      {
        pipeline: getFlag(args, "--pipeline"),
        risk: getFlag(args, "--risk") ?? "MEDIUM",
        verdict: getFlag(args, "--verdict") ?? "PASS",
        rounds: getFlag(args, "--rounds") ?? "1",
        humanCatch: getFlag(args, "--human-catch") ?? "false",
        specOutcome: getFlag(args, "--spec-outcome") ?? "",
        repo: repoName,
        note: getFlag(args, "--note") ?? "",
      },
      logPath,
    );
    const outcomeSuffix = rec.specOutcome ? `, specOutcome=${rec.specOutcome}` : "";
    console.log(`RECORDED: ${rec.pipeline} (${rec.risk}, ${rec.verdict}, rounds=${rec.rounds}${outcomeSuffix}) -> ${logPath}`);
    return 0;
  }

  if (cmd === "export") {
    const repoFilter = getFlag(args, "--repo");
    const format = getFlag(args, "--format") ?? "jsonl";
    const outPath = getFlag(args, "--out");
    const summary = summarizeRunLog(logPath, { repo: repoFilter });
    const content = formatSanitizedMetrics(summary, format);
    if (outPath) {
      const absOut = resolve(outPath);
      mkdirSync(dirname(absOut), { recursive: true });
      writeFileSync(absOut, content, "utf8");
      console.log(`EXPORTED (${format}): ${absOut}`);
    } else {
      process.stdout.write(content);
    }
    return 0;
  }

  if (cmd === "summary") {
    const repoFilter = getFlag(args, "--repo");
    const summary = summarizeRunLog(logPath, { repo: repoFilter });
    if (args.includes("--json")) {
      console.log(JSON.stringify({ logPath, ...summary }, null, 2));
      return 0;
    }
    const scopeLabel = repoFilter ? ` [repo=${repoFilter}]` : "";
    console.log(`=== Local Run Feedback Summary (${summary.totalRuns} run(s))${scopeLabel} ===`);
    console.log(`Source: ${logPath}`);
    const entries = Object.entries(summary.byPipeline).sort((a, b) => b[1].runs - a[1].runs);
    if (entries.length === 0) {
      console.log("No local runs recorded yet.");
      return 0;
    }
    for (const [pipeline, s] of entries) {
      const specPart = s.specOutcomes
        ? `, specOutcomes=${JSON.stringify(s.specOutcomes)}`
        : "";
      console.log(
        `- ${pipeline}: runs=${s.runs}, avgRounds=${s.avgRounds}, requestChanges=${s.requestChanges}, aborted=${s.aborted}, humanCatches=${s.humanCatches}${specPart}`,
      );
    }
    return 0;
  }

  console.error(`Unknown command '${cmd}'. Use 'record', 'summary', or 'export'.`);
  return 1;
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  const entry = resolve(process.argv[1]);
  const self = fileURLToPath(import.meta.url);
  return process.platform === "win32" ? entry.toLowerCase() === self.toLowerCase() : entry === self;
})();
if (isMain) {
  process.exit(main());
}
