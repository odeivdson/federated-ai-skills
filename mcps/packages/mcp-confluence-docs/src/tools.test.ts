import assert from "node:assert/strict";
import test from "node:test";
import { HttpConfluenceClient, stripHtmlToText } from "./clients.js";

test("stripHtmlToText converts Confluence storage HTML cleanly", () => {
  const out = stripHtmlToText("<h1>Runbook</h1><p>Check &amp; restart.</p><script>alert(1)</script>");
  assert.equal(out, "Runbook\n Check & restart.");
});

test("HttpConfluenceClient fails gracefully when env vars are missing and validates pageId", async () => {
  const client = new HttpConfluenceClient({ timeoutMs: 5000 });
  await assert.rejects(() => client.searchPages('text ~ "dlq"'), /CONFLUENCE_BASE_URL is not configured/);
  await assert.rejects(() => client.getPage("abc-not-id"), /Invalid Confluence pageId/);
});
