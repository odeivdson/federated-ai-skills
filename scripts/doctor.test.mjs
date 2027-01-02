import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  checkIdeHooksHealth,
  checkInstallParity,
  checkMcpRegistration,
  collectInsights,
  diagnoseHooks,
  formatDiagnoseHooks,
  formatInsights,
  runDoctor,
  validateMcpPolicy,
} from "./doctor.mjs";
import { checkWeeklyUpdateNudge, computeSkillRoiReport } from "./doctor-checks.mjs";

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "doctor-test-"));
}

function writeFile(root, relPath, content) {
  const full = path.join(root, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, "utf8");
}

describe("validateMcpPolicy", () => {
  it("passes when prod writes are disabled and gated servers enforce dryRun + approval", () => {
    const tmp = makeTempDir();
    try {
      writeFile(tmp, "mcps/packages/mcp-jira/package.json", JSON.stringify({ name: "mcp-jira" }));
      writeFile(tmp, "mcps/packages/mcp-obs/package.json", JSON.stringify({ name: "mcp-obs" }));
      writeFile(tmp, "mcps/packages/shared/package.json", JSON.stringify({ name: "shared" }));
      const policyPath = path.join(tmp, "mcps/mcp-policy.json");
      writeFile(
        tmp,
        "mcps/mcp-policy.json",
        JSON.stringify({
          policyVersion: "1.0.0",
          environments: { prod: { allowGatedWrites: false } },
          servers: {
            "mcp-jira": { mode: "read-write-gated", requireDryRun: true, requireHumanApproval: true },
            "mcp-obs": { mode: "read-only" },
          },
        }),
      );

      const res = validateMcpPolicy(policyPath, path.join(tmp, "mcps/packages"));
      assert.equal(res.ok, true);
      assert.deepEqual(res.errors, []);
      assert.equal(res.serverCount, 2);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("fails on prod writes enabled, missing dryRun/approval, or missing package", () => {
    const tmp = makeTempDir();
    try {
      writeFile(tmp, "mcps/packages/mcp-jira/package.json", JSON.stringify({ name: "mcp-jira" }));
      writeFile(tmp, "mcps/packages/mcp-unlisted/package.json", JSON.stringify({ name: "mcp-unlisted" }));
      const policyPath = path.join(tmp, "mcps/mcp-policy.json");
      writeFile(
        tmp,
        "mcps/mcp-policy.json",
        JSON.stringify({
          environments: { prod: { allowGatedWrites: true } },
          servers: {
            "mcp-jira": { mode: "read-write-gated", requireDryRun: false, requireHumanApproval: false },
          },
        }),
      );

      const res = validateMcpPolicy(policyPath, path.join(tmp, "mcps/packages"));
      assert.equal(res.ok, false);
      assert.ok(res.errors.some((e) => e.includes("allowGatedWrites")));
      assert.ok(res.errors.some((e) => e.includes("requireDryRun")));
      assert.ok(res.errors.some((e) => e.includes("requireHumanApproval")));
      assert.ok(res.errors.some((e) => e.includes("mcp-unlisted")));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("checkIdeHooksHealth", () => {
  it("passes on valid hook configs and fails on broken JSON, missing scripts, or schema violations", () => {
    const tmp = makeTempDir();
    const fakeHome = path.join(tmp, "home");
    try {
      // Valid Antigravity hook referencing an existing script
      writeFile(fakeHome, ".gemini/config/scripts/hook-guard.mjs", "// ok\n");
      writeFile(
        fakeHome,
        ".gemini/config/hooks.json",
        JSON.stringify({
          "federated-report-guard": {
            PreToolUse: [{ matcher: "write_to_file", hooks: [{ type: "command", command: "node scripts/hook-guard.mjs" }] }],
          },
        }),
      );
      const valid = checkIdeHooksHealth({ homeDir: fakeHome, localAppData: path.join(fakeHome, "AppData", "Local"), root: tmp });
      assert.equal(valid.ok, true);
      assert.deepEqual(valid.checked, ["antigravity"]);

      // Malformed Codex JSON + extra root key test + missing script in Copilot
      writeFile(
        fakeHome,
        ".codex/hooks.json",
        JSON.stringify({ $schema: "https://example.com", hooks: {} }),
      );
      writeFile(
        fakeHome,
        ".copilot/hooks/federated-ai-skills.json",
        JSON.stringify({
          version: 2,
          hooks: { preToolUse: [{ type: "command", bash: 'node "/missing/scripts/hook-guard.mjs"' }] },
        }),
      );
      writeFile(fakeHome, ".cursor/hooks.json", "{invalid-json");

      const invalid = checkIdeHooksHealth({ homeDir: fakeHome, localAppData: path.join(fakeHome, "AppData", "Local"), root: tmp });
      assert.equal(invalid.ok, false);
      assert.ok(invalid.errors.some((e) => e.includes("codex:") && e.includes("$schema")));
      assert.ok(invalid.errors.some((e) => e.includes("copilot:") && e.includes("version=1")));
      assert.ok(invalid.errors.some((e) => e.includes("copilot:") && e.includes("missing hook script")));
      assert.ok(invalid.errors.some((e) => e.includes("cursor:") && e.includes("invalid JSON")));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("fails smoke test when hook script crashes or emits invalid JSON and flags missing pwsh on win32", () => {
    const tmp = makeTempDir();
    const fakeHome = path.join(tmp, "home");
    try {
      const crashingScript = path.join(fakeHome, ".copilot", "scripts", "hook-guard.mjs");
      writeFile(fakeHome, ".copilot/scripts/hook-guard.mjs", 'import "./missing.mjs";\n');
      writeFile(
        fakeHome,
        ".copilot/hooks/federated-ai-skills.json",
        JSON.stringify({
          version: 1,
          hooks: {
            preToolUse: [
              {
                type: "command",
                bash: `node "${crashingScript}" --dialect copilot --event PreToolUse`,
                powershell: `node "${crashingScript}" --dialect copilot --event PreToolUse`,
              },
            ],
          },
        }),
      );

      const failResult = checkIdeHooksHealth({
        homeDir: fakeHome,
        localAppData: path.join(fakeHome, "AppData", "Local"),
        root: tmp,
        platform: "win32",
        hasPwsh: false,
        hasWinPowerShell: false,
        hasGitBash: false,
      });
      assert.equal(failResult.ok, false);
      assert.ok(failResult.errors.some((e) => e.includes("failed smoke test")));
      assert.ok(failResult.errors.some((e) => e.includes("pwsh")));

      // Bad JSON output also fails smoke test
      writeFile(fakeHome, ".copilot/scripts/hook-guard.mjs", 'process.stdout.write("not-json\\n");\n');
      const badJsonResult = checkIdeHooksHealth({
        homeDir: fakeHome,
        localAppData: path.join(fakeHome, "AppData", "Local"),
        root: tmp,
        platform: "win32",
        hasPwsh: true,
      });
      assert.equal(badJsonResult.ok, false);
      assert.ok(badJsonResult.errors.some((e) => e.includes("failed smoke test")));

      // Valid JSON output with pwsh available passes
      writeFile(fakeHome, ".copilot/scripts/hook-guard.mjs", 'process.stdout.write("{}\\n");\n');
      const okResult = checkIdeHooksHealth({
        homeDir: fakeHome,
        localAppData: path.join(fakeHome, "AppData", "Local"),
        root: tmp,
        platform: "win32",
        hasPwsh: true,
      });
      assert.equal(okResult.ok, true);

      // Restricted corporate Windows: no pwsh and no Git Bash, only built-in PowerShell 5.1 -> WARN (ok: true)
      const ps51Result = checkIdeHooksHealth({
        homeDir: fakeHome,
        localAppData: path.join(fakeHome, "AppData", "Local"),
        root: tmp,
        platform: "win32",
        hasPwsh: false,
        hasWinPowerShell: true,
        hasGitBash: false,
      });
      assert.equal(ps51Result.ok, true);
      assert.ok(ps51Result.warnings.some((w) => w.includes("Windows PowerShell 5.1")));

      // Federated hook-guard with loadOptionalHelper flags missing sibling helpers
      writeFile(
        fakeHome,
        ".copilot/scripts/hook-guard.mjs",
        '// loadOptionalHelper\nprocess.stdout.write("{}\\n");\n',
      );
      const degradedResult = checkIdeHooksHealth({
        homeDir: fakeHome,
        localAppData: path.join(fakeHome, "AppData", "Local"),
        root: tmp,
        platform: "win32",
        hasPwsh: true,
      });
      assert.equal(degradedResult.ok, false);
      assert.ok(degradedResult.errors.some((e) => e.includes("hook-guard helper(s) missing") && e.includes("check-repo-hygiene.mjs")));

      for (const h of [
        "artifact-path.mjs",
        "check-bpmn.mjs",
        "check-repo-hygiene.mjs",
        "hook-input.mjs",
        "hook-large-read.mjs",
        "hook-protocols.mjs",
        "hook-remediation.mjs",
        "hook-safety.mjs",
        "hook-state.mjs",
        "hook-stop.mjs",
        "hook-telemetry.mjs",
        "run-log.mjs",
        "shared-utils.mjs",
        "verify-evidence.mjs",
      ]) {
        writeFile(fakeHome, `.copilot/scripts/${h}`, "// ok\n");
      }
      const completeResult = checkIdeHooksHealth({
        homeDir: fakeHome,
        localAppData: path.join(fakeHome, "AppData", "Local"),
        root: tmp,
        platform: "win32",
        hasPwsh: true,
      });
      assert.equal(completeResult.ok, true);

      // Leftover .disabled file produces a warning without failing ok
      writeFile(fakeHome, ".copilot/hooks/federated-ai-skills.json.disabled", "{}");
      const warnResult = checkIdeHooksHealth({
        homeDir: fakeHome,
        localAppData: path.join(fakeHome, "AppData", "Local"),
        root: tmp,
        platform: "win32",
        hasPwsh: true,
      });
      assert.equal(warnResult.ok, true);
      assert.ok(warnResult.warnings.some((w) => w.includes("leftover disabled hook file")));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("runDoctor", () => {
  it("reports statuses cleanly without leaking env secret values", () => {
    const tmp = makeTempDir();
    const fakeHome = path.join(tmp, "empty-home");
    try {
      writeFile(tmp, "catalog.json", JSON.stringify({ catalogVersion: "1.0.0" }));
      writeFile(tmp, "mcps/packages/mcp-obs/package.json", JSON.stringify({ name: "mcp-obs" }));
      writeFile(
        tmp,
        "mcps/mcp-policy.example.json",
        JSON.stringify({
          environments: { prod: { allowGatedWrites: false } },
          servers: { "mcp-obs": { mode: "read-only" } },
        }),
      );

      const secretValue = "super-secret-token-value-123";
      const result = runDoctor({
        root: tmp,
        homeDir: fakeHome,
        localAppData: path.join(fakeHome, "AppData", "Local"),
        env: { GRAFANA_URL: "https://example.com", GRAFANA_API_TOKEN: secretValue },
      });
      assert.equal(result.ok, true);
      const serialized = JSON.stringify(result);
      assert.ok(!serialized.includes(secretValue));
      assert.ok(result.checks.some((c) => c.name === "mcp-env" && c.detail.includes("observability-grafana")));
      assert.ok(result.checks.some((c) => c.name === "ide-hooks" && c.status === "UNVERIFIED"));
      assert.ok(result.checks.some((c) => c.name === "context" && c.status === "UNVERIFIED"));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("diagnoseHooks", () => {
  it("reports runtime, hook states, direct test output, and matching log lines cleanly", () => {
    const tmp = makeTempDir();
    const fakeHome = path.join(tmp, "home");
    try {
      const scriptPath = path.join(fakeHome, ".copilot", "scripts", "hook-guard.mjs");
      writeFile(fakeHome, ".copilot/scripts/hook-guard.mjs", 'process.stdout.write("{}\\n");\n');
      writeFile(
        fakeHome,
        ".copilot/hooks/federated-ai-skills.json",
        JSON.stringify({
          version: 1,
          hooks: {
            preToolUse: [
              {
                type: "command",
                bash: `node "${scriptPath}" --dialect copilot --event PreToolUse`,
                powershell: `node "${scriptPath}" --dialect copilot --event PreToolUse`,
              },
            ],
          },
        }),
      );
      writeFile(
        fakeHome,
        ".copilot/logs/process-1.log",
        "info ok\nERROR preToolUse hook failed: node not recognized\n",
      );
      writeFile(
        fakeHome,
        "AppData/Local/Microsoft/VisualStudio/CopilotCli/hooks/federated-ai-skills.json.bak",
        "{}",
      );

      const report = diagnoseHooks({
        homeDir: fakeHome,
        localAppData: path.join(fakeHome, "AppData", "Local"),
        root: tmp,
      });
      const copilot = report.configs.find((c) => c.id === "copilot");
      const vs = report.configs.find((c) => c.id === "visual-studio-copilot");
      assert.equal(copilot.state, "ACTIVE");
      assert.equal(copilot.directTest.status, 0);
      assert.equal(copilot.directTest.stdout, "{}");
      assert.equal(copilot.missingHelpers.length, 14);
      assert.ok(copilot.missingHelpers.includes("hook-input.mjs"));
      assert.ok(copilot.missingHelpers.includes("hook-protocols.mjs"));
      assert.ok(copilot.missingHelpers.includes("hook-remediation.mjs"));
      assert.ok(copilot.missingHelpers.includes("hook-safety.mjs"));
      assert.ok(copilot.missingHelpers.includes("hook-state.mjs"));
      assert.ok(copilot.missingHelpers.includes("hook-stop.mjs"));
      assert.ok(copilot.missingHelpers.includes("hook-telemetry.mjs"));
      assert.equal(vs.state, "DISABLED");

      const text = formatDiagnoseHooks(report);
      assert.match(text, /=== Federated Hooks Diagnostic ===/);
      assert.match(text, /directTest: exit=0/);
      assert.match(text, /preToolUse hook failed/);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("checkInstallParity and collectInsights", () => {
  it("detects cross-IDE sync parity and flags hash or catalogVersion drift", () => {
    const tmp = makeTempDir();
    const fakeHome = path.join(tmp, "home");
    try {
      writeFile(fakeHome, ".agents/scripts/hook-guard.mjs", "console.log('v1');\n");
      writeFile(fakeHome, ".agents/federated-catalog.json", JSON.stringify({ catalogVersion: "1.9.0" }));
      writeFile(fakeHome, ".copilot/scripts/hook-guard.mjs", "console.log('v1');\r\n");
      writeFile(fakeHome, ".copilot/federated-catalog.json", JSON.stringify({ catalogVersion: "1.9.0" }));

      const synced = checkInstallParity({ homeDir: fakeHome });
      assert.equal(synced.ok, true);
      assert.equal(synced.drifted, false);
      assert.equal(synced.installations.length, 2);

      // Drift in .gemini/config
      writeFile(fakeHome, ".gemini/config/scripts/hook-guard.mjs", "console.log('old');\n");
      writeFile(fakeHome, ".gemini/config/federated-catalog.json", JSON.stringify({ catalogVersion: "1.8.0" }));

      const drifted = checkInstallParity({ homeDir: fakeHome });
      assert.equal(drifted.ok, false);
      assert.equal(drifted.drifted, true);
      assert.equal(drifted.installations.length, 3);

      const doctorRes = runDoctor({ root: tmp, homeDir: fakeHome, localAppData: path.join(fakeHome, "AppData", "Local") });
      const parityCheck = doctorRes.checks.find((c) => c.name === "sync-parity");
      assert.equal(parityCheck?.status, "WARN");
      assert.match(parityCheck?.detail ?? "", /Cross-IDE drift detected/);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("aggregates hooks, runs, recurring signals, and parity into a single --insights panel", async () => {
    const tmp = makeTempDir();
    const fakeHome = path.join(tmp, "home");
    const artifactsDir = path.join(tmp, "artifacts");
    try {
      writeFile(tmp, "catalog.json", JSON.stringify({ catalogVersion: "2.0.0", skills: [{ name: "pr-reviewer" }], agents: [] }));
      writeFile(fakeHome, ".agents/scripts/hook-guard.mjs", "// same\n");
      writeFile(fakeHome, ".agents/federated-catalog.json", JSON.stringify({ catalogVersion: "2.0.0" }));
      writeFile(
        artifactsDir,
        "_hook-events.jsonl",
        [
          ...Array.from({ length: 6 }, () => JSON.stringify({ dialect: "copilot", guard: "hygiene-check", decision: "warn", repo: "svc-a" })),
          ...Array.from({ length: 8 }, () => JSON.stringify({ dialect: "copilot", guard: "strategic-compact", decision: "warn", repo: "svc-a" })),
          JSON.stringify({ dialect: "copilot", guard: "evidence-gate", decision: "warn", repo: "svc-b" }),
        ].join("\n") + "\n",
      );
      writeFile(
        artifactsDir,
        "_runs.jsonl",
        `${JSON.stringify({ pipeline: "pr-reviewer", risk: "HIGH", verdict: "REQUEST_CHANGES", rounds: 2, repo: "svc-a" })}\n`,
      );

      const report = await collectInsights({ root: tmp, homeDir: fakeHome, repo: "svc-a", baseDir: artifactsDir, cwd: tmp });
      assert.equal(report.scope, "svc-a");
      assert.equal(report.catalogVersion, "2.0.0");
      assert.equal(report.hooks.totalInterventions, 14);
      assert.equal(report.hooks.actionableGuards["hygiene-check"], 6);
      assert.equal(report.hooks.advisoryGuards["strategic-compact"], 8);
      assert.equal(report.runs.totalRuns, 1);
      assert.equal(report.feedbackCandidates.length, 1);
      assert.equal(report.feedbackCandidates[0].component, "hygiene-check");
      assert.ok(report.recommendations.some((r) => r.includes("hygiene-check")));
      assert.ok(report.recommendations.some((r) => r.includes("--ack-signals --repo svc-a")));

      const text = formatInsights(report);
      assert.match(text, /=== Federated AI Skills Insights \[scope=svc-a\]/);
      assert.match(text, /\[actionable\] hygiene-check: 6/);
      assert.match(text, /pr-reviewer: runs=1/);
      assert.match(text, /\[OK\] 1 installation\(s\) in sync/);
      assert.match(text, /--- Actionable Recommendations \(/);

      writeFile(
        artifactsDir,
        "_signal-ack.json",
        JSON.stringify({ repos: { "svc-a": "2026-12-29T00:00:00.000Z" } }),
      );
      const afterAck = await collectInsights({ root: tmp, homeDir: fakeHome, repo: "svc-a", baseDir: artifactsDir, cwd: tmp });
      assert.equal(afterAck.acknowledgedAt, "2026-12-29T00:00:00.000Z");
      assert.equal(afterAck.hooks.totalInterventions, 14);
      assert.equal(afterAck.feedbackCandidates.length, 0);
      assert.match(formatInsights(afterAck), /Signals acknowledged up to: 2026-12-29T00:00:00.000Z/);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("marks repo-copilot N/A in global install, flags pwshTest > 1500ms, and filters stale log timeouts", async () => {
    const tmp = makeTempDir();
    const fakeHome = path.join(tmp, "home");
    const globalRoot = path.join(fakeHome, ".agents");
    const artifactsDir = path.join(tmp, "artifacts");
    try {
      fs.mkdirSync(globalRoot, { recursive: true });
      fs.mkdirSync(artifactsDir, { recursive: true });
      writeFile(globalRoot, "catalog.json", JSON.stringify({ catalogVersion: "2.0.0" }));

      const diag = diagnoseHooks({ homeDir: fakeHome, root: globalRoot, scanLogs: false });
      const repoCopilot = diag.configs.find((c) => c.id === "repo-copilot");
      assert.ok(repoCopilot);
      assert.equal(repoCopilot.state, "N/A (global install)");

      const formatted = formatDiagnoseHooks({
        runtime: { platform: "win32", nodeVersion: "v22.0.0", nodeExecPath: "node.exe", nodeInPath: "node.exe", pwshPath: "pwsh", pwshVersion: "7.4", winPowerShellPath: null, bashPath: "bash" },
        configs: [
          {
            id: "copilot",
            state: "ACTIVE",
            file: "hooks.json",
            version: 1,
            scriptPath: "hook-guard.mjs",
            scriptExists: true,
            missingHelpers: [],
            powershell: "node hook-guard.mjs",
            directTest: { status: 0, ms: 300, stdout: "{}", stderr: "" },
            pwshTest: { status: 0, ms: 2400, stdout: "{}", stderr: "" },
          },
        ],
        logs: [],
      });
      assert.match(formatted, /pwshTest:.*\[WARN: slow/);

      const recentTs = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
      const staleTs = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();
      writeFile(
        fakeHome,
        ".copilot/logs/process-1.log",
        [
          `${staleTs} [WARNING] [rust:hooks] preToolUse hook timed out`,
          `${recentTs} [WARNING] [rust:hooks] postToolUse hook timed out`,
        ].join("\n") + "\n",
      );

      const ins = await collectInsights({ root: globalRoot, homeDir: fakeHome, baseDir: artifactsDir, cwd: globalRoot });
      assert.ok(ins.recommendations.some((r) => r.includes("Detected 1 hook timeout warning(s)")));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("checks MCP server registration across IDE configs and flags missing servers", () => {
    const tmp = makeTempDir();
    const fakeHome = path.join(tmp, "home");
    try {
      writeFile(
        fakeHome,
        ".agents/mcp-config.json",
        JSON.stringify({ mcpServers: { "mcp-jira": { command: "node", args: [] }, "mcp-git-hosting": { command: "node", args: [] } } }),
      );
      writeFile(
        fakeHome,
        ".copilot/mcp-config.json",
        JSON.stringify({ mcpServers: { "mcp-jira": { command: "node", args: [] } } }),
      );

      const partial = checkMcpRegistration({ homeDir: fakeHome, root: tmp });
      assert.equal(partial.inspectedFiles, 1);
      assert.deepEqual(partial.registeredServers, ["mcp-jira"]);
      assert.deepEqual(partial.missingServers, ["mcp-git-hosting"]);

      writeFile(
        fakeHome,
        ".cursor/mcp.json",
        JSON.stringify({ mcpServers: { "mcp-git-hosting": { command: "node", args: [] } } }),
      );
      const complete = checkMcpRegistration({ homeDir: fakeHome, root: tmp });
      assert.equal(complete.inspectedFiles, 2);
      assert.deepEqual(complete.missingServers, []);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("computes advisory skill ROI report with unused high-cost prune candidates sorted descending", () => {
    const report = computeSkillRoiReport({
      skills: [
        { name: "small-unused", frontmatterTokens: 60 },
        { name: "used-heavy", frontmatterTokens: 250 },
        { name: "unused-mid", frontmatterTokens: 140 },
        { name: "unused-heavy", frontmatterTokens: 220 },
      ],
      usageBySkill: { "used-heavy": 3 },
      minBaselineTokens: 100,
    });

    assert.equal(report.totalSkills, 4);
    assert.equal(report.totalFrontmatterTokens, 670);
    assert.deepEqual(
      report.pruneCandidates.map((c) => c.skill),
      ["unused-heavy", "unused-mid"],
    );
    assert.equal(report.pruneCandidates[0].estimatedFrontmatterTokens, 220);
    assert.equal(report.pruneCandidates[1].recentInvocations, 0);
  });

  it("nudges weekly update checks offline without running in CI", () => {
    const tmp = makeTempDir();
    try {
      const cachePath = path.join(tmp, ".last-update-check");
      assert.equal(checkWeeklyUpdateNudge({ cachePath, env: { CI: "true" } }).shouldNudge, false);
      assert.equal(checkWeeklyUpdateNudge({ cachePath, env: {} }).reason, "never_checked");

      const now = Date.now();
      fs.writeFileSync(cachePath, new Date(now - 2 * 24 * 60 * 60 * 1000).toISOString(), "utf8");
      assert.equal(checkWeeklyUpdateNudge({ cachePath, nowMs: now, env: {} }).shouldNudge, false);

      fs.writeFileSync(cachePath, new Date(now - 10 * 24 * 60 * 60 * 1000).toISOString(), "utf8");
      const stale = checkWeeklyUpdateNudge({ cachePath, nowMs: now, env: {} });
      assert.equal(stale.shouldNudge, true);
      assert.equal(stale.reason, "stale");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("renders Skill ROI Prune Candidates inside formatInsights when present", () => {
    const out = formatInsights({
      scope: "all",
      catalogVersion: "2.3.0",
      sources: { telemetryPath: "h.jsonl", runsLogPath: "r.jsonl" },
      hooks: { totalInterventions: 0, actionableGuards: {}, advisoryGuards: {} },
      runs: { totalRuns: 1, byPipeline: {} },
      feedbackCandidates: [],
      parity: { installations: [], drifted: false },
      roi: { pruneCandidates: [{ skill: "legacy-unused", estimatedFrontmatterTokens: 180, recentInvocations: 0 }] },
    });
    assert.match(out, /Skill ROI Prune Candidates \(1\)/);
    assert.match(out, /legacy-unused \(~180 tok, 0 recent runs\)/);
  });
});


