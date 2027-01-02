import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPTS_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(SCRIPTS_DIR, "..");

describe("E2E smoke: standalone early-stage repo workflow (#112)", () => {
  let repoDir;

  before(() => {
    repoDir = mkdtempSync(join(tmpdir(), "fed-e2e-smoke-"));
    mkdirSync(join(repoDir, ".ai"), { recursive: true });
    mkdirSync(join(repoDir, "infra"), { recursive: true });
    mkdirSync(join(repoDir, "scripts"), { recursive: true });
    mkdirSync(join(repoDir, "docs"), { recursive: true });
    mkdirSync(join(repoDir, ".github", "workflows"), { recursive: true });

    writeFileSync(join(repoDir, "infra", "docker-compose.yml"), "services:\n  redis:\n    image: redis:7\n");
    writeFileSync(join(repoDir, ".github", "workflows", "docs-ci.yml"), "name: docs\non: [push]\n");
    writeFileSync(join(repoDir, "docs", "invariants.md"), "# Invariants\n- Never commit secrets.\n");

    writeFileSync(
      join(repoDir, ".ai", "context.yaml"),
      [
        'PROJECT_NAME: "smoke-lab"',
        'PROJECT_STACK: "Docs + Infra"',
        'CTX_INSTRUCTIONS_FILE: "AGENTS.md"',
        'CTX_DOMAIN_RULES: "docs/invariants.md"',
        'CTX_ADR_DIR: "docs/01-adrs"',
        'CTX_CONTRACTS_DIR: "contracts"',
        'POL_SECURITY_CHECKLIST: "docs/security.md"',
        'POL_OBSERVABILITY: "docs/observability.md"',
        'CMD_BUILD: "TODO (no package manifest yet)"',
        'CMD_TEST: "TODO (planned)"',
        'REPO_STAGE: "foundation"',
        'LINT_COMMAND: "TODO (alias test)"',
      ].join("\n") + "\n",
    );

    writeFileSync(
      join(repoDir, "AGENTS.md"),
      [
        "# AGENTS.md",
        "",
        "## Commands",
        "- `pwsh ./scripts/init-lab.ps1`",
        "- `docker compose -f infra/docker-compose.yml up -d`",
        "",
        "## Testing",
        "- Verification runs via `bash ./scripts/validate-docs.sh` (unit tests planned).",
        "",
        "## Structure",
        "- `docs/`, `infra/`, `scripts/`",
        "",
        "## Style",
        "- Follow `.editorconfig` formatting conventions.",
        "",
        "## Workflow",
        "- Use feature branches and pull requests.",
        "",
        "## Boundaries",
        "- Never commit secrets or production credentials.",
      ].join("\n") + "\n",
    );

    writeFileSync(
      join(repoDir, "audit-report.md"),
      [
        "# Audit",
        "- **Context Isolation:** `BLIND_SUBAGENT`",
        "- Found Redis service at `infra/docker-compose.yml:2`.",
        "- Found invariant rule at `docs/invariants.md:2`.",
      ].join("\n") + "\n",
    );

    execFileSync("git", ["init", "-b", "main"], { cwd: repoDir, stdio: "ignore" });
  });

  after(() => {
    if (repoDir) rmSync(repoDir, { recursive: true, force: true });
  });

  it("runs repo-snapshot.mjs and returns defaultBranch (null without origin) and CI workflows", () => {
    const res = spawnSync(process.execPath, [join(SCRIPTS_DIR, "repo-snapshot.mjs"), repoDir], { encoding: "utf8" });
    assert.equal(res.status, 0, res.stderr);
    const snap = JSON.parse(res.stdout);
    assert.equal(snap.defaultBranch, null);
    assert.deepEqual(snap.ciWorkflows, ["docs-ci.yml"]);
    assert.equal(snap.conventions.agentsMd, true);
    assert.equal(snap.conventions.aiContextYaml, true);
  });

  it("runs check-context.mjs --json detecting 6/6 AGENTS.md areas, TODO warnings, and alias warnings", () => {
    const res = spawnSync(
      process.execPath,
      [
        join(SCRIPTS_DIR, "check-context.mjs"),
        "--context",
        join(repoDir, ".ai", "context.yaml"),
        "--agents",
        join(repoDir, "AGENTS.md"),
        "--json",
      ],
      { cwd: ROOT, encoding: "utf8" },
    );
    assert.equal(res.status, 0, res.stderr || res.stdout);
    const out = JSON.parse(res.stdout);
    assert.equal(out.ok, true);
    assert.equal(out.agents.ok, true);
    assert.equal(out.agents.present.length, 6);
    assert.ok(out.todoKeys.includes("CMD_BUILD"));
    assert.ok(out.todoKeys.includes("CMD_TEST"));
    assert.ok(out.warnings.some((w) => w.includes("pending TODO")));
    assert.ok(out.aliasHits.some((h) => h.startsWith("LINT_COMMAND -> CMD_LINT")));
  });

  it("runs verify-evidence.mjs on the synthetic report and verifies real file:line citations", () => {
    const res = spawnSync(
      process.execPath,
      [join(SCRIPTS_DIR, "verify-evidence.mjs"), join(repoDir, "audit-report.md"), "--root", repoDir],
      { encoding: "utf8" },
    );
    assert.equal(res.status, 0, res.stderr || res.stdout);
    assert.match(res.stdout, /EVIDENCE VERIFIED/i);
  });

  it("returns non-zero with helpful stderr when internal helper modules are run directly (#103, #109)", () => {
    for (const helper of ["doctor-checks.mjs", "doctor-diagnose.mjs", "doctor-insights.mjs", "install-manifest.mjs", "shared-utils.mjs"]) {
      const res = spawnSync(process.execPath, [join(SCRIPTS_DIR, helper)], { encoding: "utf8" });
      assert.equal(res.status, 1, `${helper} should exit 1`);
      assert.match(res.stderr, /Internal (helper|library) module/i, `${helper} should explain usage on stderr`);
    }
  });

  it("checkOrphanSkills flags extra directories not in catalog.json (#111)", async () => {
    const { checkOrphanSkills } = await import("./doctor-checks.mjs");
    const fakeSkillsDir = join(repoDir, "fake-skills");
    mkdirSync(join(fakeSkillsDir, "repo-bootstrap"), { recursive: true });
    mkdirSync(join(fakeSkillsDir, "legacy-orphan-skill"), { recursive: true });
    const result = checkOrphanSkills({ skillsDir: fakeSkillsDir, catalogPath: join(ROOT, "catalog.json") });
    assert.equal(result.ok, false);
    assert.deepEqual(result.orphans, ["legacy-orphan-skill"]);

    const fakeGlobalDir = join(repoDir, "fake-global");
    mkdirSync(fakeGlobalDir, { recursive: true });
    writeFileSync(join(fakeGlobalDir, "federated-catalog.json"), JSON.stringify({ skills: [{ name: "repo-bootstrap" }] }));
    const globalResult = checkOrphanSkills({ skillsDir: fakeSkillsDir, catalogPath: join(fakeGlobalDir, "catalog.json") });
    assert.equal(globalResult.ok, false);
    assert.deepEqual(globalResult.orphans, ["legacy-orphan-skill"]);
  });
});

