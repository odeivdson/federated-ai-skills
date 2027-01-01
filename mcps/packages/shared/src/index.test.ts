import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  assertSafeHttpUrl,
  fetchJsonWithRetry,
  loadDotEnvIfPresent,
  maskSensitiveDeep,
  sanitizeHttpErrorText,
  stripSqlCommentsAndStrings,
  toToolTextResult,
} from "./index.js";

test("assertSafeHttpUrl enforces https except localhost or ALLOW_INSECURE_HTTP=true", () => {
  assert.equal(assertSafeHttpUrl("https://api.example.com/v1"), "https://api.example.com/v1");
  assert.equal(assertSafeHttpUrl("http://localhost:9200/_search"), "http://localhost:9200/_search");
  assert.throws(() => assertSafeHttpUrl("http://api.example.com/api"), /Insecure HTTP URL blocked/);

  process.env.ALLOW_INSECURE_HTTP = "true";
  try {
    assert.equal(assertSafeHttpUrl("http://api.example.com/api"), "http://api.example.com/api");
  } finally {
    delete process.env.ALLOW_INSECURE_HTTP;
  }
});

test("sanitizeHttpErrorText strips HTML tags and redacts auth tokens", () => {
  const raw = "<html><body>Error Bearer secret-token-123 and Basic dXNlcjpwYXNz</body></html>";
  const cleaned = sanitizeHttpErrorText(raw);
  assert.equal(cleaned.includes("<html>"), false);
  assert.equal(cleaned.includes("secret-token-123"), false);
  assert.equal(cleaned.includes("dXNlcjpwYXNz"), false);
  assert.match(cleaned, /Bearer \[REDACTED\]/);
  assert.match(cleaned, /Basic \[REDACTED\]/);
});

test("toToolTextResult trims large arrays to remain valid JSON within maxChars", () => {
  const payload = {
    count: 50,
    documents: Array.from({ length: 50 }, (_, i) => ({ id: i, text: "x".repeat(30) })),
  };
  const result = toToolTextResult(payload, 350);
  const first = result.content[0];
  assert.ok(first);
  const parsed = JSON.parse(first.text) as { truncated: boolean; documents: unknown[] };
  assert.equal(parsed.truncated, true);
  assert.ok(Array.isArray(parsed.documents));
  assert.ok(first.text.length <= 350);
});

test("loadDotEnvIfPresent merges multiple .env files without overwriting existing keys", () => {
  const dir = mkdtempSync(join(tmpdir(), "shared-env-"));
  const envA = join(dir, ".env.a");
  const envB = join(dir, ".env.b");
  writeFileSync(envA, "TEST_SHARED_KEY_A=fromA\nTEST_SHARED_KEY_B=fromA\n", "utf8");
  writeFileSync(envB, "TEST_SHARED_KEY_B=fromB\nTEST_SHARED_KEY_C=fromB\n", "utf8");

  try {
    loadDotEnvIfPresent([envA, envB]);
    assert.equal(process.env.TEST_SHARED_KEY_A, "fromA");
    assert.equal(process.env.TEST_SHARED_KEY_B, "fromA");
    assert.equal(process.env.TEST_SHARED_KEY_C, "fromB");
  } finally {
    delete process.env.TEST_SHARED_KEY_A;
    delete process.env.TEST_SHARED_KEY_B;
    delete process.env.TEST_SHARED_KEY_C;
    rmSync(dir, { recursive: true, force: true });
  }
});

test("fetchJsonWithRetry retries on 503 and succeeds", async () => {
  const originalFetch = globalThis.fetch;
  let attempts = 0;
  globalThis.fetch = (async () => {
    attempts++;
    if (attempts === 1) {
      return new Response("Service Unavailable", { status: 503, statusText: "Service Unavailable" });
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;

  try {
    const data = await fetchJsonWithRetry<{ ok: boolean }>("https://api.example.com/health", { maxRetries: 1 });
    assert.deepEqual(data, { ok: true });
    assert.equal(attempts, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("assertSafeHttpUrl blocks non-http schemes and link-local metadata endpoints", () => {
  assert.throws(() => assertSafeHttpUrl("file://localhost/etc/passwd"), /Unsupported URL scheme/);
  assert.throws(() => assertSafeHttpUrl("http://169.254.169.254/latest/meta-data/"), /metadata endpoint blocked/);
  process.env.ALLOW_INSECURE_HTTP = "true";
  try {
    assert.throws(() => assertSafeHttpUrl("http://169.254.169.254/latest/meta-data/"), /metadata endpoint blocked/);
  } finally {
    delete process.env.ALLOW_INSECURE_HTTP;
  }
});

test("fetchJsonWithRetry does not retry non-idempotent POST by default", async () => {
  const originalFetch = globalThis.fetch;
  let attempts = 0;
  globalThis.fetch = (async () => {
    attempts++;
    return new Response("Service Unavailable", { status: 503, statusText: "Service Unavailable" });
  }) as typeof fetch;

  try {
    await assert.rejects(
      () => fetchJsonWithRetry("https://api.example.com/items", { method: "POST", maxRetries: 2 }),
      /HTTP 503/,
    );
    assert.equal(attempts, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("stripSqlCommentsAndStrings handles nested comments and dollar-quoting", () => {
  assert.equal(stripSqlCommentsAndStrings("SELECT /* outer /* inner */ still */ 1"), "SELECT   1");
  assert.equal(stripSqlCommentsAndStrings("SELECT $tag$DROP TABLE x;$tag$"), "SELECT ''");
  assert.throws(() => stripSqlCommentsAndStrings("SELECT /* unclosed /* nested */"), /Unclosed SQL block comment/);
  assert.throws(() => stripSqlCommentsAndStrings("SELECT $$unclosed"), /Unclosed SQL dollar-quoted string/);
});

test("maskSensitiveDeep redacts both sensitive keys and sensitive string contents", () => {
  assert.deepEqual(
    maskSensitiveDeep([{ token: "abc", note: "cpf 123.456.789-01 and Bearer xyz" }]),
    [{ token: "[REDACTED]", note: "cpf [REDACTED_CPF] and Bearer [REDACTED]" }],
  );
});
