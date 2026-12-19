import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { runDoctor, validateMcpPolicy } from "./doctor.mjs";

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

describe("runDoctor", () => {
  it("reports statuses cleanly without leaking env secret values", () => {
    const tmp = makeTempDir();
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
        env: { GRAFANA_URL: "https://example.com", GRAFANA_API_TOKEN: secretValue },
      });
      assert.equal(result.ok, true);
      const serialized = JSON.stringify(result);
      assert.ok(!serialized.includes(secretValue));
      assert.ok(result.checks.some((c) => c.name === "mcp-env" && c.detail.includes("observability-grafana")));
      assert.ok(result.checks.some((c) => c.name === "context" && c.status === "UNVERIFIED"));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
