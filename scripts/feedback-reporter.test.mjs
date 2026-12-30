import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  assertSafeRelayEndpoint,
  buildFeedbackPayloads,
  buildGitHubIssueUrl,
  computeFingerprint,
  loadCatalogMetadata,
  sendFeedbackPayload,
  validateFeedbackPayload,
} from "./feedback-reporter.mjs";

const BASE_VALID = {
  schemaVersion: "1.0.0",
  catalogVersion: "1.5.10",
  signalType: "ABORTED_RUN",
  component: "pr-reviewer",
  metrics: { count: 2, runs: 4 },
  environment: { os: "windows", ide: "antigravity" },
  fingerprint: computeFingerprint({
    catalogVersion: "1.5.10",
    signalType: "ABORTED_RUN",
    component: "pr-reviewer",
  }),
  generatedAt: "2026-12-26T17:00:00.000Z",
};

test("validateFeedbackPayload accepts a clean allowlisted payload", () => {
  const result = validateFeedbackPayload(BASE_VALID);
  assert.equal(result.valid, true);
  assert.deepEqual(result.errors, []);
});

test("validateFeedbackPayload rejects unexpected top-level fields (fail-closed)", () => {
  const result = validateFeedbackPayload({ ...BASE_VALID, note: "internal repo name" });
  assert.equal(result.valid, false);
  assert.ok(result.errors.some((e) => e.includes("Unexpected top-level field: note")));
});

test("validateFeedbackPayload rejects sensitive patterns in any field", () => {
  const fakeEmail = ["dev", "example.com"].join("@");
  const fakeWinPath = ["C:", "Projects", "secret"].join("\\");
  const fakeUrl = ["https://", "example.com", "/path"].join("");
  const samples = [
    { ...BASE_VALID, component: fakeEmail },
    { ...BASE_VALID, component: "ABC-123" },
    { ...BASE_VALID, component: fakeWinPath },
    { ...BASE_VALID, component: fakeUrl },
  ];
  for (const sample of samples) {
    const res = validateFeedbackPayload(sample);
    assert.equal(res.valid, false);
  }
});

test("buildFeedbackPayloads emits signals above threshold and maps unknown names to custom", () => {
  const known = new Set(["custom", "pr-reviewer"]);
  const payloads = buildFeedbackPayloads({
    runSummary: {
      totalRuns: 6,
      byPipeline: {
        "pr-reviewer": { runs: 4, aborted: 2, avgRounds: 3.5, humanCatches: 2, requestChanges: 3 },
        "internal-secret-squad-flow": { runs: 3, aborted: 2, avgRounds: 1, humanCatches: 0, requestChanges: 0 },
        "healthy-flow": { runs: 2, aborted: 0, avgRounds: 1, humanCatches: 0, requestChanges: 0 },
      },
    },
    hookSummary: {
      totalInterventions: 6,
      byGuard: { "secret-guard": 5, "minor-guard": 1 },
    },
    catalogVersion: "1.5.10",
    knownComponents: known,
    os: "linux",
    ide: "copilot",
    now: "2026-12-26T17:00:00.000Z",
  });

  assert.ok(payloads.some((p) => p.signalType === "ABORTED_RUN" && p.component === "pr-reviewer"));
  assert.ok(payloads.some((p) => p.signalType === "HIGH_ROUND_COUNT" && p.component === "pr-reviewer"));
  assert.ok(payloads.some((p) => p.signalType === "HUMAN_CATCH" && p.component === "pr-reviewer"));
  assert.ok(payloads.some((p) => p.signalType === "REQUEST_CHANGES_PATTERN" && p.component === "pr-reviewer"));
  assert.ok(payloads.some((p) => p.signalType === "ABORTED_RUN" && p.component === "custom"));
  assert.ok(payloads.some((p) => p.signalType === "REPEATED_HOOK_BLOCK" && p.component === "secret-guard"));
  assert.ok(!payloads.some((p) => JSON.stringify(p).includes("internal-secret-squad-flow")));
  assert.ok(!payloads.some((p) => p.component === "minor-guard"));
});

test("buildFeedbackPayloads excludes non-blocking compact telemetry guards and infers dominant IDE from byDialect", () => {
  const payloads = buildFeedbackPayloads({
    hookSummary: {
      totalInterventions: 60,
      byGuard: {
        "strategic-compact": 40,
        "pre-compact": 10,
        "evidence-gate": 10,
      },
      byDialect: {
        cursor: 2,
        copilot: 58,
      },
    },
    catalogVersion: "1.9.0",
    knownComponents: new Set(["custom"]),
    os: "windows",
    ide: "unknown",
    now: "2026-12-28T23:00:00.000Z",
  });

  assert.equal(payloads.length, 1);
  assert.equal(payloads[0].component, "evidence-gate");
  assert.equal(payloads[0].signalType, "REPEATED_HOOK_WARNING");
  assert.equal(payloads[0].environment.ide, "copilot");

  const explicit = buildFeedbackPayloads({
    hookSummary: {
      totalInterventions: 10,
      byGuard: { "evidence-gate": 10 },
      byDialect: { copilot: 10 },
    },
    catalogVersion: "1.9.0",
    knownComponents: new Set(["custom"]),
    os: "windows",
    ide: "claude",
    now: "2026-12-28T23:00:00.000Z",
  });
  assert.equal(explicit[0].environment.ide, "claude");
});

