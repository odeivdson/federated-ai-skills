/**
 * Consolidated adoption insights & Skill ROI formatting extracted from scripts/doctor.mjs (#93).
 */
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkInstallParity, computeSkillRoiReport } from "./doctor-checks.mjs";
import { scanCopilotLogs } from "./doctor-diagnose.mjs";
import { debugFailOpen } from "./shared-utils.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

async function loadTelemetryModules() {
  const [feedback, hookGuard, runLog] = await Promise.all([
    import("./feedback-reporter.mjs"),
    import("./hook-guard.mjs"),
    import("./run-log.mjs"),
  ]);
  return { feedback, hookGuard, runLog };
}

export async function collectInsights({
  root = ROOT,
  homeDir = homedir(),
  repo = null,
  baseDir = null,
  cwd = process.cwd(),
} = {}) {
  const { feedback, hookGuard, runLog } = await loadTelemetryModules();
  const effectiveBaseDir = baseDir ?? runLog.getDefaultArtifactsBaseDir();
  const { catalogVersion, knownComponents } = feedback.loadCatalogMetadata(resolve(root, "catalog.json"));
  const telemetryPath = hookGuard.getDefaultTelemetryPath(effectiveBaseDir);
  const runsLogPath = runLog.resolveDefaultRunLogPath({ cwd, baseDir: effectiveBaseDir });
  const acknowledgedAt = hookGuard.readSignalAckTimestamp(effectiveBaseDir, repo);
  const hookSummary = hookGuard.summarizeHookEvents(telemetryPath, { repo });
  const runSummary = runLog.summarizeRunLog(runsLogPath, { repo });
  const unackedHooks = acknowledgedAt
    ? hookGuard.summarizeHookEvents(telemetryPath, { repo, since: acknowledgedAt, strictSince: true })
    : hookSummary;
  const unackedRuns = acknowledgedAt
    ? runLog.summarizeRunLog(runsLogPath, { repo, since: acknowledgedAt, strictSince: true })
    : runSummary;
  const parity = checkInstallParity({ homeDir });
  const feedbackCandidates = feedback.buildFeedbackPayloads({
    runSummary: unackedRuns,
    hookSummary: unackedHooks,
    catalogVersion,
    knownComponents,
  });

  const actionableGuards = {};
  const advisoryGuards = {};
  for (const [guard, count] of Object.entries(hookSummary.byGuard ?? {})) {
    if (hookGuard.NON_BLOCKING_TELEMETRY_GUARDS.has(guard)) advisoryGuards[guard] = count;
    else actionableGuards[guard] = count;
  }

function buildInsightsRecommendations({ scope, actionableGuards, advisoryGuards, runs, feedbackCandidates, parity, timeoutCount = 0 }) {
  const recs = [];
  if (parity?.drifted) {
    recs.push("Cross-IDE drift detected: run `node ~/.agents/federated-update.mjs --apply --force` to resync global copies.");
  }
  if (timeoutCount > 0) {
    recs.push(`Detected ${timeoutCount} hook timeout warning(s) in Copilot logs — run \`node ~/.agents/scripts/doctor.mjs --diagnose-hooks\`; on Windows, PowerShell startup overhead (~2-3s) can amplify timeouts (prefer Git Bash when available).`);
  }
  const topActionable = Object.entries(actionableGuards).sort((a, b) => b[1] - a[1])[0];
  if (topActionable && topActionable[1] >= 5) {
    recs.push(`Top recurring actionable guard: \`${topActionable[0]}\` (${topActionable[1]} hits) — fix root cause in repo or review false positives.`);
  }
  const totalActionable = Object.values(actionableGuards).reduce((sum, n) => sum + n, 0);
  const totalAdvisory = Object.values(advisoryGuards).reduce((sum, n) => sum + n, 0);
  if (totalAdvisory >= 10 && totalAdvisory >= totalActionable * 3) {
    recs.push(`High advisory noise (${totalAdvisory} advisory vs ${totalActionable} actionable) — prefer shorter scoped sessions and \`--summary\` helper outputs.`);
  }
  for (const [name, s] of Object.entries(runs?.byPipeline ?? {})) {
    if (s.aborted > 0 || s.humanCatches > 0 || s.avgRounds >= 2.5) {
      recs.push(`Review \`${name}\` friction (avgRounds=${s.avgRounds}, aborted=${s.aborted}, humanCatches=${s.humanCatches}) and capture improvements in its skill/template.`);
    }
  }
  if ((feedbackCandidates?.length ?? 0) > 0) {
    const repoFlag = scope && scope !== "all" ? ` --repo ${scope}` : "";
    recs.push(`After addressing recurring signals, acknowledge them with \`node ~/.agents/scripts/doctor.mjs --ack-signals${repoFlag}\`.`);
  }
  if ((runs?.totalRuns ?? 0) === 0) {
    recs.push("No pipeline runs logged yet: completed reports auto-record on Stop hook (or use `run-log.mjs record` for non-report workflows).");
  }
  return recs;
}

  const copilotLogs = scanCopilotLogs([join(homeDir, ".copilot")]);
  const sevenDaysAgoMs = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const timeoutCount = copilotLogs.reduce((sum, l) => {
    const matches = (l.matches ?? []).filter((m) => {
      if (!/timed out/i.test(m.line)) return false;
      const tsMatch = m.line.match(/\b(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)\b/);
      if (!tsMatch) return true;
      const ms = Date.parse(tsMatch[1]);
      return Number.isNaN(ms) || ms >= sevenDaysAgoMs;
    });
    return sum + matches.length;
  }, 0);

  const recommendations = buildInsightsRecommendations({
    scope: repo || "all",
    actionableGuards,
    advisoryGuards,
    runs: runSummary,
    feedbackCandidates,
    parity,
    timeoutCount,
  });

  const usageBySkill = Object.fromEntries(Object.entries(runSummary.byPipeline ?? {}).map(([k, v]) => [k, v.runs]));
  let catSkills = [];
  if (runSummary.totalRuns > 0 && existsSync(join(root, "catalog.json"))) {
    try { catSkills = JSON.parse(readFileSync(join(root, "catalog.json"), "utf8"))?.skills ?? []; } catch (err) { debugFailOpen("doctor:roi", err); }
  }
  const roi = catSkills.length > 0 ? computeSkillRoiReport({ skills: catSkills.map((s) => ({ name: s.name, frontmatterTokens: Math.ceil((s.summary?.length ?? 80) / 4) })), usageBySkill, minBaselineTokens: 15 }) : null;
  return { scope: repo || "all", catalogVersion, acknowledgedAt, sources: { telemetryPath, runsLogPath }, hooks: { ...hookSummary, actionableGuards, advisoryGuards }, runs: runSummary, feedbackCandidates, parity, recommendations, ...(roi ? { roi } : {}) };
}

