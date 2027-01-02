/**
 * Manifest and nested hooks JSON helpers for scripts/install-global.mjs.
 * Zero external dependencies.
 */

import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";

function debugFailOpen(scope, err) {
  if (process.env.FEDERATED_DEBUG === "1") {
    process.stderr.write(`[federated:debug] ${scope}: ${err?.message ?? err}\n`);
  }
}

export const MANIFEST_FILENAME = ".federated-ai-skills-manifest.json";

export function readManifestData(manifestPath) {
  if (!existsSync(manifestPath)) {
    return {
      managedFiles: [],
      managedExtraFiles: [],
      managedHookKeys: [],
      managedClaudeHooks: false,
      managedHooksFormat: null,
    };
  }
  try {
    const parsed = JSON.parse(readFileSync(manifestPath, "utf8"));
    return {
      managedFiles: Array.isArray(parsed.managedFiles) ? parsed.managedFiles : [],
      managedExtraFiles: Array.isArray(parsed.managedExtraFiles) ? parsed.managedExtraFiles : [],
      managedHookKeys: Array.isArray(parsed.managedHookKeys) ? parsed.managedHookKeys : [],
      managedClaudeHooks: Boolean(parsed.managedClaudeHooks),
      managedHooksFormat: typeof parsed.managedHooksFormat === "string" ? parsed.managedHooksFormat : null,
    };
  } catch (err) {
    debugFailOpen("install-manifest:catch1", err);
    return {
      managedFiles: [],
      managedExtraFiles: [],
      managedHookKeys: [],
      managedClaudeHooks: false,
      managedHooksFormat: null,
    };
  }
}

export function readJsonObject(filePath) {
  if (!existsSync(filePath)) return {};
  try {
    const parsed = JSON.parse(readFileSync(filePath, "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch (err) {
    debugFailOpen("install-manifest:catch2", err);
    return {};
  }
}

export function isManagedHookEntry(entry) {
  const hasManagedCmd = (cmd) =>
    typeof cmd === "string" && cmd.replaceAll("\\", "/").includes("scripts/hook-guard.mjs");
  if (hasManagedCmd(entry?.command)) {
    return true;
  }
  const handlers = Array.isArray(entry?.hooks) ? entry.hooks : [];
  return handlers.some((h) => hasManagedCmd(h?.command));
}

export function mergeNestedHooksFile(filePath, managedEventMap, { rootDefaults = {}, strictHooksRoot = false } = {}) {
  const baseObj = strictHooksRoot ? {} : { ...readJsonObject(filePath) };
  const rawExisting = readJsonObject(filePath);
  const existingHooks =
    rawExisting.hooks && typeof rawExisting.hooks === "object" && !Array.isArray(rawExisting.hooks)
      ? { ...rawExisting.hooks }
      : {};
  for (const [eventName, entries] of Object.entries(managedEventMap)) {
    const prev = Array.isArray(existingHooks[eventName]) ? existingHooks[eventName] : [];
    const preserved = prev.filter((item) => !isManagedHookEntry(item));
    existingHooks[eventName] = [...preserved, ...entries];
  }
  const output = { ...rootDefaults, ...baseObj, hooks: existingHooks };
  writeFileSync(filePath, `${JSON.stringify(output, null, 2)}\n`, "utf8");
}

export function removeNestedHooksFile(filePath, { ignoreRootKeys = [] } = {}) {
  if (!existsSync(filePath)) return;
  const data = { ...readJsonObject(filePath) };
  if (!data.hooks || typeof data.hooks !== "object" || Array.isArray(data.hooks)) return;
  const nextHooks = {};
  for (const [eventName, entries] of Object.entries(data.hooks)) {
    if (!Array.isArray(entries)) {
      nextHooks[eventName] = entries;
      continue;
    }
    const remaining = entries.filter((item) => !isManagedHookEntry(item));
    if (remaining.length > 0) {
      nextHooks[eventName] = remaining;
    }
  }
  if (Object.keys(nextHooks).length === 0) {
    delete data.hooks;
  } else {
    data.hooks = nextHooks;
  }
  const remainingUserKeys = Object.keys(data).filter((k) => !ignoreRootKeys.includes(k));
  if (remainingUserKeys.length === 0) {
    rmSync(filePath, { force: true });
  } else {
    writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  }
}

if (process.argv[1] && (await import("node:path")).resolve(process.argv[1]).toLowerCase() === (await import("node:url")).fileURLToPath(import.meta.url).toLowerCase()) {
  console.error("Internal helper module. Run: node scripts/install-global.mjs");
  process.exit(1);
}
