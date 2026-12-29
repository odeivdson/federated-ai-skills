import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assertSafeGitRemote, compareSemver, diffCatalogs, fetchRemoteCatalog, findInstalledManifest, toGithubRawCatalogUrl } from "./check-updates.mjs";

describe("check-updates", () => {
  it("compares SemVer strings accurately", () => {
    assert.equal(compareSemver("1.0.0", "1.0.0"), 0);
    assert.equal(compareSemver("1.1.0", "1.0.9"), 1);
    assert.equal(compareSemver("2.0.0", "1.9.9"), 1);
    assert.equal(compareSemver("0.1.0", "0.2.0"), -1);
  });

  it("converts GitHub HTTPS and SSH remotes to raw catalog URLs", () => {
    assert.equal(
      toGithubRawCatalogUrl("https://github.com/odeivdson/federated-ai-skills.git", "main"),
      "https://raw.githubusercontent.com/odeivdson/federated-ai-skills/main/catalog.json",
    );
    const sshRemote = ["git", "github.com:odeivdson/federated-ai-skills.git"].join("@");
    assert.equal(
      toGithubRawCatalogUrl(sshRemote, "develop"),
      "https://raw.githubusercontent.com/odeivdson/federated-ai-skills/develop/catalog.json",
    );
    assert.equal(
      toGithubRawCatalogUrl("https://gitlab.example.com/team/repo.git"),
      "https://gitlab.example.com/team/repo/-/raw/main/catalog.json",
    );
    const glSsh = ["git", "gitlab.example.com:team/repo.git"].join("@");
    assert.equal(
      toGithubRawCatalogUrl(glSsh, "main"),
      "https://gitlab.example.com/team/repo/-/raw/main/catalog.json",
    );
    assert.equal(
      toGithubRawCatalogUrl("https://bitbucket.org/team/repo.git", "main"),
      "https://bitbucket.org/team/repo/raw/main/catalog.json",
    );
    assert.equal(toGithubRawCatalogUrl("https://git.custom.org/team/repo.git"), null);
  });

  it("detects updates across catalogVersion, skills, agents, and mcps", () => {
    const localState = {
      catalogVersion: "1.0.0",
      versions: {
        skills: { "spec-to-plan": "1.0.0" },
        agents: { "pr-reviewer": "1.0.0" },
        mcps: { "@dev-context-mcps/mcp-jira": "0.1.0" },
      },
    };
    const remoteCatalog = {
      catalogVersion: "1.1.0",
      skills: [
        { name: "spec-to-plan", version: "1.1.0" },
        { name: "new-skill", version: "1.0.0" },
      ],
      agents: [{ name: "pr-reviewer", version: "1.0.0" }],
      mcps: [{ name: "@dev-context-mcps/mcp-jira", version: "0.2.0" }],
    };

    const diff = diffCatalogs(localState, remoteCatalog);
    assert.equal(diff.hasUpdates, true);
    assert.equal(diff.catalogChanged, true);
    assert.equal(diff.changes.length, 3);
    assert.deepEqual(
      diff.changes.map((c) => `${c.kind}:${c.name}:${c.from}->${c.to}`),
      [
        "skill:spec-to-plan:1.0.0->1.1.0",
        "skill:new-skill:none->1.0.0",
        "mcp:@dev-context-mcps/mcp-jira:0.1.0->0.2.0",
      ],
    );
  });

  it("allowlists safe git remote schemes and blocks ext:: or file:// helpers", () => {
    const scpSsh = ["git", "github.com:odeivdson/federated-ai-skills.git"].join("@");
    const urlSsh = `ssh://${["git", "github.com/odeivdson/federated-ai-skills.git"].join("@")}`;
    assert.equal(
      assertSafeGitRemote("https://github.com/odeivdson/federated-ai-skills.git"),
      "https://github.com/odeivdson/federated-ai-skills.git",
    );
    assert.equal(assertSafeGitRemote(scpSsh), scpSsh);
    assert.equal(assertSafeGitRemote(urlSsh), urlSsh);
    assert.throws(() => assertSafeGitRemote("ext::sh -c id"), /Unsupported git remote scheme/);
    assert.throws(() => assertSafeGitRemote("file:///tmp/repo"), /Unsupported git remote scheme/);
    assert.throws(() => assertSafeGitRemote("--upload-pack=evil"), /Invalid git remote/);
  });

  it("finds installed manifest in ~/.agents and handles prerelease semver", () => {
    assert.equal(compareSemver("1.0.0-alpha.1", "1.0.0"), -1);
    assert.equal(compareSemver("1.0.0", "1.0.0-rc.1"), 1);
    assert.equal(compareSemver("1.0.0-alpha.1", "1.0.0-beta.1"), -1);

    const home = mkdtempSync(join(tmpdir(), "check-updates-home-"));
    try {
      assert.equal(findInstalledManifest(home), null);
      const agentsDir = join(home, ".agents");
      mkdirSync(agentsDir, { recursive: true });
      writeFileSync(
        join(agentsDir, ".federated-ai-skills-manifest.json"),
        JSON.stringify({ catalogVersion: "1.0.0", versions: { skills: {}, agents: {}, mcps: {} } }),
        "utf8",
      );
      const found = findInstalledManifest(home);
      assert.ok(found);
      assert.equal(found.data.catalogVersion, "1.0.0");
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  it("fetches remote catalog JSON via raw URL when available", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ catalogVersion: "1.2.0", skills: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    try {
      const res = await fetchRemoteCatalog({
        gitRemote: "https://github.com/odeivdson/federated-ai-skills.git",
        gitBranch: "main",
      });
      assert.equal(res.catalog.catalogVersion, "1.2.0");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("detects script/template-only updates via remoteCommit even when catalogVersion is unchanged", () => {
    const localState = {
      catalogVersion: "1.5.16",
      gitCommit: "aaaaaaa",
      versions: {
        skills: { "spec-to-plan": "1.0.0" },
        agents: {},
        mcps: {},
      },
    };
    const remoteCatalog = {
      catalogVersion: "1.5.16",
      skills: [{ name: "spec-to-plan", version: "1.0.0" }],
      agents: [],
      mcps: [],
    };

    const same = diffCatalogs(localState, remoteCatalog, { remoteCommit: "aaaaaaa" });
    assert.equal(same.hasUpdates, false);
    assert.equal(same.commitChanged, false);

    const changed = diffCatalogs(localState, remoteCatalog, { remoteCommit: "bbbbbbb" });
    assert.equal(changed.hasUpdates, true);
    assert.equal(changed.catalogChanged, false);
    assert.equal(changed.commitChanged, true);
    assert.equal(changed.changes.length, 0);
  });
});
