#!/usr/bin/env node
/**
 * Zero-dependency API / JSON Schema contract diff helper.
 *
 * Compares two OpenAPI/Swagger or JSON Schema documents (from file paths or `git show <ref>:<file>`)
 * and classifies changes as BREAKING vs. ADDITIVE without loading entire specs into agent context.
 *
 * Usage:
 *   node scripts/diff-contracts.mjs --before <old.json> --after <new.json> [--json] [--summary]
 *   node scripts/diff-contracts.mjs --file <path> --base <git-ref> [--head <git-ref>] [--json] [--summary]
 */

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HTTP_METHODS = new Set(["get", "post", "put", "patch", "delete", "head", "options"]);

function parseJsonSafe(raw, label) {
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new Error(`Failed to parse JSON for ${label}: ${err.message}`);
  }
}

function compareSchemaObject(before, after, path, changes) {
  if (!before || !after || typeof before !== "object" || typeof after !== "object") return;

  if (before.type && after.type && before.type !== after.type) {
    changes.push({ kind: "BREAKING", rule: "type-changed", path, detail: `${before.type} -> ${after.type}` });
  }

  if (Array.isArray(before.enum)) {
    const afterEnum = new Set(Array.isArray(after.enum) ? after.enum.map(String) : []);
    for (const val of before.enum) {
      if (!afterEnum.has(String(val))) {
        changes.push({ kind: "BREAKING", rule: "enum-value-removed", path, detail: `removed "${val}"` });
      }
    }
    if (Array.isArray(after.enum)) {
      const beforeEnum = new Set(before.enum.map(String));
      for (const val of after.enum) {
        if (!beforeEnum.has(String(val))) {
          changes.push({ kind: "ADDITIVE", rule: "enum-value-added", path, detail: `added "${val}"` });
        }
      }
    }
  }

  const beforeReq = new Set(Array.isArray(before.required) ? before.required : []);
  const afterReq = new Set(Array.isArray(after.required) ? after.required : []);
  for (const field of afterReq) {
    if (!beforeReq.has(field)) {
      changes.push({ kind: "BREAKING", rule: "required-field-added", path: `${path}.${field}`, detail: `field "${field}" became required` });
    }
  }

  const beforeProps = before.properties && typeof before.properties === "object" ? before.properties : {};
  const afterProps = after.properties && typeof after.properties === "object" ? after.properties : {};

  for (const key of Object.keys(beforeProps)) {
    if (!(key in afterProps)) {
      changes.push({ kind: "BREAKING", rule: "property-removed", path: `${path}.${key}`, detail: `property "${key}" removed` });
    } else {
      compareSchemaObject(beforeProps[key], afterProps[key], `${path}.${key}`, changes);
    }
  }
  for (const key of Object.keys(afterProps)) {
    if (!(key in beforeProps)) {
      const req = afterReq.has(key);
      changes.push({
        kind: req ? "BREAKING" : "ADDITIVE",
        rule: req ? "required-property-added" : "property-added",
        path: `${path}.${key}`,
        detail: req ? `new required property "${key}"` : `new optional property "${key}"`,
      });
    }
  }
}

