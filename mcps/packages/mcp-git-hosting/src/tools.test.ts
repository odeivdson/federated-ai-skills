import assert from "node:assert/strict";
import test from "node:test";
import { assertRepoIdentifier, HttpGitHostingClient, readBoundedTailText } from "./clients.js";

test("readBoundedTailText caps streamed response to trailing maxBytes", async () => {
  const payload = "A".repeat(100) + "TAIL_END";
  const resp = new Response(payload);
  const tail = await readBoundedTailText(resp, 8);
  assert.equal(tail, "TAIL_END");
});

test("assertRepoIdentifier validates owner/repo and blocks traversal", () => {
  assert.equal(assertRepoIdentifier("org/service-api"), "org/service-api");
  assert.throws(() => assertRepoIdentifier("../secret/repo"), /Invalid repository identifier/);
  assert.throws(() => assertRepoIdentifier("invalid"), /Invalid repository identifier/);
});

test("HttpGitHostingClient fails gracefully when GIT_TOKEN is missing", async () => {
  const client = new HttpGitHostingClient({
    provider: "github",
    apiUrl: "https://api.github.com",
    timeoutMs: 5000,
  });
  await assert.rejects(() => client.getPullRequest("org/repo", 42), /GIT_TOKEN is not configured/);
});
