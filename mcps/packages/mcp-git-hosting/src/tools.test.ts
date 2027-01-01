import assert from "node:assert/strict";
import test from "node:test";
import { assertRepoIdentifier, HttpGitHostingClient, readBoundedTailText } from "./clients.js";
import { parseGitRemoteUrl } from "./git-local.js";
import { isTrustedGitTokenHost } from "./index.js";

test("readBoundedTailText caps streamed response to trailing maxBytes", async () => {
  const payload = "A".repeat(100) + "TAIL_END";
  const resp = new Response(payload);
  const tail = await readBoundedTailText(resp, 8);
  assert.equal(tail, "TAIL_END");
});

test("assertRepoIdentifier validates github/gitlab and azure-devops identifiers and blocks traversal", () => {
  assert.equal(assertRepoIdentifier("org/service-api"), "org/service-api");
  assert.throws(() => assertRepoIdentifier("../secret/repo"), /Invalid repository identifier/);
  assert.throws(() => assertRepoIdentifier("invalid"), /Invalid repository identifier/);

  assert.equal(assertRepoIdentifier("orders-api", "azure-devops"), "orders-api");
  assert.equal(assertRepoIdentifier("core/orders-api", "azure-devops"), "core/orders-api");
  assert.equal(assertRepoIdentifier("myorg/core/orders-api", "azure-devops"), "myorg/core/orders-api");
  assert.throws(() => assertRepoIdentifier("a/b/c/d", "azure-devops"), /Invalid Azure DevOps repository identifier/);
});

test("HttpGitHostingClient fails gracefully when GIT_TOKEN is missing", async () => {
  const client = new HttpGitHostingClient({
    provider: "github",
    apiUrl: "https://api.github.com",
    timeoutMs: 5000,
  });
  await assert.rejects(() => client.getPullRequest("org/repo", 42), /GIT_TOKEN is not configured/);
});

test("parseGitRemoteUrl infers provider, apiUrl, and defaultRepo for GitHub, GitLab, and Azure DevOps", () => {
  assert.deepEqual(parseGitRemoteUrl("https://github.com/odeivdson/federated-ai-skills.git"), {
    provider: "github",
    apiUrl: "https://api.github.com",
    defaultRepo: "odeivdson/federated-ai-skills",
    httpsUrl: "https://github.com/odeivdson/federated-ai-skills",
    host: "github.com",
  });

  assert.deepEqual(parseGitRemoteUrl(`git${"@"}gitlab.com:platform/billing-service.git`), {
    provider: "gitlab",
    apiUrl: "https://gitlab.com/api/v4",
    defaultRepo: "platform/billing-service",
    httpsUrl: "https://gitlab.com/platform/billing-service",
    host: "gitlab.com",
  });

  assert.deepEqual(parseGitRemoteUrl("https://dev.azure.com/contoso/payments/_git/checkout-api"), {
    provider: "azure-devops",
    apiUrl: "https://dev.azure.com/contoso/payments",
    defaultRepo: "checkout-api",
    httpsUrl: "https://dev.azure.com/contoso/payments/_git/checkout-api",
    host: "dev.azure.com",
  });

  assert.deepEqual(parseGitRemoteUrl(`git${"@"}ssh.dev.azure.com:v3/contoso/payments/checkout-api`), {
    provider: "azure-devops",
    apiUrl: "https://dev.azure.com/contoso/payments",
    defaultRepo: "checkout-api",
    httpsUrl: "https://dev.azure.com/contoso/payments/_git/checkout-api",
    host: "dev.azure.com",
  });

  assert.deepEqual(parseGitRemoteUrl("https://contoso.visualstudio.com/payments/_git/checkout-api"), {
    provider: "azure-devops",
    apiUrl: "https://contoso.visualstudio.com/payments",
    defaultRepo: "checkout-api",
    httpsUrl: "https://contoso.visualstudio.com/payments/_git/checkout-api",
    host: "contoso.visualstudio.com",
  });
});

test("HttpGitHostingClient supports Azure DevOps PRs, iterations/changes, threads, builds, and logs with PAT auth", async () => {
  const calls: Array<{ url: string; auth: string | null }> = [];
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    calls.push({ url, auth: headers.get("Authorization") });

    if (url.includes("/pullrequests/77/iterations?")) {
      return new Response(JSON.stringify({ value: [{ id: 1 }, { id: 3 }] }), { status: 200 });
    }
    if (url.includes("/iterations/3/changes")) {
      return new Response(JSON.stringify({ changeEntries: [{ item: { path: "/src/index.ts" } }] }), { status: 200 });
    }
    if (url.includes("/builds/555/logs?")) {
      return new Response(JSON.stringify({ value: [{ id: 1 }, { id: 9 }] }), { status: 200 });
    }
    if (url.includes("/builds/555/logs/9?")) {
      return new Response("line 1\nAuthorization: Bearer super-secret-token\nerror failed\n", { status: 200 });
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as typeof fetch;

  try {
    const client = new HttpGitHostingClient({
      provider: "azure-devops",
      apiUrl: "https://dev.azure.com/contoso/payments",
      token: "my-pat-token",
      defaultRepo: "checkout-api",
      timeoutMs: 5000,
    });

    await client.getPullRequest(undefined, 77);
    await client.listPrFiles(undefined, 77, 25);
    await client.getPrComments(undefined, 77, 10);
    await client.getPipelineStatus(undefined, "feature/pix");
    const logResult = await client.getJobLogTail(undefined, 555, 10);

    const expectedAuth = `Basic ${Buffer.from(":my-pat-token").toString("base64")}`;
    assert.ok(calls.every((c) => c.auth === expectedAuth));
    assert.equal(
      calls[0]?.url,
      "https://dev.azure.com/contoso/payments/_apis/git/repositories/checkout-api/pullrequests/77?api-version=7.1",
    );
    assert.equal(
      calls[2]?.url,
      "https://dev.azure.com/contoso/payments/_apis/git/repositories/checkout-api/pullrequests/77/iterations/3/changes?$top=25&api-version=7.1",
    );
    assert.equal(
      calls[3]?.url,
      "https://dev.azure.com/contoso/payments/_apis/git/repositories/checkout-api/pullrequests/77/threads?api-version=7.1",
    );
    assert.equal(
      calls[4]?.url,
      "https://dev.azure.com/contoso/payments/_apis/build/builds?branchName=refs%2Fheads%2Ffeature%2Fpix&$top=10&api-version=7.1",
    );
    assert.match(logResult.tail, /\[REDACTED\]|error failed/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("isTrustedGitTokenHost blocks attaching GIT_TOKEN to untrusted inferred hosts unless allowlisted", () => {
  assert.equal(isTrustedGitTokenHost("dev.azure.com", {}), true);
  assert.equal(isTrustedGitTokenHost("github.com", {}), true);
  assert.equal(isTrustedGitTokenHost("evil.example.com", {}), false);
  assert.equal(isTrustedGitTokenHost("git.example.com", { GIT_ALLOWED_HOSTS: "git.example.com" }), true);
  assert.equal(isTrustedGitTokenHost("git.example.com", { GIT_API_URL: "https://git.example.com/api/v3" }), true);
});
