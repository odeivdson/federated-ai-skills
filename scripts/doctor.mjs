#!/usr/bin/env node
/**
 * Unified onboarding & readiness doctor for federated-ai-skills (Node.js stdlib only).
 *
 * Checks:
 * - Node.js runtime & catalog.json presence
 * - Git core.hooksPath configuration (.githooks)
 * - Optional context bindings (--context <path>) reusing check-context.mjs
 * - Bundled MCP build artifacts & declarative environment policy (never prints secret values)
 */

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkAll, parseContextYaml } from "./check-context.mjs";
import { ROOT } from "./validate-repo.mjs";

const ENV_STATUS_GROUPS = [
  ["jira", ["JIRA_BASE_URL", "JIRA_API_TOKEN"]],
  ["observability-es", ["ES_URL"]],
  ["observability-grafana", ["GRAFANA_URL", "GRAFANA_API_TOKEN"]],
  ["observability-dynatrace", ["DYNATRACE_URL", "DYNATRACE_API_TOKEN"]],
  ["freshservice", ["FRESHSERVICE_BASE_URL", "FRESHSERVICE_API_KEY"]],
  ["git-hosting", ["GIT_TOKEN"]],
  ["confluence", ["CONFLUENCE_BASE_URL", "CONFLUENCE_API_TOKEN"]],
  ["kafka", ["KAFKA_REST_URL"]],
  ["rabbitmq", ["RABBITMQ_MGMT_URL"]],
  ["postgres", ["POSTGRES_URL"]],
  ["redis", ["REDIS_URL"]],
  ["mongodb", ["MONGODB_URI"]],
  ["sybase", ["SYBASE_CONNECTION_STRING"]],
];

export function validateMcpPolicy(policyPath, packagesDir) {
  const errors = [];
  if (!existsSync(policyPath)) {
    return { ok: false, errors: [`MCP policy file not found: ${policyPath}`], serverCount: 0 };
  }

  let policy;
  try {
    policy = JSON.parse(readFileSync(policyPath, "utf8"));
  } catch (err) {
    return { ok: false, errors: [`Invalid JSON in MCP policy: ${err.message}`], serverCount: 0 };
  }

  const prodEnv = policy?.environments?.prod;
  if (!prodEnv || prodEnv.allowGatedWrites !== false) {
    errors.push("environments.prod.allowGatedWrites must be explicitly false.");
  }

  const servers = policy?.servers ?? {};
  for (const [name, cfg] of Object.entries(servers)) {
    const mode = cfg?.mode;
    if (mode !== "read-only" && mode !== "read-write-gated") {
      errors.push(`Server '${name}' has invalid mode '${mode}'.`);
      continue;
    }
    if (mode === "read-write-gated") {
      if (cfg.requireDryRun !== true) {
        errors.push(`Gated-write server '${name}' must set requireDryRun: true.`);
      }
      if (cfg.requireHumanApproval !== true) {
        errors.push(`Gated-write server '${name}' must set requireHumanApproval: true.`);
      }
    }
  }

  if (existsSync(packagesDir)) {
    const discovered = readdirSync(packagesDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && d.name !== "shared" && existsSync(resolve(packagesDir, d.name, "package.json")))
      .map((d) => d.name)
      .sort();

    for (const pkg of discovered) {
      if (!(pkg in servers)) {
        errors.push(`MCP package '${pkg}' is missing from mcp-policy servers.`);
      }
    }
  }

  return { ok: errors.length === 0, errors, serverCount: Object.keys(servers).length };
}

