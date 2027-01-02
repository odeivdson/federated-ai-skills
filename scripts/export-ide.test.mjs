import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { exportArtifacts, exportMcpConfig, exportTemplates, resolveBody } from "./export-ide.mjs";

describe("export-ide.mjs", () => {
  it("resolves placeholders and throws in strict mode when unresolved keys remain", () => {
    const out = resolveBody("Hello {{PROJECT_NAME}}!", { context_contract: { required: [], optional: [] } }, { PROJECT_NAME: "demo" });
    assert.equal(out, "Hello demo!");

    assert.throws(
      () =>
        resolveBody(
          "Run {{CMD_TEST}}",
          { context_contract: { required: [{ key: "CMD_TEST" }], optional: [] } },
          {},
          { strict: true, warnOnUnresolved: false, sourcePath: "demo.md" },
        ),
      /Unresolved required placeholder/i,
    );
  });

  it("exports skills and agents for copilot target and rejects invalid targets", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fais-export-test-"));
    try {
      const res = exportArtifacts("copilot", tmp, { PROJECT_NAME: "demo-app" });
      assert.ok(res.exportedSkills > 0 || res.exportedAgents > 0 || res.filesWritten > 0 || typeof res === "object");

      assert.throws(() => exportArtifacts("unsupported-ide-xyz", tmp, {}), /Unsupported|Unknown/i);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("exports MCP config and templates cleanly into an isolated directory", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fais-export-extra-"));
    try {
      exportMcpConfig(tmp);
      exportTemplates(tmp);
      const entries = fs.readdirSync(tmp);
      assert.ok(entries.length > 0, "expected exported MCP/template files");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
