#!/usr/bin/env node
/**
 * Optional, on-demand Red->Green change prover (zero external dependencies).
 * Intended for bugfixes, regressions, and HIGH-risk changes—NOT mandatory on every edit.
 *
 * Copies a single test file into a temporary detached Git worktree at the merge-base,
 * verifies the test FAILS on the old code (red), then verifies it PASSES on the current
 * working tree (green), and cleans up the temporary worktree automatically.
 *
 * Usage:
 *   node scripts/prove-change.mjs --test <relative-test-file> --cmd "<test-command>" [--base <ref>] [--timeout <ms>] [--verbose] [--json]
 *
 * Security / Trust Boundary:
 *   `runTestCmd` invokes `spawnSync(cmd, { shell: true, ... })` intentionally so developers and CI can pass
 *   shell test expressions (pipes, env vars, quoted Windows paths) via `--cmd`. Treat `--cmd` as trusted
 *   local input only — never forward untrusted external text (e.g., PR titles, issue bodies, or MCP output).
 */

import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { debugFailOpen } from "./shared-utils.mjs";


const DEFAULT_TIMEOUT_MS = 120_000;

function isSafeRef(ref) {
  return typeof ref === "string" && ref.trim().length > 0 && !ref.startsWith("-") && !/[\r\n\0]/.test(ref);
}