export function formatInsights(report) {
  const lines = [`=== Federated AI Skills Insights [scope=${report.scope}] (catalog v${report.catalogVersion}) ===`];
  lines.push(`Sources: hooks=${report.sources.telemetryPath} | runs=${report.sources.runsLogPath}`);
  if (report.acknowledgedAt) {
    lines.push(`Signals acknowledged up to: ${report.acknowledgedAt}`);
  }

  lines.push(`--- Hook Interventions (${report.hooks.totalInterventions}) ---`);
  const actionable = Object.entries(report.hooks.actionableGuards).sort((a, b) => b[1] - a[1]);
  const advisory = Object.entries(report.hooks.advisoryGuards).sort((a, b) => b[1] - a[1]);
  if (actionable.length === 0 && advisory.length === 0) {
    lines.push("No hook interventions recorded.");
  } else {
    for (const [guard, count] of actionable) lines.push(`- [actionable] ${guard}: ${count}`);
    for (const [guard, count] of advisory) lines.push(`- [advisory]   ${guard}: ${count}`);
  }
  const repoEntries = Object.entries(report.hooks.byRepo ?? {}).sort((a, b) => b[1] - a[1]);
  if (repoEntries.length > 0) {
    lines.push(`By repo: ${repoEntries.map(([r, c]) => `${r}=${c}`).join(", ")}`);
  }

  lines.push(`--- Pipeline Runs (${report.runs.totalRuns}) ---`);
  const pipelines = Object.entries(report.runs.byPipeline ?? {}).sort((a, b) => b[1].runs - a[1].runs);
  if (pipelines.length === 0) {
    lines.push("No pipeline runs recorded yet.");
  } else {
    for (const [name, s] of pipelines) {
      lines.push(
        `- ${name}: runs=${s.runs}, avgRounds=${s.avgRounds}, requestChanges=${s.requestChanges}, aborted=${s.aborted}, humanCatches=${s.humanCatches}`,
      );
    }
  }

  lines.push(`--- Recurring Signals (${report.feedbackCandidates.length}) ---`);
  if (report.feedbackCandidates.length === 0) {
    lines.push("No recurring signals crossed threshold.");
  } else {
    for (const c of report.feedbackCandidates) {
      lines.push(`- ${c.signalType} on ${c.component} (count=${c.metrics.count}, ide=${c.environment.ide})`);
    }
  }

  lines.push("--- Cross-IDE Sync Parity ---");
  if (report.parity.installations.length === 0) {
    lines.push("No global installations detected.");
  } else if (report.parity.drifted) {
    lines.push(
      `[WARN] Drift detected: ${report.parity.installations.map((i) => `${i.id}(v${i.catalogVersion ?? "?"},${i.hookGuardHash ?? "no-hook"})`).join(", ")}`,
    );
  } else {
    lines.push(
      `[OK] ${report.parity.installations.length} installation(s) in sync (${report.parity.installations.map((i) => i.id).join(", ")})`,
    );
  }

  const recommendations = report.recommendations ?? [];
  if (recommendations.length > 0) {
    lines.push(`--- Actionable Recommendations (${recommendations.length}) ---`);
    for (const rec of recommendations) lines.push(`- ${rec}`);
  }
  const prune = report.roi?.pruneCandidates ?? [];
  if (prune.length > 0) {
    lines.push(`--- Skill ROI Prune Candidates (${prune.length}) ---`);
    for (const c of prune.slice(0, 5)) lines.push(`- ${c.skill} (~${c.estimatedFrontmatterTokens} tok, 0 recent runs)`);
  }

  return lines.join("\n");
}

const isDirectRun = process.argv[1] && resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (isDirectRun) {
  console.error("Internal helper module. Run: node scripts/doctor.mjs --insights");
  process.exit(1);
}

