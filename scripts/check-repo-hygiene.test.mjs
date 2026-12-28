import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { scanBuffer } from "./check-repo-hygiene.mjs";

describe("check-repo-hygiene", () => {
  it("flags UTF-8 BOM, secrets, suppressions, theater tests, and non-UTC DateTime.Now", () => {
    const bom = Buffer.concat([
      Buffer.from([0xef, 0xbb, 0xbf]),
      Buffer.from("const now = DateTime.Now;\n// NOSONAR\n"),
    ]);
    const srcFindings = scanBuffer(bom, "src/OrderService.cs");
    assert.ok(srcFindings.some((f) => f.category === "encoding"));
    assert.ok(srcFindings.some((f) => f.category === "utc-portability"));
    assert.ok(srcFindings.some((f) => f.category === "suppression"));

    const testFindings = scanBuffer(Buffer.from("expect(true).toBe(true);\n"), "src/order.test.ts");
    assert.ok(testFindings.some((f) => f.category === "theater-test" && f.severity === "ERROR"));

    const fakeKey = ["AKIA", "IOSFODNN7EXAMPLE"].join("");
    const secFindings = scanBuffer(Buffer.from(`const k = "${fakeKey}";\n`), "src/config.ts");
    assert.ok(secFindings.some((f) => f.category === "secret" && f.severity === "ERROR"));
  });

  it("passes clean UTF-8 source without findings", () => {
    const findings = scanBuffer(Buffer.from("export const utcNow = () => new Date().toISOString();\n"), "src/clock.ts");
    assert.deepEqual(findings, []);
  });

  it("warns on debug leftovers across JS/TS, C#, Python, Java, and Go while ignoring tests, comments, and CLI scripts", () => {
    const jsFindings = scanBuffer(Buffer.from("console.log('debug');\ndebugger;\n"), "src/app.ts");
    assert.equal(jsFindings.filter((f) => f.category === "debug-leftover" && f.severity === "WARN").length, 2);

    const csFindings = scanBuffer(
      Buffer.from("Console.WriteLine(id);\nDebug.WriteLine(x);\nDebugger.Break();\n"),
      "src/OrderService.cs",
    );
    assert.equal(csFindings.filter((f) => f.category === "debug-leftover" && f.severity === "WARN").length, 3);
    assert.deepEqual(scanBuffer(Buffer.from("// Console.WriteLine(id);\n"), "src/OrderService.cs"), []);
    assert.deepEqual(scanBuffer(Buffer.from("Console.WriteLine(id);\n"), "tests/OrderServiceTests.cs"), []);
    assert.deepEqual(scanBuffer(Buffer.from("Console.WriteLine(id);\n"), "src/docs.ts"), []);

    const pyFindings = scanBuffer(Buffer.from("breakpoint()\n# breakpoint()\n"), "src/worker.py");
    assert.equal(pyFindings.filter((f) => f.category === "debug-leftover").length, 1);

    const javaFindings = scanBuffer(Buffer.from("System.out.println(x);\n"), "src/App.java");
    assert.equal(javaFindings.filter((f) => f.category === "debug-leftover").length, 1);

    const goFindings = scanBuffer(Buffer.from("fmt.Println(x)\n"), "src/main.go");
    assert.equal(goFindings.filter((f) => f.category === "debug-leftover").length, 1);

    assert.deepEqual(scanBuffer(Buffer.from("// console.log('comment');\n"), "src/app.ts"), []);
    assert.deepEqual(scanBuffer(Buffer.from("console.log('ok');\n"), "scripts/cli.mjs"), []);
    assert.deepEqual(scanBuffer(Buffer.from("console.log('ok');\n"), "src/app.test.ts"), []);
  });
});