function getGitHooksPath(root) {
  try {
    return execFileSync("git", ["config", "--get", "core.hooksPath"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
}

export function runDoctor({ root = ROOT, contextPath = null, policyPath = null, env = process.env } = {}) {
  const checks = [];

  const catalogExists = existsSync(resolve(root, "catalog.json"));
  checks.push({
    name: "catalog",
    status: catalogExists ? "OK" : "FAIL",
    detail: catalogExists ? "catalog.json found" : "catalog.json missing",
  });

  checks.push({
    name: "node",
    status: "OK",
    detail: `Node.js ${process.version}`,
  });

  const hooksPath = getGitHooksPath(root);
  checks.push({
    name: "git-hooks",
    status: hooksPath ? "OK" : "WARN",
    detail: hooksPath ? `core.hooksPath=${hooksPath}` : "core.hooksPath not set (run: git config core.hooksPath .githooks)",
  });

  if (contextPath) {
    const absCtx = isAbsolute(contextPath) ? contextPath : resolve(root, contextPath);
    if (!existsSync(absCtx)) {
      checks.push({
        name: "context",
        status: "UNVERIFIED",
        detail: `Context file not found: ${absCtx}`,
      });
    } else {
      const values = parseContextYaml(absCtx);
      const { allReady, lines } = checkAll(values, root);
      const missingCount = lines.filter((l) => l.startsWith("[MISSING]")).length;
      checks.push({
        name: "context",
        status: allReady ? "OK" : "WARN",
        detail: allReady
          ? `All ${lines.length} artifacts ready for ${contextPath}`
          : `${missingCount} artifact(s) missing required placeholders in ${contextPath}`,
      });
    }
  } else {
    checks.push({
      name: "context",
      status: "UNVERIFIED",
      detail: "No --context file supplied (pass --context .ai/context.yaml to verify bindings)",
    });
  }

  const packagesDir = resolve(root, "mcps", "packages");
  if (existsSync(packagesDir)) {
    const pkgs = readdirSync(packagesDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && d.name !== "shared" && existsSync(resolve(packagesDir, d.name, "package.json")))
      .map((d) => d.name)
      .sort();
    const builtCount = pkgs.filter((p) => existsSync(resolve(packagesDir, p, "dist", "index.js"))).length;
    checks.push({
      name: "mcp-builds",
      status: builtCount === pkgs.length ? "OK" : "WARN",
      detail: `${builtCount}/${pkgs.length} MCP server(s) built`,
    });
  } else {
    checks.push({
      name: "mcp-builds",
      status: "UNVERIFIED",
      detail: "mcps/packages directory not found",
    });
  }

  const resolvedPolicy = policyPath
    ? (isAbsolute(policyPath) ? policyPath : resolve(root, policyPath))
    : resolve(root, "mcps", "mcp-policy.example.json");
  const policyResult = validateMcpPolicy(resolvedPolicy, packagesDir);
  checks.push({
    name: "mcp-policy",
    status: policyResult.ok ? "OK" : "FAIL",
    detail: policyResult.ok
      ? `Policy valid (${policyResult.serverCount} servers, prod writes blocked)`
      : policyResult.errors.join("; "),
  });

  const configuredEnv = ENV_STATUS_GROUPS
    .filter(([, keys]) => keys.every((k) => Boolean(env[k]?.trim())))
    .map(([label]) => label);
  checks.push({
    name: "mcp-env",
    status: configuredEnv.length > 0 ? "OK" : "UNVERIFIED",
    detail: configuredEnv.length > 0
      ? `Configured (values hidden): ${configuredEnv.join(", ")}`
      : "No MCP credentials detected in environment (offline mode)",
  });

  const hasFail = checks.some((c) => c.status === "FAIL");
  return { ok: !hasFail, checks };
}

function main() {
  const args = process.argv.slice(2);
  const asJson = args.includes("--json");
  const ctxIdx = args.indexOf("--context");
  const contextPath = ctxIdx !== -1 && args[ctxIdx + 1] ? args[ctxIdx + 1] : null;
  const polIdx = args.indexOf("--policy");
  const policyPath = polIdx !== -1 && args[polIdx + 1] ? args[polIdx + 1] : null;

  const result = runDoctor({ root: ROOT, contextPath, policyPath });
  if (asJson) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log("=== Federated AI Skills Doctor ===");
    for (const c of result.checks) {
      const tag = `[${c.status}]`.padEnd(12);
      console.log(`${tag} ${c.name}: ${c.detail}`);
    }
  }
  return result.ok ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main());
}
