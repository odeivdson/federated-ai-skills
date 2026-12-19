import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { assertSafeGitRemote, compareSemver, diffCatalogs, toGithubRawCatalogUrl } from "./check-updates.mjs";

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
});
