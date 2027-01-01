import { describe, it } from "node:test";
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
const HOOK_SCRIPT = resolve(__dirname, "hook-guard.mjs");

function makeFixture() {
  const root = mkdtempSync(join(tmpdir(), "fais-hook-"));
  const repoDir = join(root, "orders-service");
  const artifactDir = join(root, "ide-brain", "conv-123");
  const tempBaseDir = join(root, "temp-artifacts");
  mkdirSync(join(repoDir, "src"), { recursive: true });
  mkdirSync(artifactDir, { recursive: true });
  mkdirSync(tempBaseDir, { recursive: true });
  writeFileSync(join(repoDir, "src", "order.js"), "export function createOrder() {\n  return true;\n}\n", "utf8");
  return { root, repoDir, artifactDir, tempBaseDir };
}

describe("hook-guard", () => {
  it("PreToolUse denies audit/review reports written inside IDE internal artifact directory and suggests artifact-path", () => {
    const fx = makeFixture();
    try {
      const now = new Date("2026-12-25T15:30:00Z");
      const resByName = handlePreToolUse(
        {
          hookEventName: "PreToolUse",
          cwd: fx.repoDir,
          artifactDirectoryPath: fx.artifactDir,
          toolCall: {
            name: "write_to_file",
            args: {
              TargetFile: join(fx.artifactDir, "auditoria.md"),
              CodeContent: "# Auditoria de Saúde\n",
            },
          },
        },
        { now, baseDir: fx.tempBaseDir },
      );
      assert.equal(resByName.decision, "deny");
      assert.match(resByName.reason, /federated-report-guard/);
      assert.match(resByName.reason, /20261225-153000-auditoria\.md/);

      const resByContent = handlePreToolUse(
        {
          hookEventName: "PreToolUse",
          cwd: fx.repoDir,
          artifactDirectoryPath: fx.artifactDir,
          toolCall: {
            name: "write_to_file",
            args: {
              TargetFile: join(fx.artifactDir, "summary.md"),
              CodeContent: "# Proactive Application Audit Report\n\nContext Isolation: `SINGLE_SESSION_FALLBACK`\n",
            },
          },
        },
        { now, baseDir: fx.tempBaseDir },
      );
      assert.equal(resByContent.decision, "deny");
      assert.match(resByContent.reason, /20261225-153000-summary\.md/);

      for (const reportName of ["checkout-implementation-plan.md", "oncall-shift-handoff.md"]) {
        const res = handlePreToolUse(
          {
            hookEventName: "PreToolUse",
            cwd: fx.repoDir,
            artifactDirectoryPath: fx.artifactDir,
            toolCall: {
              name: "write_to_file",
              args: {
                TargetFile: join(fx.artifactDir, reportName),
                CodeContent: "# Report\n",
              },
            },
          },
          { now, baseDir: fx.tempBaseDir },
        );
        assert.equal(res.decision, "deny", `Expected deny for ${reportName}`);
      }
    } finally {
      rmSync(fx.root, { recursive: true, force: true });
    }
  });

  it("PreToolUse denies ephemeral generated reports in target Git repo but allows normal IDE artifacts and repo docs", () => {
    const fx = makeFixture();
    try {
      const repoReport = handlePreToolUse(
        {
          hookEventName: "PreToolUse",
          cwd: fx.repoDir,
          artifactDirectoryPath: fx.artifactDir,
          toolCall: {
            name: "write_to_file",
            args: {
              TargetFile: join(fx.repoDir, "app-audit-report.md"),
              CodeContent: "# Proactive Application Audit Report\n",
            },
          },
        },
        { baseDir: fx.tempBaseDir },
      );
      assert.equal(repoReport.decision, "deny");
      assert.match(repoReport.reason, /target Git repository/);

      // Allowed: target path already under configured temp base dir
      const validTempPath = join(fx.tempBaseDir, "orders-service", "20261225-153000-app-audit-report.md");
      assert.equal(
        handlePreToolUse(
          {
            hookEventName: "PreToolUse",
            cwd: fx.repoDir,
            artifactDirectoryPath: fx.artifactDir,
            toolCall: {
              name: "write_to_file",
              args: { TargetFile: validTempPath, CodeContent: "# Proactive Application Audit Report\n" },
            },
          },
          { baseDir: fx.tempBaseDir },
        ).decision,
        "allow",
      );

      // Allowed: native IDE planning artifacts & scratch files
      for (const allowedFile of [
        join(fx.artifactDir, "implementation_plan.md"),
        join(fx.artifactDir, "task.md"),
        join(fx.artifactDir, "walkthrough.md"),
        join(fx.artifactDir, "scratch", "audit-notes.md"),
        join(fx.repoDir, "docs", "adr", "0001-audit-trail.md"),
        join(fx.repoDir, "src", "audit.ts"),
      ]) {
        assert.equal(
          handlePreToolUse(
            {
              hookEventName: "PreToolUse",
              cwd: fx.repoDir,
              artifactDirectoryPath: fx.artifactDir,
              toolCall: {
                name: "write_to_file",
                args: { TargetFile: allowedFile, CodeContent: "# Notes\n" },
              },
            },
            { baseDir: fx.tempBaseDir },
          ).decision,
          "allow",
          `Expected allow for ${allowedFile}`,
        );
      }
    } finally {
      rmSync(fx.root, { recursive: true, force: true });
    }
  });

  it("PostToolUse and Stop enforce verify-evidence on saved audit reports and respect continuationActive loop guard", () => {
    const fx = makeFixture();
    try {
      const reportPath = join(fx.tempBaseDir, "orders-service", "20261225-153000-app-audit-report.md");
      mkdirSync(dirname(reportPath), { recursive: true });

      // Write an invalid report (missing Context Isolation + nonexistent file citation)
      writeFileSync(
        reportPath,
        "# Proactive Application Audit Report\n\nSee `src/missing.js:99` for details.\n",
        "utf8",
      );

      const postFail = handlePostToolUse(
        {
          hookEventName: "PostToolUse",
          conversationId: "conv-1",
          cwd: fx.repoDir,
          artifactDirectoryPath: fx.artifactDir,
          toolCall: { name: "write_to_file", args: { TargetFile: reportPath } },
        },
        { baseDir: fx.tempBaseDir },
      );
      assert.match(postFail.overwriteResult, /EVIDENCE VERIFICATION FAILED|Evidence verification FAILED/);
      assert.match(postFail.overwriteResult, /src\/missing\.js:99/);

      // Stop blocks normal completion once when report is still invalid
      const stopContinue = handleStop({
        hookEventName: "Stop",
        conversationId: "conv-1",
        cwd: fx.repoDir,
        artifactDirectoryPath: fx.artifactDir,
        terminationReason: "NO_TOOL_CALL",
        continuationActive: false,
      });
      assert.equal(stopContinue.decision, "continue");
      assert.match(stopContinue.reason, /federated-evidence-gate/);

      // Loop guard: when continuationActive is true, Stop never blocks again
      const stopGuarded = handleStop({
        hookEventName: "Stop",
        conversationId: "conv-1",
        cwd: fx.repoDir,
        artifactDirectoryPath: fx.artifactDir,
        terminationReason: "NO_TOOL_CALL",
        continuationActive: true,
      });
      assert.deepEqual(stopGuarded, {});

      // Fix the report so it passes verify-evidence.mjs
      writeFileSync(
        reportPath,
        "# Proactive Application Audit Report\n\n| **Context Isolation** | `SINGLE_SESSION_FALLBACK` |\n\nObserved in `src/order.js:1`.\n",
        "utf8",
      );

      const postPass = handlePostToolUse(
        {
          hookEventName: "PostToolUse",
          conversationId: "conv-1",
          cwd: fx.repoDir,
          artifactDirectoryPath: fx.artifactDir,
          toolCall: { name: "write_to_file", args: { TargetFile: reportPath } },
        },
        { baseDir: fx.tempBaseDir },
      );
      assert.deepEqual(postPass, {});

      const stopPass = handleStop({
        hookEventName: "Stop",
        conversationId: "conv-1",
        cwd: fx.repoDir,
        artifactDirectoryPath: fx.artifactDir,
        terminationReason: "NO_TOOL_CALL",
        continuationActive: false,
      });
      assert.deepEqual(stopPass, {});
    } finally {
      rmSync(fx.root, { recursive: true, force: true });
    }
  });

  it("Stop circuit breaker stops looping after MAX_REPORT_STOP_ROUNDS persistent evidence errors", () => {
    const fx = makeFixture();
    try {
      const reportPath = join(fx.tempBaseDir, "repo", "20261229-090000-code-review-report.md");
      mkdirSync(join(fx.tempBaseDir, "repo"), { recursive: true });
      writeFileSync(reportPath, "# Review\nMissing context isolation.\n", "utf8");

      handlePostToolUse(
        {
          hookEventName: "PostToolUse",
          conversationId: "conv-cb",
          cwd: fx.repoDir,
          artifactDirectoryPath: fx.artifactDir,
          toolCall: { name: "write_to_file", args: { TargetFile: reportPath } },
        },
        { baseDir: fx.tempBaseDir },
      );

      const payload = {
        hookEventName: "Stop",
        conversationId: "conv-cb",
        cwd: fx.repoDir,
        artifactDirectoryPath: fx.artifactDir,
        terminationReason: "NO_TOOL_CALL",
        continuationActive: false,
      };

      const round1 = handleStop(payload, { baseDir: fx.tempBaseDir });
      assert.equal(round1.decision, "continue");
      assert.match(round1.reason, /attempt 1\/2/);

      const round2 = handleStop(payload, { baseDir: fx.tempBaseDir });
      assert.equal(round2.decision, "continue");
      assert.match(round2.reason, /attempt 2\/2/);

      // 3rd Stop trips circuit breaker, clears stale report state, and allows completion
      const round3 = handleStop(payload, { baseDir: fx.tempBaseDir });
      assert.deepEqual(round3, {});

      // Subsequent Stop does not re-trigger on the cleared report
      const round4 = handleStop(payload, { baseDir: fx.tempBaseDir });
      assert.deepEqual(round4, {});
    } finally {
      rmSync(fx.root, { recursive: true, force: true });
    }
  });

  it("PostToolUse skips verify-evidence on non-critical reports (e.g., postmortem) and checks .bpmn files", () => {
    const fx = makeFixture();
    try {
      const postmortemPath = join(fx.tempBaseDir, "orders-service", "20261225-153000-postmortem.md");
      mkdirSync(dirname(postmortemPath), { recursive: true });
      writeFileSync(postmortemPath, "# Incident Postmortem\n\nTimeline summary.\n", "utf8");
      assert.deepEqual(
        handlePostToolUse(
          {
            hookEventName: "PostToolUse",
            cwd: fx.repoDir,
            artifactDirectoryPath: fx.artifactDir,
            toolCall: { name: "write_to_file", args: { TargetFile: postmortemPath } },
          },
          { baseDir: fx.tempBaseDir },
        ),
        {},
      );

      const badBpmnPath = join(fx.repoDir, "process.bpmn");
      writeFileSync(
        badBpmnPath,
        '<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"><bpmn:process id="p1"><bpmn:startEvent id="dup"/><bpmn:endEvent id="dup"/></bpmn:process></bpmn:definitions>',
        "utf8",
      );
      const bpmnRes = handlePostToolUse(
        {
          hookEventName: "PostToolUse",
          cwd: fx.repoDir,
          artifactDirectoryPath: fx.artifactDir,
          toolCall: { name: "write_to_file", args: { TargetFile: badBpmnPath } },
        },
        { baseDir: fx.tempBaseDir },
      );
      assert.match(bpmnRes.overwriteResult, /federated-bpmn-guard/);
      assert.match(bpmnRes.overwriteResult, /Duplicate id 'dup'/);
    } finally {
      rmSync(fx.root, { recursive: true, force: true });
    }
  });

  it("SessionStart injects auto-resume reminder only when .ai/pipeline-state.md or .ai/active-story.md exists", () => {
    const fx = makeFixture();
    try {
      const emptyTelemetry = join(fx.tempBaseDir, "missing-telemetry.jsonl");
      assert.deepEqual(
        handleSessionStart({ hookEventName: "SessionStart", cwd: fx.repoDir }, { telemetryPath: emptyTelemetry, feedbackEndpoint: "" }),
        {},
      );

      mkdirSync(join(fx.repoDir, ".ai"), { recursive: true });
      writeFileSync(join(fx.repoDir, ".ai", "pipeline-state.md"), "# Pipeline State\n", "utf8");
      writeFileSync(join(fx.repoDir, ".ai", "lessons.md"), "# Local Lessons\n", "utf8");
      writeFileSync(
        join(fx.repoDir, ".ai", "runs.jsonl"),
        `${JSON.stringify({ pipeline: "pr-reviewer", verdict: "ABORTED", rounds: 1 })}\n`.repeat(2),
        "utf8",
      );

      const resNoEndpoint = handleHookPayload(
        { hookEventName: "SessionStart", cwd: fx.repoDir },
        { telemetryPath: emptyTelemetry, feedbackEndpoint: "" },
      );
      assert.equal(Array.isArray(resNoEndpoint.injectSteps), true);
      const msgNoEndpoint = resNoEndpoint.injectSteps[0].systemMessage.systemMessage;
      assert.match(msgNoEndpoint, /\.ai\/pipeline-state\.md/);
      assert.match(msgNoEndpoint, /\.ai\/lessons\.md/);
      assert.match(msgNoEndpoint, /context-curator/);

      const resWithEndpoint = handleHookPayload(
        { hookEventName: "SessionStart", cwd: fx.repoDir },
        { telemetryPath: emptyTelemetry, feedbackEndpoint: "https://relay.example.com/feedback" },
      );
      const msgWithEndpoint = resWithEndpoint.injectSteps[0].systemMessage.systemMessage;
      assert.match(msgWithEndpoint, /feedback-reporter\.mjs preview --json/);
      assert.match(msgWithEndpoint, /ask the user before `send/);
    } finally {
      rmSync(fx.root, { recursive: true, force: true });
    }
  });

  it("CLI handles real stdin/stdout JSON contract and fails open on malformed input", () => {
    const fx = makeFixture();
    try {
      const payload = JSON.stringify({
        hookEventName: "PreToolUse",
        cwd: fx.repoDir,
        artifactDirectoryPath: fx.artifactDir,
        toolCall: {
          name: "write_to_file",
          args: {
            TargetFile: join(fx.artifactDir, "app-audit-report.md"),
            CodeContent: "# Proactive Application Audit Report\n",
          },
        },
      });
      const proc = spawnSync(process.execPath, [HOOK_SCRIPT], {
        input: payload,
        encoding: "utf8",
      });
      assert.equal(proc.status, 0);
      const out = JSON.parse(proc.stdout);
      assert.equal(out.decision, "deny");

      const badProc = spawnSync(process.execPath, [HOOK_SCRIPT], {
        input: "{not-valid-json",
        encoding: "utf8",
      });
      assert.equal(badProc.status, 0);
      assert.deepEqual(JSON.parse(badProc.stdout), {});
    } finally {
      rmSync(fx.root, { recursive: true, force: true });
    }
  });

  it("PreToolUse safety guard blocks hardcoded secrets and theater tests, and forces HITL on high-risk files & commands", () => {
    const fx = makeFixture();
    try {
      const fakeAwsKey = ["AKIA", "0123456789ABCDEF"].join("");
      const secretRes = handlePreToolUse(
        {
          hookEventName: "PreToolUse",
          cwd: fx.repoDir,
          toolCall: {
            name: "replace_file_content",
            args: {
              TargetFile: join(fx.repoDir, "src", "config.js"),
              ReplacementContent: `const key = "${fakeAwsKey}";\n`,
            },
          },
        },
        { only: "safety" },
      );
      assert.equal(secretRes.decision, "deny");
      assert.match(secretRes.reason, /hardcoded secret/i);

      const theaterRes = handlePreToolUse(
        {
          hookEventName: "PreToolUse",
          cwd: fx.repoDir,
          toolCall: {
            name: "write_to_file",
            args: {
              TargetFile: join(fx.repoDir, "src", "order.test.js"),
              CodeContent: "it('passes', () => { expect(true).toBe(true); });\n",
            },
          },
        },
        { only: "safety" },
      );
      assert.equal(theaterRes.decision, "deny");
      assert.match(theaterRes.reason, /Theater test/i);

      for (const riskyRel of [
        "contracts/orders.openapi.yaml",
        "migrations/001_alter_orders.sql",
        "workflows/checkout.bpmn",
        "infra/main.tf",
        "deploy/values.prod.yaml",
      ]) {
        const hitlRes = handlePreToolUse(
          {
            hookEventName: "PreToolUse",
            cwd: fx.repoDir,
            toolCall: {
              name: "write_to_file",
              args: {
                TargetFile: join(fx.repoDir, riskyRel),
                CodeContent: "content: safe\n",
              },
            },
          },
          { only: "safety" },
        );
        assert.equal(hitlRes.decision, "force_ask", `Expected force_ask for ${riskyRel}`);
        assert.match(hitlRes.reason, /High-risk domain edit/);
      }

      for (const riskyCmd of [
        "git push origin main --force",
        "git reset --hard HEAD~1",
        "psql -c 'DROP TABLE orders;'",
        "kubectl delete deployment orders",
        "terraform destroy -auto-approve",
      ]) {
        const cmdRes = handlePreToolUse(
          {
            hookEventName: "PreToolUse",
            cwd: fx.repoDir,
            toolCall: {
              name: "run_command",
              args: { CommandLine: riskyCmd },
            },
          },
          { only: "safety" },
        );
        assert.equal(cmdRes.decision, "force_ask", `Expected force_ask for: ${riskyCmd}`);
      }

      const safeCmd = handlePreToolUse(
        {
          hookEventName: "PreToolUse",
          cwd: fx.repoDir,
          toolCall: { name: "run_command", args: { CommandLine: "npm test" } },
        },
        { only: "safety" },
      );
      assert.equal(safeCmd.decision, "allow");
    } finally {
      rmSync(fx.root, { recursive: true, force: true });
    }
  });

  it("PostToolUse surfaces single-file hygiene warnings (DateTime.Now / coverage suppressions) on workspace edits", () => {
    const fx = makeFixture();
    try {
      const csPath = join(fx.repoDir, "src", "OrderClock.cs");
      writeFileSync(
        csPath,
        "[ExcludeFromCodeCoverage]\npublic class OrderClock { public DateTime Now() => DateTime.Now; }\n",
        "utf8",
      );
      const res = handlePostToolUse(
        {
          hookEventName: "PostToolUse",
          cwd: fx.repoDir,
          artifactDirectoryPath: fx.artifactDir,
          toolCall: { name: "write_to_file", args: { TargetFile: csPath } },
        },
        { baseDir: fx.tempBaseDir },
      );
      assert.match(res.overwriteResult, /federated-hygiene-guard/);
      assert.match(res.overwriteResult, /ExcludeFromCodeCoverage/);
      assert.match(res.overwriteResult, /DateTime\.Now/);

      const cleanPath = join(fx.repoDir, "src", "clean.js");
      writeFileSync(cleanPath, "export const nowUtc = () => new Date().toISOString();\n", "utf8");
      assert.deepEqual(
        handlePostToolUse(
          {
            hookEventName: "PostToolUse",
            cwd: fx.repoDir,
            artifactDirectoryPath: fx.artifactDir,
            toolCall: { name: "write_to_file", args: { TargetFile: cleanPath } },
          },
          { baseDir: fx.tempBaseDir },
        ),
        {},
      );
    } finally {
      rmSync(fx.root, { recursive: true, force: true });
    }
  });

  it("translates Claude Code snake_case payloads to official Claude Code hook JSON responses", () => {
    const fx = makeFixture();
    try {
      const denyRes = handleHookPayload(
        {
          hook_event_name: "PreToolUse",
          session_id: "sess-1",
          cwd: fx.repoDir,
          tool_name: "Write",
          tool_input: {
            file_path: join(fx.repoDir, "app-audit-report.md"),
            content: "# Proactive Application Audit Report\n",
          },
        },
        { baseDir: fx.tempBaseDir },
      );
      assert.equal(denyRes.hookSpecificOutput.hookEventName, "PreToolUse");
      assert.equal(denyRes.hookSpecificOutput.permissionDecision, "deny");
      assert.match(denyRes.hookSpecificOutput.permissionDecisionReason, /federated-report-guard/);

      const askRes = handleHookPayload({
        hook_event_name: "PreToolUse",
        session_id: "sess-1",
        cwd: fx.repoDir,
        tool_name: "Bash",
        tool_input: { command: "git push -f origin main" },
      });
      assert.equal(askRes.hookSpecificOutput.permissionDecision, "ask");

      const allowRes = handleHookPayload({
        hook_event_name: "PreToolUse",
        session_id: "sess-1",
        cwd: fx.repoDir,
        tool_name: "Bash",
        tool_input: { command: "npm test" },
      });
      assert.deepEqual(allowRes, {});

      mkdirSync(join(fx.repoDir, ".ai"), { recursive: true });
      writeFileSync(join(fx.repoDir, ".ai", "active-story.md"), "# PROJ-42\n", "utf8");
      const startRes = handleHookPayload({
        hook_event_name: "SessionStart",
        session_id: "sess-1",
        cwd: fx.repoDir,
      });
      assert.equal(startRes.hookSpecificOutput.hookEventName, "SessionStart");
      assert.match(startRes.hookSpecificOutput.additionalContext, /\.ai\/active-story\.md/);
    } finally {
      rmSync(fx.root, { recursive: true, force: true });
    }
  });

  it("supports Cursor (v1) and Codex (--dialect codex mapping ask -> deny) protocols", () => {
    const fx = makeFixture();
    try {
      const cursorAsk = handleHookPayload(
        {
          hook_event_name: "beforeShellExecution",
          workspace_roots: [fx.repoDir],
          command: "terraform destroy",
        },
        { baseDir: fx.tempBaseDir },
      );
      assert.equal(cursorAsk.permission, "ask");
      assert.match(cursorAsk.user_message, /federated-safety-guard/);

      const cursorAllow = handleHookPayload(
        {
          hook_event_name: "beforeShellExecution",
          workspace_roots: [fx.repoDir],
          command: "npm test",
        },
        { baseDir: fx.tempBaseDir },
      );
      assert.deepEqual(cursorAllow, { permission: "allow" });

      const codexDeny = handleHookPayload(
        {
          hook_event_name: "PreToolUse",
          session_id: "codex-1",
          cwd: fx.repoDir,
          tool_name: "Bash",
          tool_input: { command: "git reset --hard HEAD~1" },
        },
        { dialect: "codex", baseDir: fx.tempBaseDir },
      );
      assert.equal(codexDeny.hookSpecificOutput.permissionDecision, "deny");
      assert.match(codexDeny.hookSpecificOutput.permissionDecisionReason, /destructive git reset/);

      const codexAllow = handleHookPayload(
        {
          hook_event_name: "PreToolUse",
          session_id: "codex-1",
          cwd: fx.repoDir,
          tool_name: "Bash",
          tool_input: { command: "git status" },
        },
        { dialect: "codex", baseDir: fx.tempBaseDir },
      );
      assert.deepEqual(codexAllow, {});
    } finally {
      rmSync(fx.root, { recursive: true, force: true });
    }
  });

  it("records privacy-safe intervention telemetry and summarizes via --stats --json", () => {
    const fx = makeFixture();
    try {
      handlePreToolUse(
        {
          hookEventName: "PreToolUse",
          cwd: fx.repoDir,
          artifactDirectoryPath: fx.artifactDir,
          toolCall: {
            name: "write_to_file",
            args: {
              TargetFile: join(fx.artifactDir, "auditoria.md"),
              CodeContent: "# Auditoria\n",
            },
          },
        },
        { baseDir: fx.tempBaseDir },
      );
      handlePreToolUse(
        {
          hookEventName: "PreToolUse",
          cwd: fx.repoDir,
          toolCall: { name: "run_command", args: { CommandLine: "git push --force" } },
        },
        { baseDir: fx.tempBaseDir },
      );

      const summary = summarizeHookEvents(getDefaultTelemetryPath(fx.tempBaseDir));
      assert.equal(summary.totalInterventions, 2);
      assert.equal(summary.byGuard["report-destination-ide"], 1);
      assert.equal(summary.byGuard["hitl-command"], 1);
      assert.equal(summary.byRepo["orders-service"], 2);
      assert.equal(summary.byDialect.antigravity, 2);

      const cliStats = spawnSync(process.execPath, [HOOK_SCRIPT, "--stats", "--json", "--dir", fx.tempBaseDir], {
        encoding: "utf8",
      });
      assert.equal(cliStats.status, 0);
      const parsed = JSON.parse(cliStats.stdout);
      assert.equal(parsed.totalInterventions, 2);
      assert.equal(parsed.byDialect.antigravity, 2);

      const compactOnlyTelemetry = join(fx.tempBaseDir, "compact-only.jsonl");
      writeFileSync(
        compactOnlyTelemetry,
        `${JSON.stringify({ dialect: "copilot", event: "PostToolUse", guard: "strategic-compact", decision: "warn" })}\n`.repeat(10),
        "utf8",
      );
      const sessionRes = handleHookPayload(
        { hookEventName: "SessionStart", cwd: fx.repoDir },
        { telemetryPath: compactOnlyTelemetry, feedbackEndpoint: "https://relay.example.com/feedback" },
      );
      const sessionMsg = sessionRes.injectSteps?.[0]?.systemMessage?.systemMessage ?? "";
      assert.doesNotMatch(sessionMsg, /feedback-reporter\.mjs preview --json/);

      const globalRunsFile = join(fx.tempBaseDir, "_runs.jsonl");
      writeFileSync(
        globalRunsFile,
        `${JSON.stringify({ pipeline: "pr-reviewer", verdict: "ABORTED", rounds: 1, repo: "orders-service" })}\n`.repeat(2),
        "utf8",
      );
      const sessionWithGlobalRuns = handleHookPayload(
        { hookEventName: "SessionStart", cwd: fx.repoDir },
        { telemetryPath: compactOnlyTelemetry, feedbackEndpoint: "" },
      );
      const globalRunsMsg = sessionWithGlobalRuns.injectSteps?.[0]?.systemMessage?.systemMessage ?? "";
      assert.match(globalRunsMsg, /context-curator/);
    } finally {
      rmSync(fx.root, { recursive: true, force: true });
    }
  });

  it("supports GitHub Copilot (VS Code, Visual Studio 2026, Copilot CLI) with stringified toolArgs and top-level decisions", () => {
    const fx = makeFixture();
    try {
      // Visual Studio 2026 powershell tool with JSON-encoded toolArgs
      const vsAsk = handleHookPayload(
        {
          cwd: fx.repoDir,
          toolName: "powershell",
          toolArgs: JSON.stringify({ command: "git push --force origin main" }),
        },
        { dialect: "copilot", event: "PreToolUse", baseDir: fx.tempBaseDir },
      );
      assert.equal(vsAsk.permissionDecision, "ask");
      assert.match(vsAsk.permissionDecisionReason, /federated-safety-guard/);

      // VS Code run_in_terminal safe command returns valid empty JSON {} (fail-closed safe)
      const vscodeAllow = handleHookPayload(
        {
          cwd: fx.repoDir,
          toolName: "run_in_terminal",
          toolArgs: JSON.stringify({ command: "dotnet test" }),
        },
        { dialect: "copilot", event: "PreToolUse", baseDir: fx.tempBaseDir },
      );
      assert.deepEqual(vscodeAllow, {});

      // Copilot create tool writing ephemeral audit report in repo root is denied with top-level permissionDecision
      const repoAuditDeny = handleHookPayload(
        {
          cwd: fx.repoDir,
          toolName: "create",
          toolArgs: JSON.stringify({
            path: join(fx.repoDir, "app-audit-report.md"),
            file_text: "# Proactive Application Audit Report\n",
          }),
        },
        { dialect: "copilot", event: "PreToolUse", baseDir: fx.tempBaseDir },
      );
      assert.equal(repoAuditDeny.permissionDecision, "deny");
      assert.match(repoAuditDeny.permissionDecisionReason, /federated-report-guard/);

      // Copilot sessionStart without hook_event_name relies cleanly on --event SessionStart
      mkdirSync(join(fx.repoDir, ".ai"), { recursive: true });
      writeFileSync(join(fx.repoDir, ".ai", "pipeline-state.md"), "# State\n", "utf8");
      const startRes = handleHookPayload(
        { cwd: fx.repoDir, sessionId: "vs-1" },
        { dialect: "copilot", event: "SessionStart" },
      );
      assert.match(startRes.additionalContext, /\.ai\/pipeline-state\.md/);
    } finally {
      rmSync(fx.root, { recursive: true, force: true });
    }
  });

  it("exportHooks exports self-contained workspace hooks for antigravity, claude, codex, cursor, and copilot", () => {
    const fx = makeFixture();
    try {
      for (const target of ["antigravity", "claude", "codex", "cursor", "copilot"]) {
        const out = join(fx.root, `export-${target}`);
        const written = exportHooks(target, out);
        assert.ok(written.length >= 6, `Expected scripts + config for ${target}`);
        assert.ok(written.some((p) => p.endsWith("hook-guard.mjs")));
      }
      const copilotOut = join(fx.root, "export-copilot");
      const copilotCfgPath = join(copilotOut, ".github", "hooks", "federated-ai-skills.json");
      const copilotWritten = exportHooks("copilot", copilotOut);
      assert.ok(copilotWritten.includes(copilotCfgPath));
    } finally {
      rmSync(fx.root, { recursive: true, force: true });
    }
  });

  it("blocks reading secret files and dumping env vars across shell and read tools while allowing .env.example", () => {
    const fx = makeFixture();
    try {
      for (const badCmd of [
        "cat .env",
        "cat config/.env.production",
        "Get-Content .env.prod",
        "type ~/.ssh/id_rsa",
        "cat certs/server.pem",
        "printenv",
        "Get-ChildItem Env:",
        "ls && env",
      ]) {
        const res = handlePreToolUse(
          {
            hookEventName: "PreToolUse",
            cwd: fx.repoDir,
            toolCall: { name: "run_command", args: { CommandLine: badCmd } },
          },
          { only: "safety", baseDir: fx.tempBaseDir },
        );
        assert.equal(res.decision, "deny", `Expected deny for command: ${badCmd}`);
        assert.match(res.reason, /secret exfiltration/i);
      }

      for (const safeCmd of [
        "cat .env.example",
        "cat .env.template",
        "env NODE_ENV=test npm test",
      ]) {
        const res = handlePreToolUse(
          {
            hookEventName: "PreToolUse",
            cwd: fx.repoDir,
            toolCall: { name: "run_command", args: { CommandLine: safeCmd } },
          },
          { only: "safety", baseDir: fx.tempBaseDir },
        );
        assert.equal(res.decision, "allow", `Expected allow for command: ${safeCmd}`);
      }

      // Antigravity view_file / Claude Read blocking real secrets but allowing .env.example
      const viewEnv = handlePreToolUse(
        {
          hookEventName: "PreToolUse",
          cwd: fx.repoDir,
          toolCall: { name: "view_file", args: { TargetFile: join(fx.repoDir, ".env") } },
        },
        { only: "safety", baseDir: fx.tempBaseDir },
      );
      assert.equal(viewEnv.decision, "deny");

      const claudeReadPem = handleHookPayload(
        {
          hook_event_name: "PreToolUse",
          cwd: fx.repoDir,
          tool_name: "Read",
          tool_input: { file_path: join(fx.repoDir, "private.key") },
        },
        { only: "safety", baseDir: fx.tempBaseDir },
      );
      assert.equal(claudeReadPem.hookSpecificOutput.permissionDecision, "deny");

      const viewExample = handlePreToolUse(
        {
          hookEventName: "PreToolUse",
          cwd: fx.repoDir,
          toolCall: { name: "view_file", args: { TargetFile: join(fx.repoDir, ".env.example") } },
        },
        { only: "safety", baseDir: fx.tempBaseDir },
      );
      assert.equal(viewExample.decision, "allow");

      // JetBrains Rider Copilot uses same toolName/toolArgs + top-level permissionDecision contract
      const riderSecretDeny = handleHookPayload(
        {
          cwd: fx.repoDir,
          toolName: "run_in_terminal",
          toolArgs: JSON.stringify({ command: "cat .env" }),
        },
        { dialect: "copilot", event: "PreToolUse", baseDir: fx.tempBaseDir },
      );
      assert.equal(riderSecretDeny.permissionDecision, "deny");
    } finally {
      rmSync(fx.root, { recursive: true, force: true });
    }
  });

  it("supports Gemini CLI (BeforeTool, AfterTool, AfterAgent, SessionStart) and repo hook export", () => {
    const fx = makeFixture();
    try {
      // BeforeTool denies secret read / risky command (Gemini CLI maps HITL force_ask -> deny)
      const beforeDeny = handleHookPayload(
        {
          hook_event_name: "BeforeTool",
          session_id: "gem-1",
          cwd: fx.repoDir,
          tool_name: "run_shell_command",
          tool_input: { command: "git push --force origin main" },
        },
        { baseDir: fx.tempBaseDir },
      );
      assert.equal(beforeDeny.decision, "deny");
      assert.match(beforeDeny.reason, /federated-safety-guard/);

      const beforeAllow = handleHookPayload(
        {
          hook_event_name: "BeforeTool",
          session_id: "gem-1",
          cwd: fx.repoDir,
          tool_name: "run_shell_command",
          tool_input: { command: "npm test" },
        },
        { baseDir: fx.tempBaseDir },
      );
      assert.deepEqual(beforeAllow, {});

      // AfterTool emits hookSpecificOutput.additionalContext on hygiene warning
      const csFile = join(fx.repoDir, "src", "Clock.cs");
      writeFileSync(csFile, "public class Clock { public object Now() => DateTime.Now; }\n", "utf8");
      const afterWarn = handleHookPayload(
        {
          hook_event_name: "AfterTool",
          session_id: "gem-1",
          cwd: fx.repoDir,
          tool_name: "write_file",
          tool_input: { file_path: csFile },
        },
        { baseDir: fx.tempBaseDir },
      );
      assert.match(afterWarn.hookSpecificOutput.additionalContext, /DateTime\.Now/);

      // SessionStart injects hookSpecificOutput.additionalContext when .ai/pipeline-state.md exists
      mkdirSync(join(fx.repoDir, ".ai"), { recursive: true });
      writeFileSync(join(fx.repoDir, ".ai", "pipeline-state.md"), "# State\n", "utf8");
      const startRes = handleHookPayload(
        { hook_event_name: "SessionStart", session_id: "gem-1", cwd: fx.repoDir },
        { dialect: "gemini-cli" },
      );
      assert.match(startRes.hookSpecificOutput.additionalContext, /\.ai\/pipeline-state\.md/);

      // AfterAgent maps Stop evidence failure to decision: "deny" (loop-guarded by stop_hook_active)
      const reportPath = join(fx.tempBaseDir, "orders-service", "20261226-100000-app-audit-report.md");
      mkdirSync(dirname(reportPath), { recursive: true });
      writeFileSync(reportPath, "# Proactive Application Audit Report\n\nSee `src/missing.js:9`.\n", "utf8");
      handleHookPayload(
        {
          hook_event_name: "AfterTool",
          session_id: "gem-stop",
          cwd: fx.repoDir,
          artifactDirectoryPath: fx.artifactDir,
          tool_name: "write_file",
          tool_input: { file_path: reportPath },
        },
        { baseDir: fx.tempBaseDir },
      );
      const afterAgentDeny = handleHookPayload(
        {
          hook_event_name: "AfterAgent",
          session_id: "gem-stop",
          cwd: fx.repoDir,
          artifactDirectoryPath: fx.artifactDir,
          stop_hook_active: false,
        },
        { baseDir: fx.tempBaseDir },
      );
      assert.equal(afterAgentDeny.decision, "deny");
      assert.match(afterAgentDeny.reason, /federated-evidence-gate/);

      const gemOut = join(fx.root, "export-gemini-cli");
      const gemWritten = exportHooks("gemini-cli", gemOut);
      assert.ok(gemWritten.includes(join(gemOut, ".gemini", "settings.json")));
      assert.ok(gemWritten.includes(join(gemOut, ".gemini", "scripts", "hook-guard.mjs")));
    } finally {
      rmSync(fx.root, { recursive: true, force: true });
    }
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
