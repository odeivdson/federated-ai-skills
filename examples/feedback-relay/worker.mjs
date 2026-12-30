/**
 * Minimal Option-A Feedback Relay Worker (Cloudflare Workers / standard Fetch runtime).
 *
 * Environment bindings required on the server (NEVER on developer machines):
 *   - GITHUB_TOKEN : Fine-grained token or GitHub App installation token (Issues: Read & Write)
 *   - GITHUB_REPO  : Target repository in "owner/repo" format (e.g. "odeivdson/federated-ai-skills")
 *
 * Security invariants:
 *   - Strictly revalidates the payload against schemas/feedback-event.schema.json allowlist.
 *   - Rejects any unknown field, free-form text, or sensitive pattern (fail-closed, HTTP 400).
 *   - Deduplicates open issues using the 16-hex fingerprint label/body marker.
 */

const ALLOWED_TOP_KEYS = new Set([
  "schemaVersion",
  "catalogVersion",
  "signalType",
  "component",
  "metrics",
  "environment",
  "fingerprint",
  "generatedAt",
]);

const ALLOWED_METRIC_KEYS = new Set(["count", "runs", "avgRounds"]);
const ALLOWED_ENV_KEYS = new Set(["os", "ide"]);
const VALID_SIGNALS = new Set([
  "HIGH_ROUND_COUNT",
  "ABORTED_RUN",
  "HUMAN_CATCH",
  "REPEATED_HOOK_BLOCK",
  "REPEATED_HOOK_WARNING",
  "REQUEST_CHANGES_PATTERN",
]);
const VALID_OS = new Set(["windows", "linux", "macos", "other"]);
const VALID_IDES = new Set(["antigravity", "copilot", "claude", "cursor", "codex", "gemini-cli", "unknown"]);
const SEMVER_RE = /^\d+\.\d+\.\d+$/;
const COMPONENT_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const FINGERPRINT_RE = /^[a-f0-9]{16}$/;

function isValidPayload(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return false;
  const keys = Object.keys(payload);
  if (keys.length !== ALLOWED_TOP_KEYS.size || keys.some((k) => !ALLOWED_TOP_KEYS.has(k))) return false;
  if (payload.schemaVersion !== "1.0.0") return false;
  if (!SEMVER_RE.test(String(payload.catalogVersion))) return false;
  if (!VALID_SIGNALS.has(payload.signalType)) return false;
  if (!COMPONENT_RE.test(String(payload.component))) return false;
  if (!FINGERPRINT_RE.test(String(payload.fingerprint))) return false;
  if (Number.isNaN(Date.parse(String(payload.generatedAt)))) return false;

  const m = payload.metrics;
  if (!m || typeof m !== "object" || Array.isArray(m)) return false;
  if (Object.keys(m).some((k) => !ALLOWED_METRIC_KEYS.has(k))) return false;
  if (!Number.isInteger(m.count) || m.count < 1 || m.count > 100000) return false;
  if (m.runs !== undefined && (!Number.isInteger(m.runs) || m.runs < 1 || m.runs > 100000)) return false;
  if (m.avgRounds !== undefined && (typeof m.avgRounds !== "number" || m.avgRounds < 1 || m.avgRounds > 1000)) return false;

  const e = payload.environment;
  if (!e || typeof e !== "object" || Array.isArray(e)) return false;
  if (Object.keys(e).some((k) => !ALLOWED_ENV_KEYS.has(k))) return false;
  if (!VALID_OS.has(e.os) || !VALID_IDES.has(e.ide)) return false;

  return true;
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

export default {
  async fetch(request, env) {
    if (request.method !== "POST") {
      return jsonResponse({ error: "Method not allowed" }, 405);
    }

    const contentLength = Number(request.headers.get("content-length") ?? "0");
    if (contentLength > 4096) {
      return jsonResponse({ error: "Payload too large" }, 413);
    }

    let rawText;
    let payload;
    try {
      rawText = await request.text();
      if (rawText.length > 4096) {
        return jsonResponse({ error: "Payload too large" }, 413);
      }
      payload = JSON.parse(rawText);
    } catch {
      return jsonResponse({ error: "Invalid JSON" }, 400);
    }

    if (!isValidPayload(payload)) {
      return jsonResponse({ error: "Payload rejected by allowlist validator" }, 400);
    }

    const repo = env.GITHUB_REPO || "odeivdson/federated-ai-skills";
    const token = env.GITHUB_TOKEN;
    if (!token) {
      return jsonResponse({ error: "Relay server misconfigured" }, 500);
    }

    const headers = {
      authorization: `Bearer ${token}`,
      accept: "application/vnd.github+json",
      "user-agent": "federated-ai-skills-feedback-relay",
      "content-type": "application/json",
    };

    const marker = `fingerprint:${payload.fingerprint}`;
    const q = encodeURIComponent(`repo:${repo} is:issue is:open "${marker}" in:body`);
    const searchRes = await fetch(`https://api.github.com/search/issues?q=${q}`, { headers });
    if (!searchRes.ok) {
      return jsonResponse({ error: "GitHub search failed" }, 502);
    }
    const searchData = await searchRes.json();
    const existing = searchData?.items?.[0];

    const metricsSummary = JSON.stringify(payload.metrics);
    if (existing?.number) {
      const commentRes = await fetch(`https://api.github.com/repos/${repo}/issues/${existing.number}/comments`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          body: `+1 anonymous signal (${payload.generatedAt}) — catalog \`${payload.catalogVersion}\`, os \`${payload.environment.os}\`, ide \`${payload.environment.ide}\`, metrics \`${metricsSummary}\`.`,
        }),
      });
      if (!commentRes.ok) return jsonResponse({ error: "Failed to comment on issue" }, 502);
      return jsonResponse({ action: "commented", issueNumber: existing.number }, 200);
    }

    const title = `[feedback] ${payload.signalType} on ${payload.component} (v${payload.catalogVersion})`;
    const body = [
      `Automated anonymous feedback event (\`${marker}\`).`,
      "",
      "| Field | Value |",
      "| :--- | :--- |",
      `| Signal | \`${payload.signalType}\` |`,
      `| Component | \`${payload.component}\` |`,
      `| Catalog Version | \`${payload.catalogVersion}\` |`,
      `| Metrics | \`${metricsSummary}\` |`,
      `| Environment | \`${payload.environment.os}\` / \`${payload.environment.ide}\` |`,
      `| Timestamp | \`${payload.generatedAt}\` |`,
    ].join("\n");

    const createRes = await fetch(`https://api.github.com/repos/${repo}/issues`, {
      method: "POST",
      headers,
      body: JSON.stringify({ title, body, labels: ["feedback", "automated"] }),
    });
    if (!createRes.ok) return jsonResponse({ error: "Failed to create issue" }, 502);
    const created = await createRes.json();
    return jsonResponse({ action: "created", issueNumber: created.number }, 201);
  },
};
