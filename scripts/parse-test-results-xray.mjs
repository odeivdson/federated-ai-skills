#!/usr/bin/env node
/**
 * Parse JUnit XML or .NET TRX test reports into Xray Test Execution JSON payloads (zero dependencies).
 * Usage: node scripts/parse-test-results-xray.mjs --input <file> [--format junit|trx] [--test-plan PROJ-50]
 */

import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ISSUE_KEY_RE = /(?<![A-Z0-9])([A-Z][A-Z0-9_]+-\d+)(?![0-9])/;

function decodeXml(str) {
  return str
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
}

function resolveTestKey(testName, testKeyMap) {
  if (testKeyMap[testName]) return testKeyMap[testName];
  const match = testName.match(ISSUE_KEY_RE);
  return match ? match[1] : null;
}

export function parseJunitXml(xmlText, testKeyMap = {}) {
  const results = [];
  const caseRe = /<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/gi;
  for (const m of xmlText.matchAll(caseRe)) {
    const attrs = m[1];
    const body = m[2] ?? "";
    const nameMatch = attrs.match(/\bname="([^"]*)"/i);
    const name = nameMatch ? decodeXml(nameMatch[1]) : "unknown";
    const isSkipped = /<skipped\b/i.test(body);
    if (isSkipped) continue;

    const failMatch = body.match(/<(?:failure|error)\b[^>]*?(?:message="([^"]*)")?[^>]*>([\s\S]*?)<\/(?:failure|error)>/i);
    const status = failMatch ? "FAIL" : "PASS";
    const comment = failMatch
      ? decodeXml((failMatch[1] || failMatch[2] || "Test failed").trim()).slice(0, 300)
      : "Passed in JUnit report";

    results.push({
      testName: name,
      testKey: resolveTestKey(name, testKeyMap),
      status,
      comment,
    });
  }
  return results;
}

export function parseDotnetTrx(trxText, testKeyMap = {}) {
  const results = [];
  const unitRe = /<UnitTestResult\b([^>]*?)(?:\/>|>([\s\S]*?)<\/UnitTestResult>)/gi;
  for (const m of trxText.matchAll(unitRe)) {
    const attrs = m[1];
    const body = m[2] ?? "";
    const nameMatch = attrs.match(/\btestName="([^"]*)"/i);
    const outcomeMatch = attrs.match(/\boutcome="([^"]*)"/i);
    const name = nameMatch ? decodeXml(nameMatch[1]) : "unknown";
    const outcome = (outcomeMatch?.[1] ?? "").toLowerCase();
    if (outcome === "notexecuted" || outcome === "inconclusive") continue;

    const status = outcome === "passed" ? "PASS" : "FAIL";
    const msgMatch = body.match(/<Message>([\s\S]*?)<\/Message>/i);
    const comment = msgMatch ? decodeXml(msgMatch[1].trim()).slice(0, 300) : `TRX outcome: ${outcome || status}`;

    results.push({
      testName: name,
      testKey: resolveTestKey(name, testKeyMap),
      status,
      comment,
    });
  }
  return results;
}

export function toXrayExecutionPayload(parsedResults, info = {}) {
  const tests = parsedResults
    .filter((r) => Boolean(r.testKey))
    .map((r) => ({
      testKey: r.testKey,
      status: r.status,
      comment: r.comment,
    }));

  const unmapped = parsedResults.filter((r) => !r.testKey).map((r) => ({ testName: r.testName, status: r.status }));

  return {
    xrayPayload: {
      info: {
        summary: info.summary ?? "Automated Test Execution",
        ...(info.testPlanKey ? { testPlanKey: info.testPlanKey } : {}),
      },
      tests,
    },
    summary: {
      totalParsed: parsedResults.length,
      mappedToXrayKeys: tests.length,
      unmappedCount: unmapped.length,
      passed: parsedResults.filter((r) => r.status === "PASS").length,
      failed: parsedResults.filter((r) => r.status === "FAIL").length,
    },
    unmapped,
  };
}

function main() {
  const args = process.argv.slice(2);
  const getArg = (flag) => {
    const i = args.indexOf(flag);
    return i !== -1 ? args[i + 1] : undefined;
  };
  const input = getArg("--input");
  if (!input || !existsSync(input)) {
    console.error("Usage: node scripts/parse-test-results-xray.mjs --input <junit.xml|results.trx> [--format junit|trx] [--test-plan PROJ-50]");
    return 1;
  }
  const maxBytes = 20 * 1024 * 1024;
  if (statSync(input).size > maxBytes) {
    console.error(`ERROR: Input file exceeds 20MB limit: ${input}`);
    return 1;
  }
  const format = (getArg("--format") ?? (extname(input).toLowerCase() === ".trx" ? "trx" : "junit")).toLowerCase();
  const content = readFileSync(input, "utf8");
  const parsed = format === "trx" ? parseDotnetTrx(content) : parseJunitXml(content);
  const out = toXrayExecutionPayload(parsed, { testPlanKey: getArg("--test-plan") });
  console.log(JSON.stringify(out, null, 2));
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.slice(2).some((a) => a === "--help" || a === "-h")) { console.log("Usage: node scripts/parse-test-results-xray.mjs --input <file> [--format junit|trx] [--test-plan PROJ-50]"); process.exit(0); }
  process.exit(main());
}
