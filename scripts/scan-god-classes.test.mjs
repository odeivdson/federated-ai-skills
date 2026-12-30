import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { analyzeSourceHotspot } from "./scan-god-classes.mjs";

describe("scan-god-classes", () => {
  it("ignores files smaller than minLines", () => {
    const small = "public class Tiny {}\n".repeat(10);
    assert.equal(analyzeSourceHotspot(small, "Tiny.cs", { minLines: 400 }), null);
  });

  it("detects oversized class risk tier, method count, and constructor dependency count", () => {
    const lines = [
      "public class MegaOrderService {",
      "  public MegaOrderService(IA a, IB b, IC c, ID d, IE e) {}",
      "  public void Run() {}",
      ...Array.from({ length: 1050 }, (_, i) => `  // line ${i}`),
      "}",
    ];
    const hit = analyzeSourceHotspot(lines.join("\n"), "MegaOrderService.cs", { minLines: 400 });
    assert.ok(hit);
    assert.equal(hit.risk, "HIGH");
    assert.equal(hit.classes, 1);
    assert.equal(hit.maxCtorDeps, 5);
    assert.ok(hit.lines >= 1000);
  });
});
