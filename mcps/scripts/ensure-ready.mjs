#!/usr/bin/env node
import { execSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const mcpsDir = resolve(scriptDir, "..");
const packagesDir = resolve(mcpsDir, "packages");

const requiredArtifacts = readdirSync(packagesDir, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(resolve(packagesDir, d.name, "package.json")))
  .map((d) => resolve(packagesDir, d.name, "dist/index.js"));

const missing = requiredArtifacts.filter((p) => !existsSync(p));
if (missing.length === 0) {
  console.log("MCPs ready: all dist/index.js entrypoints are built.");
  process.exit(0);
}

console.log(`Missing ${missing.length} built MCP artifact(s). Initializing mcps workspace...`);
if (!existsSync(resolve(mcpsDir, "node_modules"))) {
  const installCmd = existsSync(resolve(mcpsDir, "package-lock.json")) ? "npm ci" : "npm install";
  execSync(installCmd, { cwd: mcpsDir, stdio: "inherit" });
}
execSync("npm run build", { cwd: mcpsDir, stdio: "inherit" });
console.log("MCPs initialized and built successfully.");
