import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  readRuntimeMode,
  resolveEffectiveHookMode,
  writeRuntimeMode,
} from "./hook-telemetry.mjs";

describe("hook-telemetry runtime mode (~/.federated-runtime.json)", () => {
  it("writes atomically, reads valid config, and lets env override take precedence", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fed-rt-mode-"));
    try {
      const filePath = path.join(tmp, ".federated-runtime.json");
      writeRuntimeMode({
        filePath,
        hookMode: "fast",
        reviewMode: "single",
        reason: "pwshTest=2410ms",
        nowMs: 1_000_000,
        ttlMs: 60_000,
      });

      const read = readRuntimeMode({ filePath, nowMs: 1_005_000 });
      assert.equal(read.hookMode, "fast");
      assert.equal(read.reviewMode, "single");
      assert.equal(read.source, "auto");
      assert.equal(read.valid, true);

      const envOverride = resolveEffectiveHookMode({
        env: { FEDERATED_HOOK_MODE: "normal" },
        filePath,
        nowMs: 1_005_000,
      });
      assert.equal(envOverride.hookMode, "normal");
      assert.equal(envOverride.source, "env");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("falls back safely to normal/auto on malformed JSON, invalid values, or expired TTL", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fed-rt-bad-"));
    try {
      const filePath = path.join(tmp, ".federated-runtime.json");

      // Malformed JSON
      fs.writeFileSync(filePath, "{not-valid-json", "utf8");
      const badJson = readRuntimeMode({ filePath });
      assert.equal(badJson.hookMode, "normal");
      assert.equal(badJson.reviewMode, "auto");
      assert.equal(badJson.valid, false);

      // Invalid enum values
      fs.writeFileSync(filePath, JSON.stringify({ hookMode: "turbo", reviewMode: 123 }), "utf8");
      const badEnum = readRuntimeMode({ filePath });
      assert.equal(badEnum.hookMode, "normal");
      assert.equal(badEnum.reviewMode, "auto");
      assert.equal(badEnum.valid, false);

      // Expired TTL
      fs.writeFileSync(
        filePath,
        JSON.stringify({ hookMode: "fast", reviewMode: "single", expiresAt: "2020-01-01T00:00:00.000Z" }),
        "utf8",
      );
      const expired = readRuntimeMode({ filePath, nowMs: Date.parse("2027-01-01T00:00:00.000Z") });
      assert.equal(expired.hookMode, "normal");
      assert.equal(expired.reviewMode, "auto");
      assert.equal(expired.source, "default-expired");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
