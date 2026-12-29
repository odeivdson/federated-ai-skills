import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isCoverageExemptPath, scanBuffer, scanRepository } from "./check-repo-hygiene.mjs";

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

  it("exempts [ExcludeFromCodeCoverage] on .NET boilerplate/tests by default while flagging business logic and reporting exact U+FFFD lines", () => {
    const attrBuf = Buffer.from("[ExcludeFromCodeCoverage]\npublic class Sample {}\n");
    assert.equal(isCoverageExemptPath("Api/Program.cs"), true);
    assert.equal(isCoverageExemptPath("Core/Domain/DTOs/OrderDto.cs"), true);
    assert.equal(isCoverageExemptPath("Tests/OrderServiceTests.cs"), true);
    assert.equal(isCoverageExemptPath("Core/Application/Services/OrderService.cs"), false);

    assert.deepEqual(scanBuffer(attrBuf, "Api/Program.cs"), []);
    assert.deepEqual(scanBuffer(attrBuf, "Core/Domain/DTOs/OrderDto.cs"), []);
    assert.deepEqual(scanBuffer(attrBuf, "Tests/OrderServiceTests.cs"), []);
    assert.equal(scanBuffer(attrBuf, "Core/Application/Services/OrderService.cs").length, 1);
    assert.equal(scanBuffer(attrBuf, "Api/Program.cs", { strictCoverage: true }).length, 1);

    const badUtf8 = Buffer.concat([Buffer.from("line1\nline2\n"), Buffer.from([0x80, 0xff]), Buffer.from("\n")]);
    const encFindings = scanBuffer(badUtf8, "Tests/BrokenTest.cs");
    assert.equal(encFindings.length, 1);
    assert.equal(encFindings[0].line, 3);
    assert.match(encFindings[0].message, /U\+FFFD.*1 line/);
  });

  it("scans only changed/untracked files in --diff mode", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hygiene-diff-"));
    try {
      const git = (args) => execFileSync("git", args, { cwd: tmp, stdio: "ignore" });
      git(["init"]);
      git(["config", "user.email", "test@example.com"]);
      git(["config", "user.name", "Test"]);
      fs.mkdirSync(path.join(tmp, "src"), { recursive: true });
      fs.writeFileSync(path.join(tmp, "src", "Legacy.cs"), Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("class Legacy {}\n")]));
      git(["add", "."]);
      git(["commit", "-m", "initial"]);

      // Modify only a new file; legacy BOM file should NOT be scanned in diff mode
      fs.writeFileSync(path.join(tmp, "src", "NewService.cs"), "public class NewService { void X() { Console.WriteLine(1); } }\n", "utf8");
      const diffReport = scanRepository(tmp, { diff: true });
      assert.equal(diffReport.mode, "diff");
      assert.equal(diffReport.filesScanned, 1);
      assert.equal(diffReport.findings.length, 1);
      assert.equal(diffReport.findings[0].file, "src/NewService.cs");

      const fullReport = scanRepository(tmp);
      assert.equal(fullReport.mode, "full");
      assert.equal(fullReport.filesScanned, 2);
      assert.equal(fullReport.findings.length, 2);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("flags whitespace before extension and sibling singular/plural test suites", () => {
    const spaceFindings = scanBuffer(Buffer.from("export const ok = true;\n"), "src/SampleRepository .cs");
    assert.ok(spaceFindings.some((f) => f.category === "filename-hygiene" && f.severity === "WARN"));

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hygiene-dups-"));
    try {
      fs.mkdirSync(path.join(tmp, "tests"), { recursive: true });
      fs.writeFileSync(path.join(tmp, "tests", "BillingTest.cs"), "public class BillingTest {}\n", "utf8");
      fs.writeFileSync(path.join(tmp, "tests", "BillingTests.cs"), "public class BillingTests {}\n", "utf8");
      fs.writeFileSync(path.join(tmp, "tests", "OtherTests.cs"), "public class OtherTests {}\n", "utf8");

      const report = scanRepository(tmp);
      const dupFindings = report.findings.filter((f) => f.category === "duplicate-test-suite");
      assert.equal(dupFindings.length, 1);
      assert.equal(dupFindings[0].file, "tests/BillingTests.cs");
      assert.match(dupFindings[0].message, /BillingTest\.cs/);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("warns on slow-test bottlenecks in test files while ignoring comments and production files", () => {
    const csTest = Buffer.from([
      "// Thread.Sleep(500);",
      "Thread.Sleep(500);",
      "await Task.Delay(100);",
      "[CollectionDefinition(\"Serial\", DisableParallelization = true)]",
      "[NonParallelizable]",
    ].join("\n"));
    const csFindings = scanBuffer(csTest, "tests/OrderServiceTests.cs");
    assert.equal(csFindings.filter((f) => f.category === "slow-test" && f.severity === "WARN").length, 4);

    const jsTest = Buffer.from("// setTimeout(done, 10);\nsetTimeout(done, 50);\n");
    const jsFindings = scanBuffer(jsTest, "src/order.test.ts");
    assert.equal(jsFindings.filter((f) => f.category === "slow-test" && f.severity === "WARN").length, 1);

    // Production file should not emit slow-test findings
    const prodFindings = scanBuffer(Buffer.from("await Task.Delay(100);\n"), "src/OrderWorker.cs");
    assert.equal(prodFindings.filter((f) => f.category === "slow-test").length, 0);
  });
});
