/**
 * Shared zero-dependency helpers extracted from scripts/*.mjs (#59).
 */
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

export const DEFAULT_IGNORE_DIRS = new Set(["node_modules", ".git", "dist", "bin", "obj", "build", "out"]);

/**
 * Emit fail-open diagnostic errors to stderr only when FEDERATED_DEBUG=1.
 */
export function debugFailOpen(scope, err) {
  if (process.env.FEDERATED_DEBUG === "1") {
    process.stderr.write(`[federated:debug] ${scope}: ${err?.message ?? err}\n`);
  }
}

/**
 * Recursively collect files matching `predicate(fullPath, name)` under `target`.
 */
export function collectFiles(target, predicate, { ignoreDirs = DEFAULT_IGNORE_DIRS } = {}, out = []) {
  if (!existsSync(target)) return out;
  const st = statSync(target);
  if (st.isFile()) {
    if (predicate(target, target)) out.push(target);
    return out;
  }
  for (const entry of readdirSync(target, { withFileTypes: true })) {
    if (ignoreDirs.has(entry.name)) continue;
    const full = join(target, entry.name);
    if (entry.isDirectory()) {
      collectFiles(full, predicate, { ignoreDirs }, out);
    } else if (predicate(full, entry.name)) {
      out.push(full);
    }
  }
  return out;
}

if (process.argv[1] && (await import("node:path")).resolve(process.argv[1]).toLowerCase() === (await import("node:url")).fileURLToPath(import.meta.url).toLowerCase()) {
  console.error("Internal library module (not meant to be executed directly).");
  process.exit(1);
}
