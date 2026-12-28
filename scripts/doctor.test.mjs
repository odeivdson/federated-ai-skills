import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { checkIdeHooksHealth, diagnoseHooks, formatDiagnoseHooks, runDoctor, validateMcpPolicy } from "./doctor.mjs";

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

      for (const h of ["artifact-path.mjs", "check-bpmn.mjs", "check-repo-hygiene.mjs", "run-log.mjs", "verify-evidence.mjs"]) {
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
      assert.equal(copilot.missingHelpers.length, 5);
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