export function diffContracts(beforeDoc, afterDoc) {
  const changes = [];
  const isOpenApi = Boolean(beforeDoc?.paths || afterDoc?.paths || beforeDoc?.openapi || afterDoc?.openapi || beforeDoc?.swagger || afterDoc?.swagger);

  if (isOpenApi) {
    const beforePaths = beforeDoc?.paths || {};
    const afterPaths = afterDoc?.paths || {};
    for (const route of Object.keys(beforePaths)) {
      if (!(route in afterPaths)) {
        changes.push({ kind: "BREAKING", rule: "path-removed", path: route, detail: `route "${route}" removed` });
        continue;
      }
      const bOps = beforePaths[route] || {};
      const aOps = afterPaths[route] || {};
      for (const method of Object.keys(bOps)) {
        if (!HTTP_METHODS.has(method.toLowerCase())) continue;
        if (!(method in aOps)) {
          changes.push({ kind: "BREAKING", rule: "operation-removed", path: `${method.toUpperCase()} ${route}`, detail: "HTTP operation removed" });
          continue;
        }
        const bParams = new Map((bOps[method]?.parameters || []).map((p) => [`${p.in}:${p.name}`, p]));
        const aParams = new Map((aOps[method]?.parameters || []).map((p) => [`${p.in}:${p.name}`, p]));
        for (const [k, p] of bParams) {
          if (!aParams.has(k)) {
            changes.push({ kind: "BREAKING", rule: "param-removed", path: `${method.toUpperCase()} ${route}`, detail: `parameter ${k} removed` });
          } else {
            const np = aParams.get(k);
            if (!p.required && np.required) {
              changes.push({ kind: "BREAKING", rule: "param-became-required", path: `${method.toUpperCase()} ${route}`, detail: `parameter ${k} became required` });
            }
            if (p.schema && np.schema) compareSchemaObject(p.schema, np.schema, `${method.toUpperCase()} ${route}(${k})`, changes);
          }
        }
        for (const [k, np] of aParams) {
          if (!bParams.has(k)) {
            changes.push({
              kind: np.required ? "BREAKING" : "ADDITIVE",
              rule: np.required ? "required-param-added" : "param-added",
              path: `${method.toUpperCase()} ${route}`,
              detail: `parameter ${k} added`,
            });
          }
        }
      }
      for (const method of Object.keys(aOps)) {
        if (!HTTP_METHODS.has(method.toLowerCase())) continue;
        if (!(method in bOps)) {
          changes.push({ kind: "ADDITIVE", rule: "operation-added", path: `${method.toUpperCase()} ${route}`, detail: "HTTP operation added" });
        }
      }
    }
    for (const route of Object.keys(afterPaths)) {
      if (!(route in beforePaths)) {
        changes.push({ kind: "ADDITIVE", rule: "path-added", path: route, detail: `route "${route}" added` });
      }
    }

    const bSchemas = beforeDoc?.components?.schemas || beforeDoc?.definitions || {};
    const aSchemas = afterDoc?.components?.schemas || afterDoc?.definitions || {};
    for (const name of Object.keys(bSchemas)) {
      if (!(name in aSchemas)) {
        changes.push({ kind: "BREAKING", rule: "schema-removed", path: `schemas.${name}`, detail: `schema "${name}" removed` });
      } else {
        compareSchemaObject(bSchemas[name], aSchemas[name], `schemas.${name}`, changes);
      }
    }
    for (const name of Object.keys(aSchemas)) {
      if (!(name in bSchemas)) {
        changes.push({ kind: "ADDITIVE", rule: "schema-added", path: `schemas.${name}`, detail: `schema "${name}" added` });
      }
    }
  } else {
    compareSchemaObject(beforeDoc, afterDoc, "$", changes);
  }

  const breakingCount = changes.filter((c) => c.kind === "BREAKING").length;
  const additiveCount = changes.filter((c) => c.kind === "ADDITIVE").length;
  return {
    ok: breakingCount === 0,
    compatibility: breakingCount > 0 ? "BREAKING" : additiveCount > 0 ? "ADDITIVE" : "UNCHANGED",
    breakingCount,
    additiveCount,
    changes,
  };
}

function getFlag(args, flag) {
  const i = args.indexOf(flag);
  return i !== -1 && args[i + 1] ? args[i + 1] : null;
}

function formatSummary(res) {
  const lines = [
    `# Contract Evolution Diff — \`${res.compatibility}\``,
    `- **Breaking:** ${res.breakingCount} | **Additive:** ${res.additiveCount}`,
  ];
  if (res.changes.length === 0) {
    lines.push("- No contract changes detected.");
    return lines.join("\n");
  }
  lines.push("", "| Kind | Rule | Path | Detail |", "| :--- | :--- | :--- | :--- |");
  for (const c of res.changes.slice(0, 60)) {
    lines.push(`| ${c.kind} | \`${c.rule}\` | \`${c.path}\` | ${c.detail} |`);
  }
  if (res.changes.length > 60) {
    lines.push(`| ... | truncated | — | ${res.changes.length - 60} more change(s) |`);
  }
  return lines.join("\n");
}

function main(argv = process.argv.slice(2)) {
  const beforePath = getFlag(argv, "--before");
  const afterPath = getFlag(argv, "--after");
  const file = getFlag(argv, "--file");
  const baseRef = getFlag(argv, "--base");
  const headRef = getFlag(argv, "--head");
  const asJson = argv.includes("--json");

  let beforeRaw;
  let afterRaw;
  if (beforePath && afterPath) {
    if (!existsSync(resolve(beforePath)) || !existsSync(resolve(afterPath))) {
      console.error("Both --before and --after files must exist.");
      process.exit(1);
    }
    beforeRaw = readFileSync(resolve(beforePath), "utf8");
    afterRaw = readFileSync(resolve(afterPath), "utf8");
  } else if (file && baseRef) {
    beforeRaw = execFileSync("git", ["show", `${baseRef}:${file}`], { encoding: "utf8" });
    afterRaw = headRef
      ? execFileSync("git", ["show", `${headRef}:${file}`], { encoding: "utf8" })
      : readFileSync(resolve(file), "utf8");
  } else {
    console.error("Usage: node scripts/diff-contracts.mjs (--before <old> --after <new> | --file <path> --base <ref>) [--json] [--summary]");
    process.exit(1);
  }

  const result = diffContracts(parseJsonSafe(beforeRaw, "before"), parseJsonSafe(afterRaw, "after"));
  console.log(asJson ? JSON.stringify(result, null, 2) : formatSummary(result));
  process.exit(result.ok ? 0 : 1);
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  const self = resolve(fileURLToPath(import.meta.url));
  const arg = resolve(process.argv[1]);
  return process.platform === "win32" ? self.toLowerCase() === arg.toLowerCase() : self === arg;
})();
if (isMain) main();
