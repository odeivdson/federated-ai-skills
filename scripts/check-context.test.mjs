import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseContextYaml } from "./check-context.mjs";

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
});
