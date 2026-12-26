import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { handleHookPayload, handlePostToolUse, handlePreToolUse, handleSessionStart, handleStop } from "./hook-guard.mjs";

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
      assert.deepEqual(handleSessionStart({ hookEventName: "SessionStart", cwd: fx.repoDir }), {});

      mkdirSync(join(fx.repoDir, ".ai"), { recursive: true });
      writeFileSync(join(fx.repoDir, ".ai", "pipeline-state.md"), "# Pipeline State\n", "utf8");

      const res = handleHookPayload({ hookEventName: "SessionStart", cwd: fx.repoDir });
      assert.equal(Array.isArray(res.injectSteps), true);
      assert.match(res.injectSteps[0].systemMessage.systemMessage, /\.ai\/pipeline-state\.md/);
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
});
