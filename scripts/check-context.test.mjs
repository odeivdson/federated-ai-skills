import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CORE_AGENT_AREAS, checkAgentsInstructions, parseContextYaml } from "./check-context.mjs";

describe("check-context.mjs", () => {
  it("parses flat key-value YAML context files ignoring comments and blanks", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fed-ctx-test-"));
    try {
      const file = path.join(tmp, "context.yaml");
      fs.writeFileSync(
        file,
        [
          "# comment",
          "",
          'PROJECT_NAME: "demo-service"',
          "PROJECT_STACK: Node.js 22",
          "CTX_INSTRUCTIONS_FILE: AGENTS.md",
        ].join("\n"),
        "utf8",
      );
      const parsed = parseContextYaml(file);
      assert.equal(parsed.PROJECT_NAME, "demo-service");
      assert.equal(parsed.PROJECT_STACK, "Node.js 22");
      assert.equal(parsed.CTX_INSTRUCTIONS_FILE, "AGENTS.md");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("reports ok when AGENTS.md covers all 6 core areas", () => {
    const sample = [
      "# AGENTS.md",
      "Run `npm test` to verify assertions and coverage.",
      "Project structure: `src/` for code, `tests/` for unit tests.",
      "Code style: follow existing naming conventions and eslint rules.",
      "Git workflow: use feature branch names and conventional commit messages in PRs.",
      "Boundaries: never commit secrets or touch production configs.",
    ].join("\n");
    const res = checkAgentsInstructions(sample);
    assert.equal(res.ok, true);
    assert.equal(res.present.length, CORE_AGENT_AREAS.length);
    assert.deepEqual(res.missing, []);
    assert.deepEqual(res.warnings, []);
  });

  it("returns non-blocking warnings when AGENTS.md omits core areas", () => {
    const minimal = "# AGENTS.md\nUse npm run build.\n";
    const res = checkAgentsInstructions(minimal);
    assert.equal(res.ok, false);
    assert.ok(res.present.includes("commands"));
    assert.ok(res.missing.includes("boundaries"));
    assert.equal(res.warnings.length, 1);
    assert.match(res.warnings[0], /missing recommended area\(s\)/i);
  });
});
