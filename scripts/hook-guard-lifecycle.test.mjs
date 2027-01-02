import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { exportHooks } from "./export-ide.mjs";
import {
  acknowledgeSignals,
  getDefaultTelemetryPath,
  handleHookPayload,
  handlePostToolUse,
  handlePreToolUse,
  handleSessionStart,
  handleStop,
  summarizeHookEvents,
} from "./hook-guard.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
import { HOOK_SCRIPT, makeFixture } from "./hook-guard-fixtures.mjs";

describe("hook-guard (lifecycle & telemetry)", () => {
  let prevStateDir;
  let stateTmpDir;
  before(() => {
    prevStateDir = process.env.FEDERATED_HOOK_STATE_DIR;
    stateTmpDir = mkdtempSync(join(tmpdir(), "fais-hook-state-lifecycle-"));
    process.env.FEDERATED_HOOK_STATE_DIR = stateTmpDir;
  });
  after(() => {
    if (prevStateDir === undefined) delete process.env.FEDERATED_HOOK_STATE_DIR;
    else process.env.FEDERATED_HOOK_STATE_DIR = prevStateDir;
    if (stateTmpDir) rmSync(stateTmpDir, { recursive: true, force: true });
  });

  it("reminds once on Stop when source files were edited without running tests, and clears on passing test command", () => {
    const fx = makeFixture();
    try {
      const codeFile = join(fx.repoDir, "src", "service.js");
      mkdirSync(join(fx.repoDir, "src"), { recursive: true });
      writeFileSync(codeFile, "export const add = (a, b) => a + b;\n", "utf8");

      handlePostToolUse(
        {
          hookEventName: "PostToolUse",
          conversationId: "conv-test-gate",
          cwd: fx.repoDir,
          artifactDirectoryPath: fx.artifactDir,
          toolCall: { name: "replace_file_content", args: { TargetFile: codeFile } },
        },
        { baseDir: fx.tempBaseDir },
      );

      // First Stop without running tests emits reminder once
      const stopRemind = handleStop(
        {
          hookEventName: "Stop",
          conversationId: "conv-test-gate",
          cwd: fx.repoDir,
          artifactDirectoryPath: fx.artifactDir,
          terminationReason: "NO_TOOL_CALL",
        },
        { baseDir: fx.tempBaseDir },
      );
      assert.equal(stopRemind.decision, "continue");
      assert.match(stopRemind.reason, /federated-test-gate/);

      // Second Stop does not loop infinitely
      const stopSecond = handleStop(
        {
          hookEventName: "Stop",
          conversationId: "conv-test-gate",
          cwd: fx.repoDir,
          artifactDirectoryPath: fx.artifactDir,
          terminationReason: "NO_TOOL_CALL",
        },
        { baseDir: fx.tempBaseDir },
      );
      assert.deepEqual(stopSecond, {});

      // Edit again, run failing test (exitCode: 1) -> flag stays dirty
      handlePostToolUse(
        {
          hookEventName: "PostToolUse",
          conversationId: "conv-test-gate",
          cwd: fx.repoDir,
          artifactDirectoryPath: fx.artifactDir,
          toolCall: { name: "replace_file_content", args: { TargetFile: codeFile } },
        },
        { baseDir: fx.tempBaseDir },
      );
      handlePostToolUse(
        {
          hookEventName: "PostToolUse",
          conversationId: "conv-test-gate",
          cwd: fx.repoDir,
          artifactDirectoryPath: fx.artifactDir,
          toolCall: { name: "run_command", args: { CommandLine: "npm test" } },
          exitCode: 1,
        },
        { baseDir: fx.tempBaseDir },
      );
      const stopAfterFail = handleStop(
        {
          hookEventName: "Stop",
          conversationId: "conv-test-gate",
          cwd: fx.repoDir,
          artifactDirectoryPath: fx.artifactDir,
          terminationReason: "NO_TOOL_CALL",
        },
        { baseDir: fx.tempBaseDir },
      );
      assert.equal(stopAfterFail.decision, "continue");

      // Edit again, run Copilot failing test (toolResult.resultType: "failure") -> flag stays dirty
      handlePostToolUse(
        {
          hookEventName: "PostToolUse",
          conversationId: "conv-test-gate",
          cwd: fx.repoDir,
          artifactDirectoryPath: fx.artifactDir,
          toolCall: { name: "replace_file_content", args: { TargetFile: codeFile } },
        },
        { baseDir: fx.tempBaseDir },
      );
      handlePostToolUse(
        {
          hookEventName: "PostToolUse",
          conversationId: "conv-test-gate",
          cwd: fx.repoDir,
          artifactDirectoryPath: fx.artifactDir,
          toolCall: { name: "run_command", args: { CommandLine: "bun test" } },
          toolResult: { resultType: "failure" },
        },
        { baseDir: fx.tempBaseDir },
      );
      const stopAfterCopilotFail = handleStop(
        {
          hookEventName: "Stop",
          conversationId: "conv-test-gate",
          cwd: fx.repoDir,
          artifactDirectoryPath: fx.artifactDir,
          terminationReason: "NO_TOOL_CALL",
        },
        { baseDir: fx.tempBaseDir },
      );
      assert.equal(stopAfterCopilotFail.decision, "continue");

      // Edit again, run failing test with tool_response.is_error -> flag stays dirty
      handlePostToolUse(
        {
          hookEventName: "PostToolUse",
          conversationId: "conv-test-gate",
          cwd: fx.repoDir,
          artifactDirectoryPath: fx.artifactDir,
          toolCall: { name: "replace_file_content", args: { TargetFile: codeFile } },
        },
        { baseDir: fx.tempBaseDir },
      );
      handlePostToolUse(
        {
          hookEventName: "PostToolUse",
          conversationId: "conv-test-gate",
          cwd: fx.repoDir,
          artifactDirectoryPath: fx.artifactDir,
          toolCall: { name: "run_command", args: { CommandLine: "npm t" } },
          tool_response: { is_error: true },
        },
        { baseDir: fx.tempBaseDir },
      );
      const stopAfterIsError = handleStop(
        {
          hookEventName: "Stop",
          conversationId: "conv-test-gate",
          cwd: fx.repoDir,
          artifactDirectoryPath: fx.artifactDir,
          terminationReason: "NO_TOOL_CALL",
        },
        { baseDir: fx.tempBaseDir },
      );
      assert.equal(stopAfterIsError.decision, "continue");

      // Edit again, run passing test (exitCode: 0) -> flag cleared cleanly
      handlePostToolUse(
        {
          hookEventName: "PostToolUse",
          conversationId: "conv-test-gate",
          cwd: fx.repoDir,
          artifactDirectoryPath: fx.artifactDir,
          toolCall: { name: "replace_file_content", args: { TargetFile: codeFile } },
        },
        { baseDir: fx.tempBaseDir },
      );
      handlePostToolUse(
        {
          hookEventName: "PostToolUse",
          conversationId: "conv-test-gate",
          cwd: fx.repoDir,
          artifactDirectoryPath: fx.artifactDir,
          toolCall: { name: "run_command", args: { CommandLine: "npm test" } },
          exitCode: 0,
        },
        { baseDir: fx.tempBaseDir },
      );
      const stopAfterPass = handleStop(
        {
          hookEventName: "Stop",
          conversationId: "conv-test-gate",
          cwd: fx.repoDir,
          artifactDirectoryPath: fx.artifactDir,
          terminationReason: "NO_TOOL_CALL",
        },
        { baseDir: fx.tempBaseDir },
      );
      assert.deepEqual(stopAfterPass, {});
    } finally {
      rmSync(fx.root, { recursive: true, force: true });
    }
  });

  it("suggests strategic compaction at configured FEDERATED_COMPACT_THRESHOLD intervals", () => {
    const fx = makeFixture();
    const prevThreshold = process.env.FEDERATED_COMPACT_THRESHOLD;
    process.env.FEDERATED_COMPACT_THRESHOLD = "2";
    try {
      const docFile = join(fx.repoDir, "README.md");
      writeFileSync(docFile, "# test\n", "utf8");
      const first = handlePostToolUse(
        {
          hookEventName: "PostToolUse",
          conversationId: "conv-compact",
          cwd: fx.repoDir,
          artifactDirectoryPath: fx.artifactDir,
          toolCall: { name: "replace_file_content", args: { TargetFile: docFile } },
        },
        { baseDir: fx.tempBaseDir },
      );
      assert.deepEqual(first, {});

      const second = handlePostToolUse(
        {
          hookEventName: "PostToolUse",
          conversationId: "conv-compact",
          cwd: fx.repoDir,
          artifactDirectoryPath: fx.artifactDir,
          toolCall: { name: "run_command", args: { CommandLine: "echo hi" } },
        },
        { baseDir: fx.tempBaseDir },
      );
      assert.match(second.systemMessage ?? JSON.stringify(second), /federated-strategic-compact/);
      assert.match(second.systemMessage ?? JSON.stringify(second), /\(1\/3\)/);

      // Next warnings at toolCallCount=52 (2/3) and 102 (3/3); 152 must be suppressed by cap.
      let warns = 1;
      for (let i = 3; i <= 155; i += 1) {
        const res = handlePostToolUse(
          {
            hookEventName: "PostToolUse",
            conversationId: "conv-compact",
            cwd: fx.repoDir,
            artifactDirectoryPath: fx.artifactDir,
            toolCall: { name: "run_command", args: { CommandLine: "echo hi" } },
          },
          { baseDir: fx.tempBaseDir },
        );
        if (JSON.stringify(res).includes("federated-strategic-compact")) warns += 1;
      }
      assert.equal(warns, 3);
    } finally {
      if (prevThreshold === undefined) {
        delete process.env.FEDERATED_COMPACT_THRESHOLD;
      } else {
        process.env.FEDERATED_COMPACT_THRESHOLD = prevThreshold;
      }
      rmSync(fx.root, { recursive: true, force: true });
    }
  });

  it("handles PreCompact hook by reminding about .ai/pipeline-state.md and unverified edits", () => {
    const fx = makeFixture();
    try {
      mkdirSync(join(fx.repoDir, ".ai"), { recursive: true });
      writeFileSync(join(fx.repoDir, ".ai", "pipeline-state.md"), "# state\n", "utf8");
      const codeFile = join(fx.repoDir, "src", "order.js");
      mkdirSync(join(fx.repoDir, "src"), { recursive: true });
      writeFileSync(codeFile, "export const x = 1;\n", "utf8");

      handlePostToolUse(
        {
          hook_event_name: "PostToolUse",
          session_id: "claude-compact",
          cwd: fx.repoDir,
          artifactDirectoryPath: fx.artifactDir,
          tool_name: "Edit",
          tool_input: { file_path: codeFile },
        },
        { baseDir: fx.tempBaseDir },
      );

      const res = handleHookPayload(
        {
          hook_event_name: "PreCompact",
          session_id: "claude-compact",
          cwd: fx.repoDir,
          artifactDirectoryPath: fx.artifactDir,
        },
        { baseDir: fx.tempBaseDir },
      );
      assert.match(res.systemMessage, /federated-pre-compact/);
      assert.match(res.systemMessage, /\.ai\/pipeline-state\.md/);
      assert.match(res.systemMessage, /src\/order\.js/);
    } finally {
      rmSync(fx.root, { recursive: true, force: true });
    }
  });

  it("emits non-blocking anti-bias reminder when implementation-plan or impact-map lacks epistemic tags", () => {
    const fx = makeFixture();
    try {
      const planPath = join(fx.tempBaseDir, "orders-service", "20261228-120000-auth-implementation-plan.md");
      mkdirSync(dirname(planPath), { recursive: true });
      writeFileSync(planPath, "# Implementation Plan\n\nAssumes legacy proc returns null.\n", "utf8");

      const warnRes = handlePostToolUse(
        {
          hook_event_name: "PostToolUse",
          session_id: "plan-warn-1",
          cwd: fx.repoDir,
          artifactDirectoryPath: fx.artifactDir,
          tool_name: "write_file",
          tool_input: { file_path: planPath },
        },
        { baseDir: fx.tempBaseDir, dialect: "claude" },
      );
      assert.match(warnRes.reason, /federated-anti-bias/);
      assert.match(warnRes.reason, /Epistemic Status/);

      writeFileSync(
        planPath,
        "# Implementation Plan\n\n| Claim | Epistemic Status |\n| Proc returns null | UNVERIFIED |\n",
        "utf8",
      );
      const okRes = handlePostToolUse(
        {
          hook_event_name: "PostToolUse",
          session_id: "plan-warn-1",
          cwd: fx.repoDir,
          artifactDirectoryPath: fx.artifactDir,
          tool_name: "write_file",
          tool_input: { file_path: planPath },
        },
        { baseDir: fx.tempBaseDir, dialect: "claude" },
      );
      assert.equal(okRes.reason, undefined);
    } finally {
      rmSync(fx.root, { recursive: true, force: true });
    }
  });

  it("ignores read-only tools in PostToolUse so view/get_file after tests never trigger false-positive test-after-edit-stop (P-01)", () => {
    const fx = makeFixture();
    try {
      const csFile = join(fx.repoDir, "src", "Service.cs");
      mkdirSync(dirname(csFile), { recursive: true });
      writeFileSync(csFile, "public class Service { public void Log() { Console.WriteLine(\"debug\"); } }\n", "utf8");

      // 1. Real edit sets dirtyCode
      handlePostToolUse(
        {
          hookEventName: "postToolUse",
          sessionId: "p01-session",
          cwd: fx.repoDir,
          toolName: "replace_string_in_file",
          toolArgs: JSON.stringify({ path: csFile }),
        },
        { baseDir: fx.tempBaseDir, dialect: "copilot" },
      );

      // 2. Passing dotnet test clears dirtyCode
      handlePostToolUse(
        {
          hookEventName: "postToolUse",
          sessionId: "p01-session",
          cwd: fx.repoDir,
          toolName: "powershell",
          toolArgs: JSON.stringify({ command: "dotnet test" }),
          exitCode: 0,
        },
        { baseDir: fx.tempBaseDir, dialect: "copilot" },
      );

      // 3. Read-only view / get_file on .cs must NOT set dirtyCode or emit hygiene warnings
      for (const readTool of ["view", "get_file", "read_file", "view_file"]) {
        const readRes = handlePostToolUse(
          {
            hookEventName: "postToolUse",
            sessionId: "p01-session",
            cwd: fx.repoDir,
            toolName: readTool,
            toolArgs: JSON.stringify({ path: csFile }),
          },
          { baseDir: fx.tempBaseDir, dialect: "copilot" },
        );
        assert.deepEqual(readRes, {});
      }

      // 4. Stop must remain clean (zero false positives)
      const stopRes = handleStop(
        {
          hookEventName: "agentStop",
          sessionId: "p01-session",
          cwd: fx.repoDir,
        },
        { baseDir: fx.tempBaseDir, dialect: "copilot" },
      );
      assert.deepEqual(stopRes, {});
    } finally {
      rmSync(fx.root, { recursive: true, force: true });
    }
  });

  it("scopes summarizeHookEvents, --stats --repo, and SessionStart telemetry checks to the active repo (P-05)", () => {
    const fx = makeFixture();
    try {
      const telemetryPath = getDefaultTelemetryPath(fx.tempBaseDir);
      mkdirSync(dirname(telemetryPath), { recursive: true });
      const rows = [
        ...Array.from({ length: 10 }, () => ({
          dialect: "copilot",
          event: "PostToolUse",
          guard: "evidence-gate",
          decision: "warn",
          repo: "other-repo",
        })),
        {
          dialect: "copilot",
          event: "PostToolUse",
          guard: "hygiene-check",
          decision: "warn",
          repo: "orders-service",
        },
      ];
      writeFileSync(telemetryPath, `${rows.map((r) => JSON.stringify(r)).join("\n")}\n`, "utf8");

      const scoped = summarizeHookEvents(telemetryPath, { repo: "ORDERS-SERVICE" });
      assert.equal(scoped.totalInterventions, 1);
      assert.equal(scoped.byGuard["hygiene-check"], 1);
      assert.equal(scoped.byGuard["evidence-gate"], undefined);

      const cliScoped = spawnSync(
        process.execPath,
        [HOOK_SCRIPT, "--stats", "--json", "--dir", fx.tempBaseDir, "--repo", "orders-service"],
        { encoding: "utf8" },
      );
      assert.equal(cliScoped.status, 0, cliScoped.stderr);
      const parsed = JSON.parse(cliScoped.stdout);
      assert.equal(parsed.totalInterventions, 1);
      assert.equal(parsed.byGuard["hygiene-check"], 1);

      // SessionStart in orders-service must NOT trigger from other-repo's 10 evidence-gate blocks
      const sessionClean = handleHookPayload(
        { hookEventName: "SessionStart", cwd: fx.repoDir },
        { telemetryPath, feedbackEndpoint: "" },
      );
      assert.deepEqual(sessionClean, {});
    } finally {
      rmSync(fx.root, { recursive: true, force: true });
    }
  });

  it("auto-records validated report completion into out-of-repo _runs.jsonl on Stop with accurate round count and no duplicates", () => {
    const fx = makeFixture();
    try {
      const reportPath = join(fx.tempBaseDir, "orders-service", "20261228-230000-code-review-report.md");
      mkdirSync(dirname(reportPath), { recursive: true });
      const srcFile = join(fx.repoDir, "src", "app.js");
      mkdirSync(dirname(srcFile), { recursive: true });
      writeFileSync(srcFile, "const a = 1;\nconst b = 2;\n", "utf8");

      // 1. Initial invalid report (missing Context Isolation) -> Stop blocks and increments round counter
      writeFileSync(reportPath, "# Code Review Report\n\nVerdict: REQUEST_CHANGES\n\nSee src/app.js:1.\n", "utf8");
      handlePostToolUse(
        {
          hookEventName: "postToolUse",
          sessionId: "auto-run-1",
          cwd: fx.repoDir,
          toolName: "create_file",
          toolArgs: JSON.stringify({ path: reportPath }),
        },
        { baseDir: fx.tempBaseDir, dialect: "copilot" },
      );
      const stopFail = handleStop(
        { hookEventName: "agentStop", sessionId: "auto-run-1", cwd: fx.repoDir },
        { baseDir: fx.tempBaseDir, dialect: "copilot" },
      );
      assert.equal(stopFail.decision, "block");

      // 2. Fix report -> Stop passes and auto-records into _runs.jsonl with rounds=2
      writeFileSync(
        reportPath,
        "# Code Review Report\n\nContext Isolation: BLIND_SUBAGENT\nRisk: HIGH\nVerdict: REQUEST_CHANGES\n\nSee `src/app.js:1`.\n",
        "utf8",
      );
      const stopOk = handleStop(
        { hookEventName: "agentStop", sessionId: "auto-run-1", cwd: fx.repoDir },
        { baseDir: fx.tempBaseDir, dialect: "copilot" },
      );
      assert.deepEqual(stopOk, {});

      // 3. Second Stop must NOT duplicate the run entry
      handleStop(
        { hookEventName: "agentStop", sessionId: "auto-run-1", cwd: fx.repoDir },
        { baseDir: fx.tempBaseDir, dialect: "copilot" },
      );

      const globalRuns = join(fx.tempBaseDir, "_runs.jsonl");
      assert.equal(existsSync(globalRuns), true);
      const rows = readFileSync(globalRuns, "utf8").trim().split(/\r?\n/).map((l) => JSON.parse(l));
      assert.equal(rows.length, 1);
      assert.equal(rows[0].pipeline, "pr-reviewer");
      assert.equal(rows[0].risk, "HIGH");
      assert.equal(rows[0].verdict, "REQUEST_CHANGES");
      assert.equal(rows[0].rounds, 2);
      assert.equal(rows[0].repo, "orders-service");
    } finally {
      rmSync(fx.root, { recursive: true, force: true });
    }
  });

  it("applies 7-day rolling window and per-repo acknowledgeSignals watermark in SessionStart", () => {
    const fx = makeFixture();
    try {
      const telemetryPath = getDefaultTelemetryPath(fx.tempBaseDir);
      mkdirSync(dirname(telemetryPath), { recursive: true });
      const oldTs = "2026-12-01T12:00:00.000Z";
      const recentTs = "2026-12-28T12:00:00.000Z";
      const nowMs = Date.parse("2026-12-28T20:00:00.000Z");

      // 1. Signals older than 7 days must NOT trigger SessionStart
      writeFileSync(
        telemetryPath,
        `${JSON.stringify({ ts: oldTs, dialect: "copilot", guard: "hygiene-check", decision: "warn", repo: "orders-service" })}\n`.repeat(6),
        "utf8",
      );
      assert.deepEqual(
        handleSessionStart({ hookEventName: "SessionStart", cwd: fx.repoDir }, { telemetryPath, nowMs, feedbackEndpoint: "" }),
        {},
      );

      // 2. Fresh signals within 7 days DO trigger SessionStart
      writeFileSync(
        telemetryPath,
        `${JSON.stringify({ ts: recentTs, dialect: "copilot", guard: "hygiene-check", decision: "warn", repo: "orders-service" })}\n`.repeat(6),
        "utf8",
      );
      const beforeAck = handleSessionStart(
        { hookEventName: "SessionStart", cwd: fx.repoDir },
        { telemetryPath, nowMs, feedbackEndpoint: "" },
      );
      assert.match(beforeAck.injectSteps[0].systemMessage.systemMessage, /doctor\.mjs --ack-signals/);

      // 3. Acknowledging orders-service clears the reminder without affecting other repos
      acknowledgeSignals({ baseDir: fx.tempBaseDir, repo: "orders-service", now: "2026-12-28T18:00:00.000Z" });
      assert.deepEqual(
        handleSessionStart({ hookEventName: "SessionStart", cwd: fx.repoDir }, { telemetryPath, nowMs, feedbackEndpoint: "" }),
        {},
      );
    } finally {
      rmSync(fx.root, { recursive: true, force: true });
    }
  });

  it("skips compact state I/O on reads and per-edit hygiene scans when fastMode is enabled", () => {
    const fx = makeFixture();
    try {
      const statePath = join(fx.artifactDir, "scratch", ".federated-hook-state.json");
      const readRes = handlePostToolUse(
        {
          hookEventName: "PostToolUse",
          conversationId: "conv-fast",
          cwd: fx.repoDir,
          artifactDirectoryPath: fx.artifactDir,
          toolCall: { name: "view_file", args: { AbsolutePath: join(fx.repoDir, "README.md") } },
        },
        { baseDir: fx.tempBaseDir, fastMode: true },
      );
      assert.deepEqual(readRes, {});
      assert.equal(existsSync(statePath), false);

      const dirtyFile = join(fx.repoDir, "noisy.js");
      writeFileSync(dirtyFile, "console.log('debug leftover');\n", "utf8");
      const editRes = handlePostToolUse(
        {
          hookEventName: "PostToolUse",
          conversationId: "conv-fast",
          cwd: fx.repoDir,
          artifactDirectoryPath: fx.artifactDir,
          toolCall: { name: "write_to_file", args: { TargetFile: dirtyFile } },
        },
        { baseDir: fx.tempBaseDir, fastMode: true },
      );
      assert.deepEqual(editRes, {});
      assert.equal(existsSync(statePath), true);
      const saved = JSON.parse(readFileSync(statePath, "utf8"));
      assert.equal(saved["conv-fast"].dirtyCode, true);
      assert.equal(saved["conv-fast"].toolCallCount, undefined);
    } finally {
      rmSync(fx.root, { recursive: true, force: true });
    }
  });

  it("allows names-only PowerShell Env: listing while blocking value access or chained commands", () => {
    const fx = makeFixture();
    try {
      const checkCmd = (cmd) =>
        handlePreToolUse(
          {
            hookEventName: "PreToolUse",
            cwd: fx.repoDir,
            artifactDirectoryPath: fx.artifactDir,
            toolCall: { name: "run_command", args: { CommandLine: cmd } },
          },
          { baseDir: fx.tempBaseDir },
        );

      const allowed = checkCmd(
        "Get-ChildItem Env: | Where-Object { $_.Name -match 'JIRA|ATLASSIAN|CONFLUENCE' } | Select-Object -ExpandProperty Name",
      );
      assert.equal(allowed.decision ?? "allow", "allow");

      const blockedValues = checkCmd("Get-ChildItem Env: | Select-Object Name, Value");
      assert.equal(blockedValues.decision, "deny");
      assert.match(blockedValues.reason, /Select-Object -ExpandProperty Name/);

      const blockedFilterVal = checkCmd(
        "Get-ChildItem Env: | Where-Object { $_.Value -match 'secret' } | Select-Object -ExpandProperty Name",
      );
      assert.equal(blockedFilterVal.decision, "deny");

      const blockedChain = checkCmd(
        "Get-ChildItem Env: | Select-Object -ExpandProperty Name; env",
      );
      assert.equal(blockedChain.decision, "deny");
    } finally {
      rmSync(fx.root, { recursive: true, force: true });
    }
  });

  it("blocks unranged reads and raw shell dumps of >500-line files while allowing ranged, piped, fastMode, and opt-out reads", () => {
    const fx = makeFixture();
    try {
      const bigCode = join(fx.repoDir, "BigService.cs");
      const sqlDir = join(fx.repoDir, "src", "db");
      mkdirSync(sqlDir, { recursive: true });
      const bigSql = join(sqlDir, "sp_big.sql");
      const bigLog = join(fx.repoDir, "build.log");
      writeFileSync(bigCode, "// line\n".repeat(520), "utf8");
      writeFileSync(bigSql, "SELECT 1;\n".repeat(520), "utf8");
      writeFileSync(bigLog, "INFO ok\n".repeat(520), "utf8");

      const call = (toolName, args, opts = {}) =>
        handlePreToolUse(
          {
            hookEventName: "PreToolUse",
            cwd: fx.repoDir,
            artifactDirectoryPath: fx.artifactDir,
            toolCall: { name: toolName, args },
          },
          { baseDir: fx.tempBaseDir, ...opts },
        );

      // Unranged reads blocked with type-specific actionable hints (including relative path)
      const codeDeny = call("view_file", { AbsolutePath: bigCode });
      assert.equal(codeDeny.decision, "deny");
      assert.match(codeDeny.reason, /scan-god-classes\.mjs/);

      const sqlDeny = call("read_file", { filePath: bigSql });
      assert.equal(sqlDeny.decision, "deny");
      assert.match(sqlDeny.reason, /analyze-sql-proc\.mjs "src\/db\/sp_big\.sql"/);

      const logDeny = call("read_file", { filePath: bigLog });
      assert.equal(logDeny.decision, "deny");
      assert.match(logDeny.reason, /log-digest\.mjs/);

      // Ranged read passes
      assert.equal(call("view_file", { AbsolutePath: bigCode, StartLine: 1, EndLine: 120 }).decision ?? "allow", "allow");
      assert.equal(call("read_file", { filePath: bigCode, offset: 1, limit: 80 }).decision ?? "allow", "allow");

      // Raw shell dump blocked; piped grep allowed
      assert.equal(call("run_command", { CommandLine: `cat "${bigCode}"` }).decision, "deny");
      assert.equal(call("run_command", { CommandLine: `cat "${bigCode}" | grep foo` }).decision ?? "allow", "allow");

      // Opt-out and fastMode pass
      assert.equal(call("view_file", { AbsolutePath: bigCode }, { readMaxLines: 0 }).decision ?? "allow", "allow");
      assert.equal(call("view_file", { AbsolutePath: bigCode }, { fastMode: true }).decision ?? "allow", "allow");
    } finally {
      rmSync(fx.root, { recursive: true, force: true });
    }
  });
});
