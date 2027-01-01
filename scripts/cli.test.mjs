import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { formatHelp, runCli, runUninstall } from "./cli.mjs";

describe("cli.mjs", () => {
  it("prints help with key commands", () => {
    const help = formatHelp();
    assert.match(help, /federated-ai-skills/);
    assert.match(help, /install/);
    assert.match(help, /doctor/);
    assert.match(help, /upgrade/);
    assert.match(help, /evals/);
    assert.match(help, /drift/);
    assert.match(help, /links/);
    assert.match(help, /contract/);
    assert.match(help, /spec-context/);
    assert.match(help, /spec-drift/);
    assert.match(help, /spec-followup/);
    assert.match(help, /uninstall/);
  });

  it("returns exit code 1 for unknown command", () => {
    assert.equal(runCli(["definitely-not-a-command"]), 1);
  });

  it("returns exit code 0 for --help and --version", () => {
    assert.equal(runCli(["--help"]), 0);
    assert.equal(runCli(["--version"]), 0);
  });

  it("uninstall --dry-run preserves files and uninstall removes only managed files", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fed-cli-test-"));
    try {
      const managed = path.join(tmp, "managed.txt");
      const userFile = path.join(tmp, "user-keep.txt");
      fs.writeFileSync(managed, "managed");
      fs.writeFileSync(userFile, "keep");
      fs.writeFileSync(
        path.join(tmp, ".federated-manifest.json"),
        JSON.stringify({ files: ["managed.txt", "../outside.txt"] }),
      );

      const dry = runUninstall(["--dir", tmp, "--dry-run"]);
      assert.equal(dry.ok, true);
      assert.deepEqual(dry.removed, ["managed.txt"]);
      assert.equal(fs.existsSync(managed), true);
      assert.equal(fs.existsSync(userFile), true);

      const real = runUninstall(["--dir", tmp]);
      assert.equal(real.ok, true);
      assert.equal(fs.existsSync(managed), false);
      assert.equal(fs.existsSync(userFile), true);
      assert.equal(fs.existsSync(path.join(tmp, ".federated-manifest.json")), false);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("supports canonical .federated-ai-skills-manifest.json with managedFiles and rejects corrupted JSON", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fed-cli-canon-"));
    try {
      const managed = path.join(tmp, "skill.md");
      fs.writeFileSync(managed, "# skill");
      fs.writeFileSync(
        path.join(tmp, ".federated-ai-skills-manifest.json"),
        JSON.stringify({ managedFiles: [managed] }),
      );
      const ok = runUninstall(["--dir", tmp]);
      assert.equal(ok.ok, true);
      assert.equal(fs.existsSync(managed), false);

      fs.writeFileSync(path.join(tmp, ".federated-ai-skills-manifest.json"), "{broken");
      const bad = runUninstall(["--dir", tmp]);
      assert.equal(bad.ok, false);
      assert.match(bad.message, /Corrupted manifest/);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