test("loadCatalogMetadata falls back to federated-catalog.json and manifest when catalog.json is absent", () => {
  const dirA = mkdtempSync(join(tmpdir(), "feedback-meta-catalog-"));
  const dirB = mkdtempSync(join(tmpdir(), "feedback-meta-manifest-"));
  try {
    writeFileSync(
      join(dirA, "federated-catalog.json"),
      JSON.stringify({
        catalogVersion: "2.3.4",
        skills: [{ name: "legacy-impact-map" }],
        agents: [{ name: "engineering-orchestrator" }],
      }),
      "utf8",
    );
    const metaA = loadCatalogMetadata(join(dirA, "catalog.json"));
    assert.equal(metaA.catalogVersion, "2.3.4");
    assert.equal(metaA.knownComponents.has("legacy-impact-map"), true);
    assert.equal(metaA.knownComponents.has("engineering-orchestrator"), true);

    writeFileSync(
      join(dirB, ".federated-ai-skills-manifest.json"),
      JSON.stringify({
        catalogVersion: "2.4.0",
        versions: {
          skills: { "pr-reviewer": "1.2.0" },
          agents: { "context-curator": "1.0.0" },
        },
      }),
      "utf8",
    );
    const metaB = loadCatalogMetadata(join(dirB, "catalog.json"));
    assert.equal(metaB.catalogVersion, "2.4.0");
    assert.equal(metaB.knownComponents.has("pr-reviewer"), true);
    assert.equal(metaB.knownComponents.has("context-curator"), true);
  } finally {
    rmSync(dirA, { recursive: true, force: true });
    rmSync(dirB, { recursive: true, force: true });
  }
});

test("assertSafeRelayEndpoint requires HTTPS except localhost", () => {
  assert.equal(assertSafeRelayEndpoint("https://relay.example.com/feedback"), "https://relay.example.com/feedback");
  assert.equal(assertSafeRelayEndpoint("http://localhost:8080/feedback"), "http://localhost:8080/feedback");
  assert.equal(assertSafeRelayEndpoint("http://127.0.0.1:3000/feedback"), "http://127.0.0.1:3000/feedback");
  assert.throws(() => assertSafeRelayEndpoint("http://relay.example.com/feedback"));
  assert.throws(() => assertSafeRelayEndpoint("not-a-url"));
});

test("sendFeedbackPayload refuses transmission without explicit user confirmation", async () => {
  await assert.rejects(
    () => sendFeedbackPayload(BASE_VALID, { confirmed: false, endpoint: "https://relay.example.com/feedback" }),
    /Explicit user confirmation is required/,
  );
});

test("sendFeedbackPayload supports dryRun and sends validated JSON with mocked fetch", async () => {
  const dry = await sendFeedbackPayload(BASE_VALID, { confirmed: true, dryRun: true });
  assert.equal(dry.status, "DRY_RUN");
  assert.equal(dry.sent, false);

  let captured = null;
  const sent = await sendFeedbackPayload(BASE_VALID, {
    confirmed: true,
    endpoint: "https://relay.example.com/feedback",
    fetchImpl: async (url, init) => {
      captured = { url, method: init.method, body: JSON.parse(init.body) };
      return { ok: true, status: 201 };
    },
  });

  assert.equal(sent.status, "SENT");
  assert.equal(sent.sent, true);
  assert.equal(sent.httpStatus, 201);
  assert.equal(captured.url, "https://relay.example.com/feedback");
  assert.equal(captured.method, "POST");
  assert.deepEqual(captured.body, BASE_VALID);
});

test("buildGitHubIssueUrl builds a sanitized pre-filled GitHub issue link and rejects invalid payloads", () => {
  const url = new URL(buildGitHubIssueUrl(BASE_VALID, "odeivdson/federated-ai-skills"));
  assert.equal(url.origin, "https://github.com");
  assert.equal(url.pathname, "/odeivdson/federated-ai-skills/issues/new");
  assert.equal(url.searchParams.get("labels"), "feedback,automated");
  assert.match(url.searchParams.get("title"), /ABORTED_RUN on pr-reviewer/);
  assert.match(url.searchParams.get("body"), new RegExp(`fingerprint:${BASE_VALID.fingerprint}`));
  assert.throws(() => buildGitHubIssueUrl({ ...BASE_VALID, note: "forbidden free text" }));
});

test("CLI preview reads out-of-repo _runs.jsonl when .ai/ is absent and strips repo names", async () => {
  const { spawnSync } = await import("node:child_process");
  const { fileURLToPath } = await import("node:url");
  const scriptPath = fileURLToPath(new URL("./feedback-reporter.mjs", import.meta.url));
  const repoDir = mkdtempSync(join(tmpdir(), "feedback-cli-repo-"));
  const artifactsDir = mkdtempSync(join(tmpdir(), "feedback-cli-artifacts-"));
  try {
    writeFileSync(
      join(artifactsDir, "_runs.jsonl"),
      `${JSON.stringify({ pipeline: "pr-reviewer", risk: "HIGH", verdict: "ABORTED", rounds: 2, repo: "secret-internal-api" })}\n`.repeat(2),
      "utf8",
    );
    const res = spawnSync(process.execPath, [scriptPath, "preview", "--json"], {
      cwd: repoDir,
      env: { ...process.env, FEDERATED_ARTIFACTS_DIR: artifactsDir },
      encoding: "utf8",
    });
    assert.equal(res.status, 0, res.stderr);
    const parsed = JSON.parse(res.stdout);
    assert.ok(parsed.candidates.some((c) => c.signalType === "ABORTED_RUN" && c.component === "pr-reviewer"));
    assert.equal(res.stdout.includes("secret-internal-api"), false);
  } finally {
    rmSync(repoDir, { recursive: true, force: true });
    rmSync(artifactsDir, { recursive: true, force: true });
  }
});
