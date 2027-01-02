#!/usr/bin/env node
/**
 * Self-contained version checker and git updater for federated-ai-skills,
 * agents, and MCP servers installed in the user's home directory (~).
 *
 * Uses only Node.js built-in modules so it can be copied directly to
 * ~/.agents/federated-update.mjs and executed from any workspace.
 */

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";

function debugFailOpen(scope, err) {
  if (process.env.FEDERATED_DEBUG === "1") {
    process.stderr.write(`[federated:debug] ${scope}: ${err?.message ?? err}\n`);
  }
}

const DEFAULT_REMOTE = process.env.FEDERATED_SKILLS_REMOTE?.trim() || "https://github.com/odeivdson/federated-ai-skills.git";
const DEFAULT_BRANCH = "main";
const MANIFEST_FILENAME = ".federated-ai-skills-manifest.json";

export function compareSemver(a, b) {
  const parse = (v) => {
    const clean = String(v ?? "0.0.0").replace(/^v/, "");
    const [core, pre] = clean.split("-", 2);
    const nums = core.split(".").map((n) => Number.parseInt(n, 10) || 0);
    return { nums, pre: pre ?? null };
  };
  const pa = parse(a);
  const pb = parse(b);

  for (let i = 0; i < 3; i++) {
    if ((pa.nums[i] ?? 0) > (pb.nums[i] ?? 0)) return 1;
    if ((pa.nums[i] ?? 0) < (pb.nums[i] ?? 0)) return -1;
  }
  if (pa.pre === pb.pre) return 0;
  if (pa.pre === null) return 1;
  if (pb.pre === null) return -1;
  return pa.pre.localeCompare(pb.pre);
}

export function toGithubRawCatalogUrl(remoteUrl, branch = DEFAULT_BRANCH) {
  if (!remoteUrl) return null;
  const trimmed = remoteUrl.trim().replace(/\.git$/, "");
  const ghHttps = trimmed.match(/^https:\/\/github\.com\/([^/]+)\/([^/]+)$/);
  if (ghHttps) {
    return `https://raw.githubusercontent.com/${ghHttps[1]}/${ghHttps[2]}/${branch}/catalog.json`;
  }
  const ghSsh = trimmed.match(/^git@github\.com:([^/]+)\/([^/]+)$/);
  if (ghSsh) {
    return `https://raw.githubusercontent.com/${ghSsh[1]}/${ghSsh[2]}/${branch}/catalog.json`;
  }
  const glHttps = trimmed.match(/^https:\/\/([^/]*gitlab[^/]*)\/(.+)$/i);
  if (glHttps) {
    return `https://${glHttps[1]}/${glHttps[2]}/-/raw/${branch}/catalog.json`;
  }
  const glSsh = trimmed.match(/^git@([^:]*gitlab[^:]*):(.+)$/i);
  if (glSsh) {
    return `https://${glSsh[1]}/${glSsh[2]}/-/raw/${branch}/catalog.json`;
  }
  const bbHttps = trimmed.match(/^https:\/\/bitbucket\.org\/([^/]+)\/([^/]+)$/);
  if (bbHttps) {
    return `https://bitbucket.org/${bbHttps[1]}/${bbHttps[2]}/raw/${branch}/catalog.json`;
  }
  return null;
}