function hasTrackedChanges(cwd) {
  try {
    const out = execFileSync("git", ["status", "--porcelain", "--untracked-files=no"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return out.length > 0;
  } catch (err) {
    debugFailOpen("prove-change:34", err);
    return false;
  }
}

function resolveMergeBase(cwd, baseRef) {
  let headSha = "";
  try {
    headSha = execFileSync("git", ["rev-parse", "HEAD"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch (err) {
    debugFailOpen("prove-change:47", err);
    // Ignore if HEAD cannot be resolved yet
  }
  const dirty = hasTrackedChanges(cwd);

  const candidates = baseRef ? [baseRef] : ["main", "master", "HEAD~1"];
  for (const ref of candidates) {
    if (!isSafeRef(ref)) continue;
    let sha = "";
    try {
      sha = execFileSync("git", ["merge-base", ref, "HEAD"], {
        cwd,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
    } catch (err) {
      debugFailOpen("prove-change:62", err);
      try {
        sha = execFileSync("git", ["rev-parse", "--verify", ref], {
          cwd,
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
        }).trim();
      } catch (err) {
        debugFailOpen("prove-change:69", err);
        // Try next candidate
      }
    }
    if (!sha) continue;
    // When running without --base on a clean main/master commit, compare against HEAD~1 instead of HEAD itself.
    if (!baseRef && !dirty && headSha && sha === headSha) continue;
    return { ref, sha };
  }
  throw new Error("Could not resolve a base commit (supply --base <ref>).");
}

function killProcessTree(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return;
  try {
    if (process.platform === "win32") {
      execFileSync("taskkill", ["/T", "/F", "/PID", String(pid)], { stdio: "ignore" });
    } else {
      process.kill(-pid, "SIGKILL");
    }
  } catch (err) {
    debugFailOpen("prove-change:killProcessTree", err);
  }
}

function runTestCmd(cmd, cwd, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const res = spawnSync(cmd, {
    cwd,
    shell: true,
    encoding: "utf8",
    timeout: timeoutMs,
    detached: process.platform !== "win32",
  });
  const timedOut = res.error?.code === "ETIMEDOUT";
  if (timedOut) {
    killProcessTree(res.pid);
  }
  const tail = `${res.stdout ?? ""}\n${res.stderr ?? ""}`
    .trim()
    .split(/\r?\n/)
    .slice(-20)
    .join("\n");
  return {
    exitCode: timedOut ? 124 : (res.status ?? 1),
    timedOut,
    tail: timedOut ? `${tail ? `${tail}\n` : ""}[timed out after ${timeoutMs}ms]` : tail,
  };
}

export function proveChange({ cwd = process.cwd(), testFile, cmd, baseRef = null, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  if (!testFile || !cmd) {
    throw new Error("Both --test <relative-test-file> and --cmd \"<test-command>\" are required.");
  }
  if (baseRef && !isSafeRef(baseRef)) {
    throw new Error(`Invalid --base ref: ${baseRef}`);
  }
  if (isAbsolute(testFile)) {
    throw new Error("--test must be a repository-relative path.");
  }
  const repoRoot = execFileSync("git", ["rev-parse", "--show-toplevel"], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
  const absTest = resolve(repoRoot, testFile);
  const relTest = relative(repoRoot, absTest).replaceAll("\\", "/");
  if (relTest.startsWith("..") || isAbsolute(relTest)) {
    throw new Error("--test path must stay inside the repository root.");
  }
  if (!existsSync(absTest)) {
    throw new Error(`Test file not found: ${relTest}`);
  }

  const { ref, sha } = resolveMergeBase(repoRoot, baseRef);
  const oldDir = mkdtempSync(join(tmpdir(), "fais-prove-"));
  let before;
  let after;
  let worktreeAdded = false;

  try {
    execFileSync("git", ["worktree", "add", "-q", "--detach", oldDir, sha], {
      cwd: repoRoot,
      stdio: ["ignore", "pipe", "pipe"],
    });
    worktreeAdded = true;

    const oldTestPath = join(oldDir, relTest);
    mkdirSync(dirname(oldTestPath), { recursive: true });
    copyFileSync(absTest, oldTestPath);

    before = runTestCmd(cmd, oldDir, timeoutMs);
  } finally {
    if (worktreeAdded) {
      try {
        execFileSync("git", ["worktree", "remove", "--force", oldDir], {
          cwd: repoRoot,
          stdio: "ignore",
        });
      } catch (err) {
        debugFailOpen("prove-change:145", err);
        // Fallback cleanup below
      }
    }
    try {
      rmSync(oldDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
    } catch (err) {
      debugFailOpen("prove-change:catch1", err);
      // Best-effort cleanup when a timed-out child process briefly holds the directory handle on Windows.
    }
  }

  after = runTestCmd(cmd, repoRoot, timeoutMs);

  const beforeFailed = before.exitCode !== 0;
  const afterPassed = after.exitCode === 0;
  const beforeCmdMissing =
    before.exitCode === 127 ||
    /\bis not recognized as (?:an internal or external command|the name of a cmdlet)\b/i.test(before.tail || "");

  let status = "PROVED";
  let message = "PROVED: red before, green after";
  if (before.timedOut) {
    status = "REFUSED";
    message = `REFUSED: test timed out on base commit after ${timeoutMs}ms`;
  } else if (beforeCmdMissing) {
    status = "REFUSED";
    message = `REFUSED: test command not found in clean worktree (exit ${before.exitCode}) — missing node_modules/venv or command not on PATH`;
  } else if (!beforeFailed) {
    status = "REFUSED";
    message = "REFUSED: test passes without your change";
  } else if (after.timedOut) {
    status = "REFUSED";
    message = `REFUSED: test timed out on current code after ${timeoutMs}ms`;
  } else if (!afterPassed) {
    status = "REFUSED";
    message = "REFUSED: test still fails on current code";
  }

  return {
    ok: status === "PROVED",
    status,
    message,
    baseRef: ref,
    baseCommit: sha,
    testFile: relTest,
    beforeExitCode: before.exitCode,
    afterExitCode: after.exitCode,
    beforeTail: before.tail,
    afterTail: after.tail,
  };
}

function main(argv = process.argv.slice(2)) {
  const getArg = (flag) => {
    const i = argv.indexOf(flag);
    return i !== -1 ? argv[i + 1] : undefined;
  };
  const testFile = getArg("--test");
  const cmd = getArg("--cmd");
  const baseRef = getArg("--base") ?? null;
  const timeoutRaw = getArg("--timeout");
  const timeoutMs = timeoutRaw !== undefined ? Number.parseInt(timeoutRaw, 10) || DEFAULT_TIMEOUT_MS : DEFAULT_TIMEOUT_MS;
  const verbose = argv.includes("--verbose");
  const asJson = argv.includes("--json");

  if (!testFile || !cmd) {
    console.error('Usage: node scripts/prove-change.mjs --test <relative-test-file> --cmd "<test-command>" [--base <ref>] [--timeout <ms>] [--verbose] [--json]');
    return 1;
  }

  try {
    const result = proveChange({ cwd: process.cwd(), testFile, cmd, baseRef, timeoutMs });
    if (asJson) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(result.message);
      if (result.ok && verbose && result.beforeTail) {
        console.log("--- before (expected failure) ---\n" + result.beforeTail);
      } else if (!result.ok) {
        const tail = result.beforeExitCode === 0 || result.beforeExitCode === 127 ? result.beforeTail : result.afterTail;
        if (tail) console.log(tail);
      }
    }
    return result.ok ? 0 : 1;
  } catch (err) {
    if (asJson) {
      console.log(JSON.stringify({ ok: false, status: "ERROR", message: err.message }, null, 2));
    } else {
      console.error(`ERROR: ${err.message}`);
    }
    return 1;
  }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  if (process.argv.slice(2).some((a) => a === "--help" || a === "-h")) { console.log("Usage: *   node scripts/prove-change.mjs --test <relative-test-file> --cmd \"<test-command>\" [--base <ref>] [--timeout <ms>] [--verbose] [--json]"); process.exit(0); }
  process.exit(main());
}
