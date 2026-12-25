import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { syncCatalog } from "./sync-catalog.mjs";

function makeTempCatalogRepo() {
  const dir = mkdtempSync(join(tmpdir(), "sync-catalog-test-"));
  mkdirSync(join(dir, "skills", "demo-skill"), { recursive: true });
  mkdirSync(join(dir, "agents"), { recursive: true });
  mkdirSync(join(dir, "mcps", "packages", "mcp-demo"), { recursive: true });

  writeFileSync(
    join(dir, "skills", "demo-skill", "SKILL.md"),
    "---\nname: demo-skill\nversion: 1.2.0\nstatus: stable\nlayer: public-core\ncompatible_with:\n  - federated-ai-workspace\ncontext_contract:\n  required: []\n  optional: []\n---\n\n# Demo\n",
    "utf8",
  );
  writeFileSync(
    join(dir, "agents", "demo-agent.md"),
    "---\nname: demo-agent\nversion: 2.0.0\nstatus: stable\nlayer: public-core\ncompatible_with:\n  - federated-ai-workspace\ncontext_contract:\n  required: []\n  optional: []\n---\n\n# Agent\n",
    "utf8",
  );
  writeFileSync(
    join(dir, "mcps", "packages", "mcp-demo", "package.json"),
    JSON.stringify({ name: "@dev-context-mcps/mcp-demo", version: "0.3.0" }, null, 2),
    "utf8",
  );
  const catalogPath = join(dir, "catalog.json");
  writeFileSync(
    catalogPath,
    JSON.stringify(
      {
        catalogVersion: "1.0.0",
        skills: [{ name: "demo-skill", path: "skills/demo-skill/SKILL.md", version: "1.0.0", status: "draft", summary: "Demo skill" }],
        agents: [{ name: "demo-agent", path: "agents/demo-agent.md", version: "2.0.0", status: "stable", summary: "Demo agent" }],
        mcps: [{ name: "@dev-context-mcps/mcp-demo", path: "mcps/packages/mcp-demo", version: "0.1.0", status: "stable", summary: "Demo MCP" }],
      },
      null,
      2,
    ),
    "utf8",
  );
  return { dir, catalogPath };
}

describe("sync-catalog", () => {
  it("detects out-of-sync versions without writing when write=false", () => {
    const { dir, catalogPath } = makeTempCatalogRepo();
    try {
      const res = syncCatalog({ root: dir, catalogPath, write: false });
      assert.equal(res.inSync, false);
      assert.equal(res.updates.length, 2);
      const after = JSON.parse(readFileSync(catalogPath, "utf8"));
      assert.equal(after.skills[0].version, "1.0.0");
      assert.equal(after.mcps[0].version, "0.1.0");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("updates catalog.json when write=true and reports inSync afterwards", () => {
    const { dir, catalogPath } = makeTempCatalogRepo();
    try {
      const first = syncCatalog({ root: dir, catalogPath, write: true });
      assert.equal(first.inSync, false);
      assert.equal(first.updates.length, 2);

      const second = syncCatalog({ root: dir, catalogPath, write: false });
      assert.equal(second.inSync, true);
      assert.equal(second.updates.length, 0);

      const updated = JSON.parse(readFileSync(catalogPath, "utf8"));
      assert.equal(updated.skills[0].version, "1.2.0");
      assert.equal(updated.skills[0].status, "stable");
      assert.equal(updated.mcps[0].version, "0.3.0");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("auto-bumps catalogVersion patch when bump=true and write=true", () => {
    const { dir, catalogPath } = makeTempCatalogRepo();
    try {
      const res = syncCatalog({ root: dir, catalogPath, write: true, bump: true });
      assert.equal(res.catalogVersion, "1.0.1");
      const updated = JSON.parse(readFileSync(catalogPath, "utf8"));
      assert.equal(updated.catalogVersion, "1.0.1");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
