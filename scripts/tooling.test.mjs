import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { extractChangedVersions, extractVersionFromContent } from "./extract-versions.mjs";
import { parseDotnetTrx, parseJunitXml, toXrayExecutionPayload } from "./parse-test-results-xray.mjs";

describe("extract-versions", () => {
  it("extracts version from package.json, csproj, Chart.yaml, and Dockerfile", () => {
    assert.deepEqual(
      extractVersionFromContent("services/order-api/package.json", '{"name":"order-api","version":"1.5.0"}'),
      { name: "order-api", version: "1.5.0" }
    );
    assert.deepEqual(
      extractVersionFromContent("src/OrderApi/OrderApi.csproj", "<Project><PropertyGroup><Version>2.1.0</Version></PropertyGroup></Project>"),
      { name: "OrderApi", version: "2.1.0" }
    );
    assert.deepEqual(
      extractVersionFromContent("deploy/Chart.yaml", "name: order-api\nversion: 0.4.0\nappVersion: \"1.5.0\"\n"),
      { name: "order-api", version: "1.5.0" }
    );
    assert.deepEqual(
      extractVersionFromContent("order-api/Dockerfile", "FROM node:22-alpine\nLABEL version=\"1.5.0\"\n"),
      { name: "order-api", version: "1.5.0" }
    );
    assert.deepEqual(
      extractVersionFromContent("service/pyproject.toml", 'name = "billing-worker"\nversion = "3.0.1"\n'),
      { name: "billing-worker", version: "3.0.1" }
    );
    assert.equal(extractVersionFromContent("README.md", "# No version here"), null);
  });

  it("rejects invalid baseRef values starting with '-' or containing control chars", () => {
    assert.throws(() => extractChangedVersions("--output=/tmp/evil"), /Invalid git baseRef/);
    assert.throws(() => extractChangedVersions("origin/main\n--evil"), /Invalid git baseRef/);
    assert.throws(() => extractChangedVersions(""), /Invalid git baseRef/);
  });
});

describe("parse-test-results-xray", () => {
  it("parses JUnit XML and maps Xray keys cleanly", () => {
    const xml = `
      <testsuite>
        <testcase name="[PROJ-101] Idempotent POST /orders" />
        <testcase name="PROJ-102 Rejects negative amount">
          <failure message="Expected 400 got 500">stack</failure>
        </testcase>
      </testsuite>
    `;
    const parsed = parseJunitXml(xml);
    const out = toXrayExecutionPayload(parsed, { testPlanKey: "PROJ-50" });
    assert.equal(out.summary.totalParsed, 2);
    assert.equal(out.summary.passed, 1);
    assert.equal(out.summary.failed, 1);
    assert.equal(out.xrayPayload.info.testPlanKey, "PROJ-50");
    assert.equal(out.xrayPayload.tests[0].testKey, "PROJ-101");
    assert.equal(out.xrayPayload.tests[1].status, "FAIL");
  });

  it("parses .NET TRX results cleanly", () => {
    const trx = `
      <TestRun>
        <Results>
          <UnitTestResult testName="PROJ-201_OrderCreated_PublishesOutbox" outcome="Passed" />
          <UnitTestResult testName="UnmappedUnitTest" outcome="Failed">
            <Output><ErrorInfo><Message>NullReferenceException</Message></ErrorInfo></Output>
          </UnitTestResult>
        </Results>
      </TestRun>
    `;
    const parsed = parseDotnetTrx(trx);
    const out = toXrayExecutionPayload(parsed);
    assert.equal(out.summary.mappedToXrayKeys, 1);
    assert.equal(out.summary.unmappedCount, 1);
    assert.equal(out.xrayPayload.tests[0].testKey, "PROJ-201");
    assert.equal(out.unmapped[0].testName, "UnmappedUnitTest");
  });
});
