#!/usr/bin/env node
/**
 * Local, opt-in feedback loop for orchestrator/skill runs (Node.js stdlib only).
 * Stores privacy-safe JSONL entries locally in .ai/runs.jsonl (gitignored).
 *
 * Usage:
 *   node scripts/run-log.mjs record --pipeline pr-reviewer --risk HIGH --verdict REQUEST_CHANGES --rounds 2 --human-catch true
 *   node scripts/run-log.mjs summary [--json] [--file .ai/runs.jsonl]
 */

import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const VALID_RISKS = new Set(["LOW", "MEDIUM", "HIGH"]);
const VALID_VERDICTS = new Set(["APPROVE", "COMMENT", "REQUEST_CHANGES", "PASS", "FAIL", "ABORTED"]);
export const DEFAULT_LOG_REL = ".ai/runs.jsonl";

function getFlag(args, flag) {
  const idx = args.indexOf(flag);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : null;
}

function resolveLogPath(fileArg, root = ROOT) {
  const target = fileArg || DEFAULT_LOG_REL;
  return isAbsolute(target) ? target : resolve(root, target);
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

  const record = {
    ts: entry.ts ?? new Date().toISOString(),
    pipeline,
    risk,
    verdict,
    rounds,
    humanCatch,
    note: (entry.note ?? "").slice(0, 160),
  };

  mkdirSync(dirname(logPath), { recursive: true });
  appendFileSync(logPath, `${JSON.stringify(record)}\n`, "utf8");
  return record;
}

export function summarizeRunLog(logPath) {
  if (!existsSync(logPath)) {
    return { totalRuns: 0, byPipeline: {} };
  }

  const lines = readFileSync(logPath, "utf8").split(/\r?\n/).filter((l) => l.trim());
  const byPipeline = {};
  let totalRuns = 0;

  for (const line of lines) {
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      continue;
    }
    if (!row?.pipeline) continue;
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
  }

  for (const stat of Object.values(byPipeline)) {
    stat.avgRounds = Number((stat.totalRounds / stat.runs).toFixed(2));
    delete stat.totalRounds;
  }

  return { totalRuns, byPipeline };
}

function main() {
  const args = process.argv.slice(2);
  const cmd = args[0] ?? "summary";
  const logPath = resolveLogPath(getFlag(args, "--file"));

  if (cmd === "record") {
    const rec = appendRunEntry(
      {
        pipeline: getFlag(args, "--pipeline"),
        risk: getFlag(args, "--risk") ?? "MEDIUM",
        verdict: getFlag(args, "--verdict") ?? "PASS",
        rounds: getFlag(args, "--rounds") ?? "1",
        humanCatch: getFlag(args, "--human-catch") ?? "false",
        note: getFlag(args, "--note") ?? "",
      },
      logPath,
    );
    console.log(`RECORDED: ${rec.pipeline} (${rec.risk}, ${rec.verdict}, rounds=${rec.rounds}) -> ${logPath}`);
    return 0;
  }

  if (cmd === "summary") {
    const summary = summarizeRunLog(logPath);
    if (args.includes("--json")) {
      console.log(JSON.stringify(summary, null, 2));
      return 0;
    }
    console.log(`=== Local Run Feedback Summary (${summary.totalRuns} run(s)) ===`);
    const entries = Object.entries(summary.byPipeline).sort((a, b) => b[1].runs - a[1].runs);
    if (entries.length === 0) {
      console.log("No local runs recorded yet.");
      return 0;
    }
    for (const [pipeline, s] of entries) {
      console.log(
        `- ${pipeline}: runs=${s.runs}, avgRounds=${s.avgRounds}, requestChanges=${s.requestChanges}, aborted=${s.aborted}, humanCatches=${s.humanCatches}`,
      );
    }
    return 0;
  }

  console.error(`Unknown command '${cmd}'. Use 'record' or 'summary'.`);
  return 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main());
}