describe("E2E smoke: install-global -> doctor in temp HOME", () => {
  let fakeHome;

  before(() => {
    fakeHome = mkdtempSync(join(tmpdir(), "fed-e2e-home-"));
  });

  after(() => {
    if (fakeHome) rmSync(fakeHome, { recursive: true, force: true });
  });

  it("installs universal target, validates orphan-skills against federated-catalog.json, detects orphan, and uninstalls cleanly", () => {
    const env = { ...process.env, HOME: fakeHome, USERPROFILE: fakeHome, CI: "true" };
    const installRes = spawnSync(
      process.execPath,
      [join(SCRIPTS_DIR, "install-global.mjs"), "--targets", "universal", "--no-mcps", "--home", fakeHome],
      { cwd: ROOT, env, encoding: "utf8" },
    );
    assert.equal(installRes.status, 0, installRes.stderr || installRes.stdout);

    const installedRoot = join(fakeHome, ".agents");
    const doctorPath = join(installedRoot, "scripts", "doctor.mjs");
    const policyArgs = ["--policy", join(ROOT, "mcps", "mcp-policy.example.json")];
    const cleanDoc = spawnSync(process.execPath, [doctorPath, ...policyArgs, "--json"], { cwd: installedRoot, env, encoding: "utf8" });
    assert.equal(cleanDoc.status, 0, cleanDoc.stderr || cleanDoc.stdout);
    const cleanReport = JSON.parse(cleanDoc.stdout);
    const cleanOrphan = cleanReport.checks.find((c) => c.name === "orphan-skills");
    assert.ok(cleanOrphan, "orphan-skills check must run on global install with federated-catalog.json");
    assert.equal(cleanOrphan.status, "OK");

    const orphanDir = join(installedRoot, "skills", "stale-orphan-skill");
    mkdirSync(orphanDir, { recursive: true });
    const warnDoc = spawnSync(process.execPath, [doctorPath, ...policyArgs, "--json"], { cwd: installedRoot, env, encoding: "utf8" });
    assert.equal(warnDoc.status, 0, warnDoc.stderr || warnDoc.stdout);
    const warnReport = JSON.parse(warnDoc.stdout);
    const warnOrphan = warnReport.checks.find((c) => c.name === "orphan-skills");
    assert.ok(warnOrphan, "orphan-skills check must report WARN when orphan directory exists");
    assert.equal(warnOrphan.status, "WARN");
    assert.match(warnOrphan.detail, /stale-orphan-skill/);

    const uninstallRes = spawnSync(
      process.execPath,
      [join(SCRIPTS_DIR, "install-global.mjs"), "--targets", "universal", "--uninstall", "--home", fakeHome],
      { cwd: ROOT, env, encoding: "utf8" },
    );
    assert.equal(uninstallRes.status, 0, uninstallRes.stderr || uninstallRes.stdout);
  });
});

