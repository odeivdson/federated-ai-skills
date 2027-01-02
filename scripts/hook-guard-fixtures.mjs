import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
export const HOOK_SCRIPT = resolve(__dirname, "hook-guard.mjs");

export function makeFixture() {
  const root = mkdtempSync(join(tmpdir(), "fais-hook-"));
  const repoDir = join(root, "orders-service");
  const artifactDir = join(root, "ide-brain", "conv-123");
  const tempBaseDir = join(root, "temp-artifacts");
  mkdirSync(join(repoDir, "src"), { recursive: true });
  mkdirSync(artifactDir, { recursive: true });
  mkdirSync(tempBaseDir, { recursive: true });
  writeFileSync(join(repoDir, "src", "order.js"), "export function createOrder() {\n  return true;\n}\n", "utf8");
  return { root, repoDir, artifactDir, tempBaseDir };
}

if (process.argv[1] && (await import("node:path")).resolve(process.argv[1]).toLowerCase() === (await import("node:url")).fileURLToPath(import.meta.url).toLowerCase()) {
  console.error("Internal library module (not meant to be executed directly).");
  process.exit(1);
}