export function diffCatalogs(localState, remoteCatalog, { remoteCommit = null } = {}) {
  const changes = [];
  const localCatalogVersion = localState?.catalogVersion ?? "0.0.0";
  const remoteCatalogVersion = remoteCatalog?.catalogVersion ?? "0.0.0";
  const catalogChanged = compareSemver(remoteCatalogVersion, localCatalogVersion) > 0;
  const localCommit = typeof localState?.gitCommit === "string" && localState.gitCommit.trim() ? localState.gitCommit.trim() : null;
  const normalizedRemoteCommit = typeof remoteCommit === "string" && remoteCommit.trim() ? remoteCommit.trim() : null;
  const commitChanged = Boolean(localCommit && normalizedRemoteCommit && localCommit !== normalizedRemoteCommit);

  const sections = [
    ["skill", "skills"],
    ["agent", "agents"],
    ["mcp", "mcps"],
  ];

  for (const [kind, section] of sections) {
    const localMap = localState?.versions?.[section] ?? {};
    for (const entry of remoteCatalog?.[section] ?? []) {
      const current = localMap[entry.name];
      if (!current) {
        changes.push({ kind, name: entry.name, from: "none", to: entry.version, type: "added" });
      } else if (compareSemver(entry.version, current) > 0) {
        changes.push({ kind, name: entry.name, from: current, to: entry.version, type: "updated" });
      }
    }
  }

  return {
    hasUpdates: catalogChanged || changes.length > 0 || commitChanged,
    catalogChanged,
    commitChanged,
    localCatalogVersion,
    remoteCatalogVersion,
    localCommit,
    remoteCommit: normalizedRemoteCommit,
    changes,
  };
}

export function findInstalledManifest(homeDir = homedir()) {
  const candidates = [
    join(homeDir, ".agents", MANIFEST_FILENAME),
    join(homeDir, ".gemini", "config", MANIFEST_FILENAME),
    join(homeDir, ".gemini", MANIFEST_FILENAME),
    join(homeDir, ".copilot", MANIFEST_FILENAME),
    join(homeDir, ".claude", MANIFEST_FILENAME),
    join(homeDir, ".cursor", MANIFEST_FILENAME),
    join(homeDir, ".codex", MANIFEST_FILENAME),
  ];

  for (const path of candidates) {
    if (!existsSync(path)) continue;
    try {
      return { path, data: JSON.parse(readFileSync(path, "utf8")) };
    } catch (err) {
      debugFailOpen("check-updates:catch1", err);
      // Skip corrupted manifest and keep checking remaining candidates.
    }
  }
  return null;
}

export function assertSafeGitRemote(value) {
  const trimmed = assertSafeGitRef(value, "remote");
  const isHttps = /^https:\/\/[^\s]+$/i.test(trimmed);
  const isSshUrl = /^ssh:\/\/[^\s]+$/i.test(trimmed);
  const isScpSsh = /^git@[A-Za-z0-9._-]+:[A-Za-z0-9._/-]+$/i.test(trimmed);
  if (!isHttps && !isSshUrl && !isScpSsh) {
    throw new Error(`Unsupported git remote scheme: ${trimmed}. Only https://, ssh://, or git@host:path are allowed.`);
  }
  return trimmed;
}

export function fetchRemoteHeadCommit({
  gitRemote = DEFAULT_REMOTE,
  gitBranch = DEFAULT_BRANCH,
  timeoutMs = 3000,
  execGit = execFileSync,
} = {}) {
  try {
    const safeRemote = assertSafeGitRemote(gitRemote);
    const safeBranch = assertSafeGitRef(gitBranch, "branch");
    const out = execGit(
      "git",
      ["-c", "protocol.ext.allow=never", "ls-remote", "--", safeRemote, `refs/heads/${safeBranch}`],
      {
        encoding: "utf8",
        timeout: timeoutMs,
        stdio: ["ignore", "pipe", "pipe"],
      },
    ).trim();
    return out.split(/\s+/)[0] || null;
  } catch (err) {
    debugFailOpen("check-updates:catch2", err);
    return null;
  }
}

