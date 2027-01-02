#!/usr/bin/env node
/**
 * Zero-dependency internal Markdown relative link checker.
 * Ignores external URLs (http/https/mailto), anchor-only links (#...), and fenced code blocks.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");

const SKIP_DIRS = new Set([".git", "node_modules", "dist", "build", ".venv"]);
const LINK_RE = /\[[^\]]*\]\(([^)]+)\)/g;

function walkMarkdown(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      walkMarkdown(full, out);
    } else if (entry.endsWith(".md")) {
      out.push(full);
    }
  }
  return out;
}

export function extractRelativeLinks(markdown) {
  const links = [];
  const lines = String(markdown).split(/\r?\n/);
  let inFence = false;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    // Strip inline code spans before scanning markdown links
    const sanitized = line.replace(/`[^`]*`/g, "");
    for (const match of sanitized.matchAll(LINK_RE)) {
      const raw = match[1].trim().split(/\s+/)[0].replace(/^<|>$/g, "");
      if (!raw || raw.startsWith("#")) continue;
      if (/^(?:https?|mailto|file|conversation|tel):/i.test(raw)) continue;
      const target = raw.split("#")[0].split("?")[0];
      if (!target || target.includes("{") || target.includes("<")) continue;
      links.push({ line: i + 1, raw, target });
    }
  }
  return links;
}

export function checkMarkdownLinks(rootDir = ROOT) {
  const start = Date.now();
  const files = walkMarkdown(rootDir);
  const broken = [];

  for (const file of files) {
    const content = readFileSync(file, "utf8");
    const links = extractRelativeLinks(content);
    for (const link of links) {
      const resolved = resolve(dirname(file), link.target);
      if (!existsSync(resolved)) {
        broken.push({
          file: relative(rootDir, file).replaceAll("\\", "/"),
          line: link.line,
          target: link.raw,
        });
      }
    }
  }

  const durationMs = Date.now() - start;
  return {
    ok: broken.length === 0,
    filesChecked: files.length,
    broken,
    warnings: [],
    errors: broken.map((b) => `${b.file}:${b.line} -> ${b.target}`),
    durationMs,
    exitCode: broken.length === 0 ? 0 : 1,
  };
}

function main(argv = process.argv.slice(2)) {
  const asJson = argv.includes("--json");
  const result = checkMarkdownLinks(ROOT);
  if (asJson) {
    console.log(JSON.stringify(result, null, 2));
  } else if (result.ok) {
    console.log(`LINKS OK: ${result.filesChecked} markdown file(s) checked (${result.durationMs}ms).`);
  } else {
    console.error(`LINKS FAILED: ${result.broken.length} broken relative link(s):`);
    for (const err of result.errors) console.error(`  - ${err}`);
  }
  process.exit(result.exitCode);
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  const self = resolve(fileURLToPath(import.meta.url));
  const arg = resolve(process.argv[1]);
  return process.platform === "win32" ? self.toLowerCase() === arg.toLowerCase() : self === arg;
})();
if (isMain) {
  if (process.argv.slice(2).some((a) => a === "--help" || a === "-h")) { console.log("Usage: node scripts/check-links.mjs [options]"); process.exit(0); }
  main();
}
