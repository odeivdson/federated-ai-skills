#!/usr/bin/env node
/**
 * Unified zero-dependency CLI entrypoint for federated-ai-skills.
 * Delegates to existing repo scripts and adds safe manifest-based uninstall.
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

function debugFailOpen(scope, err) {
  if (process.env.FEDERATED_DEBUG === "1") {
    process.stderr.write(`[federated:debug] ${scope}: ${err?.message ?? err}\n`);
  }
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

const SCRIPT_MAP = {
  install: "install-global.mjs",
  doctor: "doctor.mjs",
  update: "check-updates.mjs",
  upgrade: "check-updates.mjs",
  evals: "run-evals.mjs",
  validate: "validate-repo.mjs",
  lint: "lint-repo.mjs",
  drift: "check-drift.mjs",
  links: "check-links.mjs",
  contract: "check-json-contract.mjs",
  export: "export-ide.mjs",
  "spec-context": "spec-context.mjs",
  "spec-drift": "spec-drift.mjs",
  "spec-followup": "spec-followup.mjs",
};

function readVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "package.json"), "utf8"));
    return pkg.version || "0.0.0";
  } catch (err) {
    debugFailOpen("cli:catch1", err);
    return "0.0.0";
  }
}

export function formatHelp() {
  return [
    `federated-ai-skills v${readVersion()}`,
    "",
    "Usage: federated-ai-skills <command> [args...]",
    "",
    "Commands:",
    "  install [args...]     Install skills, agents, hooks, and helpers globally",
    "  doctor [args...]      Diagnose local installation, hooks, MCPs, and latency",
    "  upgrade [args...]     Check version drift and update guidance",
    "  update [args...]      Alias for upgrade",
    "  evals [args...]       Validate golden evals (and fixtures when provided)",
    "  validate              Run repository schema, catalog, and sanitization checks",
    "  lint                  Lint root .mjs scripts and MCP TypeScript packages",
    "  drift                 Audit docs/catalog parity drift",
    "  links                 Verify relative markdown links across the repo",
    "  contract [args...]    Validate JSON output contract envelopes",
    "  check                 Run full local quality gate suite (mirrors CI)",
    "  export [args...]      Export skills and configs for a target IDE",
    "  spec-context [args...] Classify P/M/G tier and collect repo context/gaps",
    "  spec-drift [args...]  Check approved In Scope files vs git diff",
    "  spec-followup [args...] Generate Jira/GitHub drafts and local deferred debt",
    "  uninstall [options]   Remove files tracked by .federated-ai-skills-manifest.json",
    "                        Options: --dir <path>  --dry-run",
    "  --version, -v         Print CLI version",
    "  --help, -h            Print this help message",
  ].join("\n");
}

export function runUninstall(args) {
  let targetDir = process.cwd();
  let dryRun = false;

  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === "--dry-run") {
      dryRun = true;
    } else if (args[i] === "--dir" && args[i + 1]) {
      targetDir = path.resolve(args[i + 1]);
      i += 1;
    }
  }

  const canonicalManifest = path.join(targetDir, ".federated-ai-skills-manifest.json");
  const legacyManifest = path.join(targetDir, ".federated-manifest.json");
  const manifestPath = fs.existsSync(canonicalManifest)
    ? canonicalManifest
    : fs.existsSync(legacyManifest)
      ? legacyManifest
      : null;

  if (!manifestPath) {
    return {
      ok: false,
      exitCode: 1,
      removed: [],
      message: `No .federated-ai-skills-manifest.json found in ${targetDir}. Nothing removed.`,
    };
  }

  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  } catch (err) {
    debugFailOpen("cli:catch2", err);
    return {
      ok: false,
      exitCode: 1,
      removed: [],
      message: `Corrupted manifest JSON at ${manifestPath}. Nothing removed.`,
    };
  }

  const files = Array.isArray(manifest.managedFiles)
    ? manifest.managedFiles
    : Array.isArray(manifest.files)
      ? manifest.files
      : [];
  const removed = [];

  for (const entry of files) {
    if (typeof entry !== "string" || !entry) continue;
    const full = path.isAbsolute(entry) ? path.resolve(entry) : path.resolve(targetDir, entry);
    if (!full.startsWith(targetDir + path.sep)) continue;
    if (fs.existsSync(full)) {
      if (!dryRun) fs.rmSync(full, { force: true });
      removed.push(path.relative(targetDir, full).replaceAll("\\", "/"));
    }
  }

  if (!dryRun) {
    fs.rmSync(manifestPath, { force: true });
  }

  return {
    ok: true,
    exitCode: 0,
    dryRun,
    removed,
    message: `${dryRun ? "[dry-run] Would remove" : "Removed"} ${removed.length} managed file(s) from ${targetDir}.`,
  };
}

export function runCli(argv = process.argv.slice(2)) {
  const [command, ...rest] = argv;

  if (!command || command === "help" || command === "--help" || command === "-h") {
    console.log(formatHelp());
    return 0;
  }

  if (command === "version" || command === "--version" || command === "-v") {
    console.log(readVersion());
    return 0;
  }

  if (command === "uninstall") {
    const result = runUninstall(rest);
    if (result.ok) {
      console.log(result.message);
    } else {
      console.error(result.message);
    }
    return result.exitCode;
  }

  if (command === "check") {
    const steps = [
      ["validate-repo.mjs"],
      ["lint-repo.mjs"],
      ["sync-catalog.mjs", "--check"],
      ["check-drift.mjs"],
      ["check-links.mjs"],
      ["check-json-contract.mjs", "--strict-json"],
      ["run-evals.mjs", "--fixtures", path.join(REPO_ROOT, "examples", "evals", "fixtures")],
    ];
    for (const [script, ...args] of steps) {
      const r = spawnSync(process.execPath, [path.join(__dirname, script), ...args], {
        stdio: "inherit",
        cwd: REPO_ROOT,
      });
      if ((r.status ?? 1) !== 0) return r.status ?? 1;
    }
    const testFiles = fs
      .readdirSync(__dirname)
      .filter((f) => f.endsWith(".test.mjs"))
      .map((f) => path.join(__dirname, f));
    const testRun = spawnSync(process.execPath, ["--test", "--test-concurrency=4", ...testFiles], {
      stdio: "inherit",
      cwd: REPO_ROOT,
    });
    return testRun.status ?? 1;
  }

  const scriptName = SCRIPT_MAP[command];
  if (!scriptName) {
    console.error(`Unknown command: ${command}\n\n${formatHelp()}`);
    return 1;
  }

  const scriptPath = path.join(__dirname, scriptName);
  const res = spawnSync(process.execPath, [scriptPath, ...rest], {
    stdio: "inherit",
    cwd: process.cwd(),
  });
  return res.status ?? 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  process.exit(runCli());
}
