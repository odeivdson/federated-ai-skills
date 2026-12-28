import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildRepoSnapshot } from "./repo-snapshot.mjs";

describe("repo-snapshot", () => {
  it("summarizes manifests, scripts, conventions, and hotspots concisely", () => {
    const dir = mkdtempSync(join(tmpdir(), "repo-snap-"));
    try {
      mkdirSync(join(dir, "src"), { recursive: true });
      mkdirSync(join(dir, ".ai"), { recursive: true });
      mkdirSync(join(dir, "contracts"), { recursive: true });
      writeFileSync(join(dir, "package.json"), JSON.stringify({ scripts: { test: "node --test" } }), "utf8");
      writeFileSync(join(dir, ".editorconfig"), "root = true\n", "utf8");
      writeFileSync(join(dir, ".ai", "active-story.md"), "# PROJ-1\n", "utf8");
      writeFileSync(join(dir, "src", "big.ts"), new Array(520).fill("export const x = 1;").join("\n"), "utf8");
      writeFileSync(join(dir, "src", "small.ts"), "export const y = 2;\n", "utf8");

      const snap = buildRepoSnapshot(dir, { hotspotLines: 500, top: 5 });
      assert.deepEqual(snap.manifests, ["package.json"]);
      assert.equal(snap.packageScripts.test, "node --test");
      assert.equal(snap.conventions.editorconfig, true);
      assert.equal(snap.conventions.activeStoryMd, true);
      assert.equal(snap.conventions.contractsDir, true);
      assert.equal(snap.hotspots.length, 1);
      assert.equal(snap.hotspots[0].file, "src/big.ts");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("detects VB6 and VB.NET manifests and hotspots case-insensitively", () => {
    const dir = mkdtempSync(join(tmpdir(), "repo-snap-vb-"));
    try {
      mkdirSync(join(dir, "legacy"), { recursive: true });
      writeFileSync(join(dir, "legacy", "App.VBP"), "Type=Exe\n", "utf8");
      writeFileSync(join(dir, "legacy", "Service.vbproj"), "<Project />\n", "utf8");
      writeFileSync(join(dir, "legacy", "Main.FRM"), new Array(510).fill("' comment").join("\n"), "utf8");
      writeFileSync(join(dir, "legacy", "Worker.vb"), new Array(505).fill("' vbnet").join("\n"), "utf8");

      const snap = buildRepoSnapshot(dir, { hotspotLines: 500, top: 5 });
      assert.deepEqual(snap.manifests, ["legacy/App.VBP", "legacy/Service.vbproj"]);
      assert.deepEqual(
        snap.hotspots.map((h) => h.file),
        ["legacy/Main.FRM", "legacy/Worker.vb"],
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