export async function fetchRemoteCatalog({
  gitRemote = DEFAULT_REMOTE,
  gitBranch = DEFAULT_BRANCH,
  timeoutMs = 3000,
} = {}) {
  const rawUrl = toGithubRawCatalogUrl(gitRemote, gitBranch);
  if (rawUrl) {
    try {
      const res = await fetch(rawUrl, { signal: AbortSignal.timeout(timeoutMs) });
      if (res.ok) {
        return { source: rawUrl, catalog: await res.json() };
      }
    } catch (err) {
      debugFailOpen("check-updates:catch3", err);
      // Fallback to git ls-remote below
    }
  }

  try {
    const safeRemote = assertSafeGitRemote(gitRemote);
    const safeBranch = assertSafeGitRef(gitBranch, "branch");
    const out = execFileSync(
      "git",
      ["-c", "protocol.ext.allow=never", "ls-remote", "--", safeRemote, `refs/heads/${safeBranch}`],
      {
        encoding: "utf8",
        timeout: timeoutMs,
        stdio: ["ignore", "pipe", "pipe"],
      },
    ).trim();
    const remoteCommit = out.split(/\s+/)[0] ?? null;
    return { source: `git:${safeRemote}`, remoteCommit, catalog: null };
  } catch (err) {
    return { error: err.message };
  }
}

export function assertSafeGitRef(value, label) {
  const trimmed = String(value ?? "").trim();
  if (!trimmed || trimmed.startsWith("-") || /[\r\n\0]/.test(trimmed)) {
    throw new Error(`Invalid git ${label}: ${value}`);
  }
  return trimmed;
}

export function syncGitCacheAndInstall({
  homeDir = homedir(),
  gitRemote = DEFAULT_REMOTE,
  gitBranch = DEFAULT_BRANCH,
  buildMcps = false,
} = {}) {
  const safeRemote = assertSafeGitRemote(gitRemote);
  const safeBranch = assertSafeGitRef(gitBranch, "branch");
  const cacheDir = join(homeDir, ".agents", ".cache", "federated-ai-skills");
  mkdirSync(join(homeDir, ".agents", ".cache"), { recursive: true });

  if (!existsSync(join(cacheDir, ".git"))) {
    execFileSync(
      "git",
      ["-c", "protocol.ext.allow=never", "clone", "--depth", "1", "--branch", safeBranch, "--", safeRemote, cacheDir],
      {
        stdio: "inherit",
      },
    );
  } else {
    execFileSync(
      "git",
      ["-c", "protocol.ext.allow=never", "-C", cacheDir, "fetch", "origin", safeBranch, "--depth", "1"],
      {
        stdio: "inherit",
      },
    );
    execFileSync("git", ["-C", cacheDir, "reset", "--hard", `origin/${safeBranch}`], {
      stdio: "inherit",
    });
  }

  const installerPath = join(cacheDir, "scripts", "install-global.mjs");
  const installerArgs = [installerPath, "--home", homeDir, ...(buildMcps ? ["--build-mcps"] : [])];
  const installRes = spawnSync(process.execPath, installerArgs, {
    stdio: "inherit",
  });
  if (installRes.status !== 0) {
    throw new Error(`Global installer failed with exit code ${installRes.status}`);
  }

  return cacheDir;
}

