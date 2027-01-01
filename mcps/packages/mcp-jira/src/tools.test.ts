import assert from "node:assert/strict";
import test from "node:test";
import { toToolTextResult } from "@dev-context-mcps/shared";
import { buildCreateIssuePayload, buildXrayExecutionPayload, extractTextFromDescription, HttpJiraClient, textToAdfDocument } from "./jira-client.js";
import { extractChecklistItems, formatXrayTestDescription, mergeTechnicalNotes } from "./tools.js";

test("extractTextFromDescription handles plain text and ADF objects", () => {
  assert.equal(extractTextFromDescription("  Plain story text  "), "Plain story text");

  const adf = {
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "text", text: "As a user" }] },
      { type: "paragraph", content: [{ type: "text", text: "- Must enforce idempotency" }] },
    ],
  };
  const extracted = extractTextFromDescription(adf);
  assert.match(extracted, /As a user/);
  assert.match(extracted, /Must enforce idempotency/);
});

test("extractChecklistItems extracts bullet, numbered, and checkbox criteria", () => {
  const desc = [
    "Context paragraph",
    "- Validate Idempotency-Key header",
    "1. Publish OrderCreated event",
    "[x] Route poison pills to DLQ",
  ].join("\n");

  assert.deepEqual(extractChecklistItems(desc), [
    "Validate Idempotency-Key header",
    "Publish OrderCreated event",
    "Route poison pills to DLQ",
  ]);
});

test("mergeTechnicalNotes preserves business description and updates technical block", () => {
  const initial = "Business rules:\n- Order amount > 0";
  const firstMerge = mergeTechnicalNotes(initial, "Endpoint: POST /api/v1/orders");
  assert.match(firstMerge, /Business rules:/);
  assert.match(firstMerge, /Endpoint: POST \/api\/v1\/orders/);

  const secondMerge = mergeTechnicalNotes(firstMerge, "Updated: Added Outbox CTE");
  assert.match(secondMerge, /Business rules:/);
  assert.doesNotMatch(secondMerge, /Endpoint: POST/);
  assert.match(secondMerge, /Updated: Added Outbox CTE/);
});

test("buildCreateIssuePayload formats v2 and v3 descriptions", () => {
  const v3 = buildCreateIssuePayload(
    { projectKey: "PROJ", issueType: "Story", summary: "Add Outbox", description: "Details", parentKey: "PROJ-1" },
    "3",
  );
  assert.equal((v3.fields as Record<string, unknown>).parent !== undefined, true);
  assert.equal(typeof (v3.fields as Record<string, unknown>).description, "object");

  const v2 = buildCreateIssuePayload(
    { projectKey: "PROJ", issueType: "Test", summary: "Verify DLQ", description: "Given/When/Then" },
    "2",
  );
  assert.equal((v2.fields as Record<string, unknown>).description, "Given/When/Then");
});

test("buildXrayExecutionPayload builds valid Xray execution JSON", () => {
  const payload = buildXrayExecutionPayload("Sprint 12 E2E", "PROJ-50", [
    { testKey: "PROJ-101", status: "PASS", comment: "Verified locally" },
  ]);
  assert.equal((payload.info as Record<string, unknown>).testPlanKey, "PROJ-50");
  assert.equal((payload.tests as Array<Record<string, unknown>>)[0]?.status, "PASS");
});

test("textToAdfDocument preserves headings, bullet lists, and paragraphs", () => {
  const adf = textToAdfDocument("### Technical Notes\n\n- Added Outbox CTE\n- Added DLQ test\n\nDone.");
  const nodes = adf.content as Array<{ type: string }>;
  assert.equal(nodes[0]?.type, "heading");
  assert.equal(nodes[1]?.type, "bulletList");
  assert.equal(nodes[2]?.type, "paragraph");
});

test("formatXrayTestDescription appends manual steps and Gherkin", () => {
  const out = formatXrayTestDescription(
    "Verify idempotency",
    [{ action: "POST /orders twice", data: "key=123", expectedResult: "202 replayed" }],
    "Given same key\nWhen posted twice\nThen only one order created",
  );
  assert.match(out, /### Xray Manual Test Steps/);
  assert.match(out, /### Gherkin Scenario/);
});

test("toToolTextResult outputs compact JSON and truncates oversized payloads", () => {
  const small = toToolTextResult({ ok: true, count: 2 }, 500);
  assert.equal(small.content[0]?.text, '{"ok":true,"count":2}');

  const oversized = toToolTextResult({ data: "x".repeat(200) }, 50);
  const parsed = JSON.parse(oversized.content[0]?.text ?? "") as { truncated: boolean; originalChars: number; maxChars: number };
  assert.equal(parsed.truncated, true);
  assert.equal(parsed.maxChars, 50);
  assert.ok(parsed.originalChars > 200);
});

test("textToAdfDocument supports bold, links, and blockquotes", () => {
  const adf = textToAdfDocument("> Quoted **important** [link](https://example.com/docs)") as {
    content: Array<{ type: string; content: Array<{ content: Array<Record<string, unknown>> }> }>;
  };
  assert.equal(adf.content[0]?.type, "blockquote");
  const inline = adf.content[0]?.content[0]?.content ?? [];
  assert.ok(inline.some((n) => n.text === "important"));
  assert.ok(inline.some((n) => n.text === "link"));
});

test("HttpJiraClient caches Xray Cloud JWT token across consecutive imports", async () => {
  const origFetch = globalThis.fetch;
  let authCalls = 0;
  let importCalls = 0;
  globalThis.fetch = (async (url: string | URL | Request) => {
    const u = String(url);
    if (u.endsWith("/api/v2/authenticate")) {
      authCalls++;
      return new Response(JSON.stringify("jwt-token-1"), { status: 200 });
    }
    importCalls++;
    return new Response(JSON.stringify({ id: "exec-1" }), { status: 200 });
  }) as typeof fetch;

  try {
    const client = new HttpJiraClient({
      baseUrl: "https://example.atlassian.net",
      authMode: "cloud",
      email: "bot@example.com",
      apiToken: "tok",
      timeoutMs: 5000,
      xrayClientId: "cid",
      xrayClientSecret: "csec",
    });
    await client.importXrayExecution({ tests: [] });
    await client.importXrayExecution({ tests: [] });
    assert.equal(authCalls, 1);
    assert.equal(importCalls, 2);
  } finally {
    globalThis.fetch = origFetch;
  }
});
