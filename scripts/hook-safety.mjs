/**
 * Secret protection, destructive command HITL gates, and high-risk file checks
 * extracted from scripts/hook-guard.mjs (zero external dependencies).
 */
import { basename, relative, resolve } from "node:path";

export const HYGIENE_SELF_FILES_RE = /(?:^|\/)(?:check-repo-hygiene|validate-repo|hook-guard)(?:\.test)?\.mjs$/i;
export const TEST_OR_EXAMPLE_PATH_RE = /(?:^|\/)(?:tests?|__tests__|examples|templates|fixtures)\/|\.(?:test|spec)\.[a-z0-9]+$/i;

export const HIGH_RISK_FILE_RULES = [
  {
    domain: "Shared Contract / Schema",
    match: (rel) =>
      /(?:^|\/)contracts\//i.test(rel) ||
      /\.(?:proto|avsc)$/i.test(rel) ||
      /(?:^|\/)(?:openapi|swagger|asyncapi)[^/]*\.(?:ya?ml|json)$/i.test(rel),
  },
  {
    domain: "Database DDL / Migration",
    match: (rel) =>
      /(?:^|\/)migrations\//i.test(rel) ||
      /(?:migration|alter|ddl)[^/]*\.sql$/i.test(rel) ||
      /\.(?:up|down)\.sql$/i.test(rel),
  },
  {
    domain: "Camunda BPMN / DMN Workflow",
    match: (rel) => /\.(?:bpmn|dmn)$/i.test(rel),
  },
  {
    domain: "Production IaC / Infrastructure",
    match: (rel) =>
      /(?:^|\/)values[.-]prod(?:uction)?\.ya?ml$/i.test(rel) ||
      /\.tf$/i.test(rel),
  },
];

export const DESTRUCTIVE_COMMAND_RULES = [
  { label: "force git push", re: /\bgit\s+push\b[^\n]*(?:--force(?:-with-lease)?|\s-f(?:\s|$))/i },
  { label: "destructive git reset/clean", re: /\bgit\s+(?:reset\s+--hard|clean\s+-[a-z]*f[a-z]*d|clean\s+-[a-z]*d[a-z]*f)/i },
  { label: "destructive SQL DDL", re: /\b(?:DROP\s+(?:TABLE|DATABASE|SCHEMA)|TRUNCATE\s+TABLE)\b/i },
  { label: "cluster/IaC mutation or destroy", re: /\b(?:kubectl\s+(?:delete|apply)|helm\s+(?:uninstall|delete|upgrade)|terraform\s+(?:destroy|apply))\b/i },
  { label: "recursive root/home delete", re: /\brm\s+-[a-z]*r[a-z]*f[a-z]*\s+(?:\/(?:\s|$)|~|\.\.?\/?(?:\s|$))|\brm\s+-[a-z]*f[a-z]*r[a-z]*\s+(?:\/(?:\s|$)|~|\.\.?\/?(?:\s|$))/i },
];

export const SECRET_FILE_BASENAME_RE =
  /^(?:\.env(?:\.(?!example$|sample$|template$|dist$)[A-Za-z0-9._-]+)?|id_rsa|id_ed25519|id_ecdsa|id_dsa|credentials\.json|\.npmrc|\.pypirc)$/i;

export const SECRET_FILE_EXT_RE = /\.(?:pem|key|pfx|p12)$/i;

