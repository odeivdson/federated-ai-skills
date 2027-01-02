import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { runJsonContractChecks, validateJsonContractEnvelope } from "./check-json-contract.mjs";

describe("check-json-contract.mjs", () => {
  it("validates required envelope fields and rejects malformed objects", () => {
    assert.deepEqual(
      validateJsonContractEnvelope({ ok: true, warnings: [], errors: [], durationMs: 5, exitCode: 0 }),
      [],
    );
    const bad = validateJsonContractEnvelope({ ok: "yes", warnings: null, durationMs: -1 });
    assert.ok(bad.length >= 4);
  });

  it("verifies all live contract probes pass with zero errors", async () => {
    const res = await runJsonContractChecks();
    assert.equal(res.ok, true, res.errors.join("\n"));
    assert.equal(res.exitCode, 0);
    assert.equal(res.checkedCount, 22);
  });
});
