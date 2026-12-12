#!/usr/bin/env node
import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const mcpsDir = resolve(scriptDir, "..");

const requiredArtifacts = [
  resolve(mcpsDir, "packages/shared/dist/index.js"),
  resolve(mcpsDir, "packages/mcp-jira/dist/index.js"),
  resolve(mcpsDir, "packages/mcp-observability/dist/index.js"),
  resolve(mcpsDir, "packages/mcp-data-readonly/dist/index.js"),
  resolve(mcpsDir, "packages/mcp-freshservice/dist/index.js"),
];

const missing = requiredArtifacts.filter((p) => !existsSync(p));
if (missing.length === 0) {
  console.log("MCPs ready: all dist/index.js entrypoints are built.");
  process.exit(0);
}

console.log(`Missing ${missing.length} built MCP artifact(s). Initializing mcps workspace...`);
if (!existsSync(resolve(mcpsDir, "node_modules"))) {
  execSync("npm install", { cwd: mcpsDir, stdio: "inherit" });
}
execSync("npm run build", { cwd: mcpsDir, stdio: "inherit" });
console.log("MCPs initialized and built successfully.");
