import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { checkMarkdownLinks, extractRelativeLinks } from "./check-links.mjs";

describe("check-links.mjs", () => {
  it("ignores external URLs, anchors, fenced code, and inline code", () => {
    const md = [
      "[ok](docs/guide.md)",
      "[ext](https://example.com)",
      "[anchor](#section)",
      "`[code](missing.md)`",
      "```md",
      "[fenced](nope.md)",
      "```",
    ].join("\n");
    const links = extractRelativeLinks(md);
    assert.equal(links.length, 1);
    assert.equal(links[0].target, "docs/guide.md");
  });

  it("detects broken relative links inside a temp directory", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fed-links-test-"));
    try {
      fs.writeFileSync(path.join(tmp, "ok.md"), "ok");
      fs.writeFileSync(path.join(tmp, "index.md"), "[good](ok.md)\n[bad](missing.md)\n");
      const res = checkMarkdownLinks(tmp);
      assert.equal(res.ok, false);
      assert.equal(res.broken.length, 1);
      assert.equal(res.broken[0].target, "missing.md");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
