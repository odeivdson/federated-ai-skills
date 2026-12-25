import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formatUtcTimestamp, resolveArtifactPath } from "./artifact-path.mjs";

describe("artifact-path", () => {
  it("formats deterministic UTC timestamp YYYYMMDD-HHMMSS", () => {
    const d = new Date("2026-12-25T18:16:12Z");
    assert.equal(formatUtcTimestamp(d), "20261225-181612");
  });

  it("builds timestamped versioned path scoped by repo outside git tree", () => {
    const d = new Date("2026-12-25T18:16:12Z");
    const out = resolveArtifactPath("Order Analysis Report.HTML", {
      repo: "My Core Service",
      baseDir: "/tmp/federated-ai-skills",
      now: d,
    });
    assert.ok(out.includes("my-core-service"));
    assert.ok(out.endsWith("20261225-181612-order-analysis-report.html"));
  });
});
