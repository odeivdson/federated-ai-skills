#!/usr/bin/env node
/**
 * Semantic BPMN diff summarizer (zero external dependencies).
 * Separates execution/rule XML changes from visual-only BPMNDI layout changes
 * (bpmndi:*, di:waypoint, dc:Bounds) to drastically save tokens during reviews.
 *
 * Usage:
 *   node scripts/diff-bpmn-summary.mjs <before.bpmn> <after.bpmn> [--json]
 */

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const VISUAL_TAG_RE = /^(?:bpmndi:|di:|dc:)/;

function extractElements(xml) {
  const execution = new Map();
  const visual = new Map();
  const clean = String(xml ?? "").replace(/<!--[\s\S]*?-->/g, "");
  const tagRe = /<([a-zA-Z0-9_:-]+)\b([^>]*?)(?:\/>|>)/g;

  let m;
  while ((m = tagRe.exec(clean)) !== null) {
    const [, tagName, rawAttrs] = m;
    if (tagName.startsWith("?")) continue;
    const idMatch = rawAttrs.match(/\bid\s*=\s*(?:"([^"]*)"|'([^']*)')/);
    const bpmnElMatch = rawAttrs.match(/\bbpmnElement\s*=\s*(?:"([^"]*)"|'([^']*)')/);
    const key = idMatch ? (idMatch[1] ?? idMatch[2]) : bpmnElMatch ? (bpmnElMatch[1] ?? bpmnElMatch[2]) : null;
    if (!key) continue;
    const normalized = `<${tagName} ${rawAttrs.replace(/\s+/g, " ").trim()}>`;
    if (VISUAL_TAG_RE.test(tagName)) {
      visual.set(`${tagName}:${key}`, normalized);
    } else {
      execution.set(`${tagName}:${key}`, normalized);
    }
  }
  return { execution, visual };
}

function diffMaps(before, after) {
  const added = [];
  const removed = [];
  const modified = [];
  for (const [k, v] of after.entries()) {
    if (!before.has(k)) added.push(k);
    else if (before.get(k) !== v) modified.push(k);
  }
  for (const k of before.keys()) {
    if (!after.has(k)) removed.push(k);
  }
  return { added, removed, modified };
}

export function summarizeBpmnDiff(beforeXml, afterXml) {
  const b = extractElements(beforeXml);
  const a = extractElements(afterXml);
  const executionChanges = diffMaps(b.execution, a.execution);
  const visualChanges = diffMaps(b.visual, a.visual);
  const hasExecutionChanges =
    executionChanges.added.length + executionChanges.removed.length + executionChanges.modified.length > 0;
  return {
    visualOnly: !hasExecutionChanges,
    executionChanges,
    visualChangeCount:
      visualChanges.added.length + visualChanges.removed.length + visualChanges.modified.length,
  };
}

function main(argv = process.argv.slice(2)) {
  const jsonMode = argv.includes("--json");
  const files = argv.filter((a) => !a.startsWith("-"));
  if (files.length !== 2) {
    console.error("Usage: node scripts/diff-bpmn-summary.mjs <before.bpmn> <after.bpmn> [--json]");
    process.exit(1);
  }
  const [beforePath, afterPath] = files.map((f) => resolve(f));
  if (!existsSync(beforePath) || !existsSync(afterPath)) {
    console.error("One or both BPMN files do not exist.");
    process.exit(1);
  }
  const report = summarizeBpmnDiff(readFileSync(beforePath, "utf8"), readFileSync(afterPath, "utf8"));
  if (jsonMode) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(
      `BPMN DIFF SUMMARY: visualOnly=${report.visualOnly} exec(+${report.executionChanges.added.length}/~${report.executionChanges.modified.length}/-${report.executionChanges.removed.length}) visualChanges=${report.visualChangeCount}`,
    );
    if (report.executionChanges.added.length) console.log(`  Added: ${report.executionChanges.added.join(", ")}`);
    if (report.executionChanges.modified.length) console.log(`  Modified: ${report.executionChanges.modified.join(", ")}`);
    if (report.executionChanges.removed.length) console.log(`  Removed: ${report.executionChanges.removed.join(", ")}`);
  }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  if (process.argv.slice(2).some((a) => a === "--help" || a === "-h")) { console.log("Usage: *   node scripts/diff-bpmn-summary.mjs <before.bpmn> <after.bpmn> [--json]"); process.exit(0); }
  main();
}
