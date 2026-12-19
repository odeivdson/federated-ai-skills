import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { parseContextYaml, checkAll } from "./check-context.mjs";
import { resolveBody, exportArtifacts, exportMcpConfig, exportTemplates } from "./export-ide.mjs";

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "harness-test-"));
}

function writeFile(root, relPath, content) {
  const full = path.join(root, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, "utf8");
}

function sampleSkill() {
  return `---
name: sample-skill
description: Sample skill
version: "1.0.0"
status: stable
layer: core
domain: testing
compatible_with:
  - antigravity
  - copilot
tags: [test]
mcp_dependencies: []
context_contract:
  required:
    - key: BROKER_TYPE
      description: Messaging broker
  optional: []
---

# Sample Skill
Connect to {{BROKER_TYPE}}.
`;
}

describe("check-context", () => {
  it("parses YAML context and reports readiness accurately", () => {
    const tmp = makeTempDir();
    try {
      writeFile(tmp, "skills/sample-skill/SKILL.md", sampleSkill());
      const ctxPath = path.join(tmp, "context.yaml");
      fs.writeFileSync(ctxPath, 'BROKER_TYPE: "Kafka"\n', "utf8");

      const ctxReady = parseContextYaml(ctxPath);
      assert.equal(ctxReady.BROKER_TYPE, "Kafka");

      const resReady = checkAll(ctxReady, tmp);
      assert.equal(resReady.allReady, true);

      const resMissing = checkAll({}, tmp);
      assert.equal(resMissing.allReady, false);

      const badMultiPath = path.join(tmp, "bad-multi.yaml");
      fs.writeFileSync(badMultiPath, "BROKER_TYPE: |\n  Kafka\n", "utf8");
      assert.throws(() => parseContextYaml(badMultiPath), /Unsupported multi-line YAML/);

      const badListPath = path.join(tmp, "bad-list.yaml");
      fs.writeFileSync(badListPath, "- Kafka\n", "utf8");
      assert.throws(() => parseContextYaml(badListPath), /Unsupported YAML list/);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("export-ide", () => {
  it("throws in strict mode when required placeholders remain unresolved", () => {
    const tmp = makeTempDir();
    try {
      writeFile(tmp, "skills/sample-skill/SKILL.md", sampleSkill());
      assert.throws(
        () => exportArtifacts("copilot", path.join(tmp, "out"), {}, tmp, { strict: true }),
        /Unresolved required placeholder/,
      );
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("resolves placeholders and exports to copilot, cursor, and antigravity targets", () => {
    const tmp = makeTempDir();
    try {
      writeFile(tmp, "skills/sample-skill/SKILL.md", sampleSkill());
      writeFile(
        tmp,
        "agents/sample-agent.md",
        `---
name: sample-agent
description: Sample agent
version: "1.0.0"
status: stable
layer: core
domain: testing
compatible_with:
  - antigravity
  - copilot
tags: [test]
mcp_dependencies: []
context_contract:
  required: []
  optional: []
---

# Sample Agent
Orchestrates {{BROKER_TYPE}}.
`
      );

      const body = resolveBody("Uses {{BROKER_TYPE}}.", { context_contract: {} }, { BROKER_TYPE: "RabbitMQ" });
      assert.equal(body, "Uses RabbitMQ.");

      const dedupVerb = resolveBody(
        "Always run `{{CMD_TEST}}` before merge.",
        {
          context_contract: {
            optional: [{ key: "CMD_TEST", default: "Run the repository's existing automated test suite" }],
          },
        },
        {},
      );
      assert.equal(dedupVerb, "Always run the repository's existing automated test suite before merge.");

      const copilotOut = path.join(tmp, "out-copilot");
      exportArtifacts("copilot", copilotOut, { BROKER_TYPE: "RabbitMQ" }, tmp);
      const copilotFile = fs.readFileSync(
        path.join(copilotOut, ".github/copilot-instructions.md"),
        "utf8"
      );
      assert.ok(copilotFile.includes("Modular export"));
      const copilotSkill = fs.readFileSync(
        path.join(copilotOut, ".github/instructions/sample-skill.instructions.md"),
        "utf8"
      );
      assert.ok(copilotSkill.includes("Connect to RabbitMQ."));

      const cursorOut = path.join(tmp, "out-cursor");
      exportArtifacts("cursor", cursorOut, { BROKER_TYPE: "RabbitMQ" }, tmp);
      assert.ok(fs.existsSync(path.join(cursorOut, ".cursor/rules/sample-skill.mdc")));

      const agOut = path.join(tmp, "out-antigravity");
      exportArtifacts("antigravity", agOut, { BROKER_TYPE: "RabbitMQ" }, tmp);
      assert.ok(fs.existsSync(path.join(agOut, ".agent/skills/sample-skill/SKILL.md")));
      assert.ok(fs.existsSync(path.join(agOut, ".agent/agents/sample-agent.md")));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("exports .mcp.json configuration", () => {
    const tmp = makeTempDir();
    try {
      const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
      exportMcpConfig(tmp, repoRoot);
      const mcpPath = path.join(tmp, ".mcp.json");
      assert.ok(fs.existsSync(mcpPath));
      const parsed = JSON.parse(fs.readFileSync(mcpPath, "utf8"));
      assert.ok(parsed.mcpServers);
      assert.ok(parsed.mcpServers["mcp-jira"]);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("exports PR and squad templates when requested", () => {
    const tmp = makeTempDir();
    try {
      const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
      const written = exportTemplates(tmp, repoRoot);
      assert.ok(written.length >= 2);
      assert.ok(fs.existsSync(path.join(tmp, ".github/pull_request_template.md")));
      assert.ok(fs.existsSync(path.join(tmp, ".ai/templates/code-review-checklist.md")));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
