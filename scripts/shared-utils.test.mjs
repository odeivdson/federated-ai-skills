import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { collectFiles, debugFailOpen } from "./shared-utils.mjs";

describe("shared-utils.mjs (#96)", () => {
  it("collects matching files recursively while respecting ignoreDirs and single-file mode", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fais-shared-utils-"));
    try {
      const a = path.join(tmp, "src", "a.mjs");
      const b = path.join(tmp, "node_modules", "ignored.mjs");
      const c = path.join(tmp, "src", "notes.txt");
      fs.mkdirSync(path.dirname(a), { recursive: true });
      fs.mkdirSync(path.dirname(b), { recursive: true });
      fs.writeFileSync(a, "export const a = 1;\n", "utf8");
      fs.writeFileSync(b, "export const b = 2;\n", "utf8");
      fs.writeFileSync(c, "hello\n", "utf8");

      const found = collectFiles(tmp, (_full, name) => name.endsWith(".mjs"));
      assert.deepEqual(found, [a]);
      assert.deepEqual(collectFiles(a, (full) => full.endsWith(".mjs")), [a]);
      assert.deepEqual(collectFiles(path.join(tmp, "missing"), () => true), []);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("emits debugFailOpen output to stderr only when FEDERATED_DEBUG=1", () => {
    const prev = process.env.FEDERATED_DEBUG;
    const origWrite = process.stderr.write.bind(process.stderr);
    const chunks = [];
    process.stderr.write = (chunk) => {
      chunks.push(String(chunk));
      return true;
    };
    try {
      delete process.env.FEDERATED_DEBUG;
      debugFailOpen("unit:silent", new Error("boom"));
      assert.equal(chunks.length, 0);

      process.env.FEDERATED_DEBUG = "1";
      debugFailOpen("unit:loud", new Error("boom"));
      assert.equal(chunks.length, 1);
      assert.match(chunks[0], /\[federated:debug\] unit:loud: boom/);
    } finally {
      process.stderr.write = origWrite;
      if (prev === undefined) delete process.env.FEDERATED_DEBUG;
      else process.env.FEDERATED_DEBUG = prev;
    }
  });
});