export const SECRET_COMMAND_RULES = [
  {
    label: "reading .env secrets file",
    re: /\b(?:cat|type|more|less|head|tail|bat|get-content|gc|sed|awk)\b[^\n|;&]*?(?:^|[\s"'/\\])\.env(?:\.(?!example\b|sample\b|template\b|dist\b)[A-Za-z0-9._-]+)?(?=[\s"'|;&]|$)/i,
  },
  {
    label: "reading private key or credential file",
    re: /\b(?:cat|type|more|less|head|tail|bat|get-content|gc)\b[^\n|;&]*?(?:id_rsa|id_ed25519|id_ecdsa|id_dsa|credentials\.json|\.npmrc|\.pypirc|\.(?:pem|key|pfx|p12))(?=[\s"'|;&]|$)/i,
  },
  {
    label: "dumping environment variables",
    re: /(?:^|[;&|]\s*)(?:printenv(?:\s|$|[;&|])|env\s*(?:$|[;&|])|(?:get-childitem|gci|dir|ls)\s+env:)/i,
  },
];

export const SAFE_ENV_NAMES_ONLY_RE =
  /^\s*(?:get-childitem|gci|dir|ls)\s+env:\s*(?:\|\s*where-object\s*\{\s*\$_\.name\s+-(?:i?match|i?like|i?eq|i?ne)\s+['"][^'"]+['"]\s*\}\s*)?\|\s*(?:select-object|select)\s+(?:-expandproperty\s+name|name)(?:\s*\|\s*(?:sort-object|sort|measure-object|measure))?\s*$/i;

export function isReadTool(toolName) {
  return /^(?:view_file|view_file_outline|view_code_item|read_file|get_file|get_file_contents|read|view|list_dir|find_by_name|grep|grep_search|ripgrep|glob|file_search|text_search|semantic_search)$/i.test(
    toolName,
  );
}

export function isSecretFilePath(targetPath) {
  const base = basename(String(targetPath ?? ""));
  if (!base) return false;
  return SECRET_FILE_BASENAME_RE.test(base) || SECRET_FILE_EXT_RE.test(base);
}

export function checkCommandSafety(command) {
  if (!command) return null;
  for (const rule of SECRET_COMMAND_RULES) {
    if (rule.re.test(command)) {
      if (rule.label === "dumping environment variables" && SAFE_ENV_NAMES_ONLY_RE.test(command)) {
        continue;
      }
      const hint =
        rule.label === "dumping environment variables"
          ? " To check variable names only (no values), use 'Get-ChildItem Env: | Select-Object -ExpandProperty Name' or run 'node ~/.agents/scripts/doctor.mjs'."
          : "";
      return {
        guard: "secret-read-blocker",
        decision: "deny",
        reason: `BLOCKED by federated-safety-guard: Potential secret exfiltration (${rule.label}). Never print .env files, private keys, or full environment variables into agent output.${hint}`,
      };
    }
  }
  for (const rule of DESTRUCTIVE_COMMAND_RULES) {
    if (rule.re.test(command)) {
      return {
        guard: "hitl-command",
        decision: "force_ask",
        reason: `[federated-safety-guard] High-risk command detected (${rule.label}). Explicit human confirmation is required before running: ${command.slice(0, 160)}`,
      };
    }
  }
  return null;
}

export function checkFileSafety(targetPath, content, workspaceRoot, { isPathInsideFn, scanBufferFn }) {
  const relPath = isPathInsideFn(workspaceRoot, targetPath)
    ? relative(resolve(workspaceRoot), resolve(targetPath)).replaceAll("\\", "/")
    : basename(targetPath);

  if (content && !HYGIENE_SELF_FILES_RE.test(relPath)) {
    const findings = scanBufferFn(Buffer.from(content, "utf8"), relPath);
    const secret = findings.find((f) => f.category === "secret");
    if (secret) {
      return {
        guard: "secret-blocker",
        decision: "deny",
        reason: `BLOCKED by federated-safety-guard: ${secret.message} in ${relPath}:${secret.line}. Never write hardcoded credentials or private keys; use environment variables or secret stores.`,
      };
    }
    const theater = findings.find((f) => f.category === "theater-test");
    if (theater) {
      return {
        guard: "theater-test-blocker",
        decision: "deny",
        reason: `BLOCKED by federated-safety-guard: ${theater.message} in ${relPath}:${theater.line}. Replace tautological theater tests with real behavioral/edge-case assertions.`,
      };
    }
  }

  if (isPathInsideFn(workspaceRoot, targetPath) && !TEST_OR_EXAMPLE_PATH_RE.test(relPath)) {
    for (const rule of HIGH_RISK_FILE_RULES) {
      if (rule.match(relPath)) {
        return {
          guard: "hitl-file",
          decision: "force_ask",
          reason: `[federated-safety-guard] High-risk domain edit (${rule.domain}): ${relPath}. Confirm scope, backward compatibility, and rollback plan before modifying.`,
        };
      }
    }
  }

  return null;
}

if (process.argv[1] && (await import("node:path")).resolve(process.argv[1]).toLowerCase() === (await import("node:url")).fileURLToPath(import.meta.url).toLowerCase()) {
  console.error("Internal helper module. Run: node scripts/hook-guard.mjs");
  process.exit(1);
}