async function promptConfirm(question) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = (await rl.question(question)).trim().toLowerCase();
    return answer === "y" || answer === "yes" || answer === "s" || answer === "sim";
  } finally {
    rl.close();
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    console.log(
      [
        "Usage: node scripts/check-updates.mjs [options]",
        "",
        "Options:",
        "  --check-only     Only check git for newer versions without prompting or applying",
        "  --apply, --yes   Download latest from git and replace installed files in ~",
        "  --force          Re-sync git cache and reinstall even when version/commit matches",
        "  --build-mcps     Also run npm install && npm run build for cached MCP packages",
        "  --remote <url>   Override git remote URL (or set FEDERATED_SKILLS_REMOTE)",
        "  --json           Output check result as JSON",
        "  --home <dir>     Override home directory (defaults to os.homedir())",
      ].join("\n"),
    );
    return 0;
  }

  const getArg = (flag) => {
    const i = args.indexOf(flag);
    return i !== -1 ? args[i + 1] : undefined;
  };

  const checkOnly = args.includes("--check-only");
  const force = args.includes("--force");
  const apply = args.includes("--apply") || args.includes("--yes") || force;
  const buildMcps = args.includes("--build-mcps");
  const jsonOut = args.includes("--json");
  const homeDir = getArg("--home") ? resolve(getArg("--home")) : homedir();
  const remoteOverride = getArg("--remote");

  const manifest = findInstalledManifest(homeDir);
  const localState = manifest?.data ?? { catalogVersion: "0.0.0", versions: {} };
  const gitRemote = remoteOverride ?? localState.gitRemote ?? DEFAULT_REMOTE;
  const gitBranch = localState.gitBranch ?? DEFAULT_BRANCH;

  const remote = await fetchRemoteCatalog({ gitRemote, gitBranch });
  if (remote.error && !force) {
    if (jsonOut) {
      console.log(JSON.stringify({ status: "offline_or_error", error: remote.error }));
    } else {
      console.log(`Update check skipped (unable to reach git remote): ${remote.error}`);
    }
    return 0;
  }

  let hasMcpUpdates = false;
  if (!remote.error && !remote.catalog) {
    const commitChanged = remote.remoteCommit && localState.gitCommit && remote.remoteCommit !== localState.gitCommit;
    if (jsonOut) {
      console.log(JSON.stringify({ status: commitChanged ? "commit_changed" : "up_to_date", ...remote }));
    } else {
      console.log(commitChanged ? `Newer commit detected on ${gitBranch}: ${remote.remoteCommit}` : "Up to date.");
    }
    if ((!commitChanged && !force) || checkOnly) return 0;
  } else if (!remote.error) {
    let diff = diffCatalogs(localState, remote.catalog);
    if (!diff.hasUpdates && localState.gitCommit) {
      const remoteCommit = fetchRemoteHeadCommit({ gitRemote, gitBranch });
      diff = diffCatalogs(localState, remote.catalog, { remoteCommit });
    }
    hasMcpUpdates = diff.changes.some((c) => c.kind === "mcp");
    if (jsonOut) {
      console.log(JSON.stringify({ status: diff.hasUpdates ? "updates_available" : "up_to_date", ...diff }));
    } else if (!diff.hasUpdates) {
      console.log(`All installed skills, agents, scripts, and MCPs are up to date (catalog v${diff.localCatalogVersion}).`);
    } else if (diff.commitChanged && !diff.catalogChanged && diff.changes.length === 0) {
      console.log(
        `Newer scripts/templates commit available on ${gitBranch} (${diff.localCommit.slice(0, 7)} -> ${diff.remoteCommit.slice(0, 7)}, catalog v${diff.remoteCatalogVersion}).`,
      );
    } else {
      console.log(
        `Updates available in git (local catalog v${diff.localCatalogVersion} -> remote v${diff.remoteCatalogVersion}):`,
      );
      for (const c of diff.changes) {
        console.log(`  - [${c.kind}] ${c.name}: ${c.from} -> ${c.to} (${c.type})`);
      }
    }

    if ((!diff.hasUpdates && !force) || checkOnly) return 0;
  }

  let shouldApply = apply;
  if (!shouldApply && process.stdin.isTTY) {
    shouldApply = await promptConfirm("Download latest version from git and replace files in ~? [y/N] ");
  }

  if (shouldApply) {
    const cacheDir = syncGitCacheAndInstall({
      homeDir,
      gitRemote,
      gitBranch,
      buildMcps: buildMcps || hasMcpUpdates,
    });
    if (jsonOut) {
      console.error(`Updated global installation in ${homeDir} from ${cacheDir}.`);
    } else {
      console.log(`Updated global installation in ${homeDir} from ${cacheDir}.`);
    }
  }

  return 0;
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  const entry = resolve(process.argv[1]);
  const self = fileURLToPath(import.meta.url);
  return process.platform === "win32" ? entry.toLowerCase() === self.toLowerCase() : entry === self;
})();
if (isMain) {
  process.exit(await main());
}
