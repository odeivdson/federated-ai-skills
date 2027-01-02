#!/usr/bin/env node
/**
 * Lightweight deterministic BPMN structural checker (zero external dependencies).
 * Detects platform signals (Camunda 7 vs 8/Zeebe), duplicate IDs, orphan
 * sequenceFlow sourceRef/targetRef, orphan BPMNDI bpmnElement links, and
 * exclusiveGateways with >1 outgoing flow and no default flow.
 *
 * Usage:
 *   node scripts/check-bpmn.mjs <path-to-file.bpmn> [--json]
 */

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

function getAttr(attrs, name) {
  const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`);
  const match = attrs.match(re);
  return match ? (match[1] ?? match[2] ?? "") : null;
}

export function analyzeBpmnXml(xml, filePath = "<memory>") {
  const errors = [];
  const warnings = [];

  if (typeof xml !== "string" || !xml.trim()) {
    return {
      file: filePath,
      platform: "unknown",
      executionPlatform: null,
      executionPlatformVersion: null,
      errors: ["Empty BPMN XML content."],
      warnings: [],
      stats: { elements: 0, sequenceFlows: 0, exclusiveGateways: 0, bpmnDiRefs: 0 },
    };
  }

  const hasCamundaNs = /xmlns:camunda\s*=/.test(xml) || /<camunda:|\bcamunda:/.test(xml);
  const hasZeebeNs = /xmlns:zeebe\s*=/.test(xml) || /<zeebe:|\bzeebe:/.test(xml);
  const platform =
    hasCamundaNs && hasZeebeNs
      ? "mixed-c7-c8"
      : hasCamundaNs
        ? "camunda-7"
        : hasZeebeNs
          ? "camunda-8"
          : "bpmn-2.0-generic";

  const defMatch = xml.match(/<(?:bpmn:)?definitions\b([^>]*)>/);
  const executionPlatform = defMatch ? getAttr(defMatch[1], "modeler:executionPlatform") : null;
  const executionPlatformVersion = defMatch
    ? getAttr(defMatch[1], "modeler:executionPlatformVersion")
    : null;

  if (platform === "mixed-c7-c8") {
    errors.push("Mixed Camunda 7 (camunda:*) and Camunda 8 (zeebe:*) signals detected in the same BPMN file.");
  }

  // Strip XML comments before structural checks
  const clean = xml.replace(/<!--[\s\S]*?-->/g, "");

  // Collect element IDs (excluding BPMNDI diagram tags from duplicate check collisions only if distinct)
  const seenIds = new Map();
  const tagRe = /<([a-zA-Z0-9_:-]+)\b([^>]*?)(\/?)>/g;
  const sequenceFlows = [];
  const exclusiveGateways = [];
  const bpmnDiRefs = [];
  const outgoingCount = new Map();

  let match;
  while ((match = tagRe.exec(clean)) !== null) {
    const [, tagName, attrs] = match;
    if (tagName.startsWith("?")) continue;

    const id = getAttr(attrs, "id");
    if (id) {
      if (seenIds.has(id)) {
        errors.push(`Duplicate id '${id}' on <${tagName}> (previously declared on <${seenIds.get(id)}>).`);
      } else {
        seenIds.set(id, tagName);
      }
    }

    if (tagName === "sequenceFlow" || tagName === "bpmn:sequenceFlow") {
      const sourceRef = getAttr(attrs, "sourceRef");
      const targetRef = getAttr(attrs, "targetRef");
      sequenceFlows.push({ id: id ?? "<unnamed>", sourceRef, targetRef });
      if (sourceRef) {
        outgoingCount.set(sourceRef, (outgoingCount.get(sourceRef) ?? 0) + 1);
      }
    }

    if (tagName === "exclusiveGateway" || tagName === "bpmn:exclusiveGateway") {
      exclusiveGateways.push({
        id: id ?? "<unnamed>",
        defaultFlow: getAttr(attrs, "default"),
      });
    }

    if (tagName === "bpmndi:BPMNShape" || tagName === "bpmndi:BPMNEdge" || tagName === "bpmndi:BPMNPlane") {
      const bpmnElement = getAttr(attrs, "bpmnElement");
      if (bpmnElement) bpmnDiRefs.push({ tagName, bpmnElement });
    }
  }

  for (const flow of sequenceFlows) {
    if (!flow.sourceRef || !seenIds.has(flow.sourceRef)) {
      errors.push(`SequenceFlow '${flow.id}' references missing sourceRef '${flow.sourceRef ?? ""}'.`);
    }
    if (!flow.targetRef || !seenIds.has(flow.targetRef)) {
      errors.push(`SequenceFlow '${flow.id}' references missing targetRef '${flow.targetRef ?? ""}'.`);
    }
  }

  for (const ref of bpmnDiRefs) {
    if (!seenIds.has(ref.bpmnElement)) {
      errors.push(`${ref.tagName} references missing bpmnElement '${ref.bpmnElement}'.`);
    }
  }

  for (const gw of exclusiveGateways) {
    const out = outgoingCount.get(gw.id) ?? 0;
    if (out > 1 && !gw.defaultFlow) {
      warnings.push(`ExclusiveGateway '${gw.id}' has ${out} outgoing flows and no default flow.`);
    }
    if (gw.defaultFlow && !seenIds.has(gw.defaultFlow)) {
      errors.push(`ExclusiveGateway '${gw.id}' default flow '${gw.defaultFlow}' does not exist.`);
    }
  }

  return {
    file: filePath,
    platform,
    executionPlatform,
    executionPlatformVersion,
    errors,
    warnings,
    stats: {
      elements: seenIds.size,
      sequenceFlows: sequenceFlows.length,
      exclusiveGateways: exclusiveGateways.length,
      bpmnDiRefs: bpmnDiRefs.length,
    },
  };
}

function main(argv = process.argv.slice(2)) {
  const jsonMode = argv.includes("--json");
  const target = argv.find((a) => !a.startsWith("-"));
  if (!target) {
    console.error("Usage: node scripts/check-bpmn.mjs <path-to-file.bpmn> [--json]");
    return 1;
  }
  const absPath = resolve(target);
  if (!existsSync(absPath)) {
    console.error(`BPMN file not found: ${absPath}`);
    return 1;
  }
  const report = analyzeBpmnXml(readFileSync(absPath, "utf8"), target);
  if (jsonMode) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(
      `BPMN CHECK (${report.file}): platform=${report.platform} elements=${report.stats.elements} flows=${report.stats.sequenceFlows} errors=${report.errors.length} warnings=${report.warnings.length}`,
    );
    for (const err of report.errors) console.error(`ERROR: ${err}`);
    for (const warn of report.warnings) console.warn(`WARNING: ${warn}`);
  }
  return report.errors.length > 0 ? 1 : 0;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  if (process.argv.slice(2).some((a) => a === "--help" || a === "-h")) { console.log("Usage: *   node scripts/check-bpmn.mjs <path-to-file.bpmn> [--json]"); process.exit(0); }
  process.exit(main());
}
