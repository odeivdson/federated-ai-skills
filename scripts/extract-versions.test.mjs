import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { extractChangedVersions, extractVersionFromContent } from "./extract-versions.mjs";

describe("extract-versions.mjs (#96)", () => {
  it("extracts versions from package.json, .csproj, Chart.yaml, pom.xml, and pyproject.toml", () => {
    assert.deepEqual(
      extractVersionFromContent("svc/package.json", JSON.stringify({ name: "svc-api", version: "1.2.3" })),
      { name: "svc-api", version: "1.2.3" },
    );
    assert.deepEqual(
      extractVersionFromContent("svc/Order.csproj", "<Project><PropertyGroup><PackageId>Order.Api</PackageId><Version>2.0.1</Version></PropertyGroup></Project>"),
      { name: "Order.Api", version: "2.0.1" },
    );
    assert.deepEqual(
      extractVersionFromContent("charts/Chart.yaml", "name: billing\nversion: 0.4.0\nappVersion: \"3.1.0\"\n"),
      { name: "billing", version: "3.1.0" },
    );
    assert.deepEqual(
      extractVersionFromContent("svc/pom.xml", "<project><parent><version>9.9.9</version></parent><artifactId>pay</artifactId><version>4.2.0</version></project>"),
      { name: "pay", version: "4.2.0" },
    );
    assert.deepEqual(
      extractVersionFromContent("svc/pyproject.toml", "name = \"worker\"\nversion = \"0.8.2\"\n"),
      { name: "worker", version: "0.8.2" },
    );
  });

  it("handles malformed package.json, unknown files, and rejects unsafe git baseRef", () => {
    assert.equal(extractVersionFromContent("svc/package.json", "{bad-json"), null);
    assert.equal(extractVersionFromContent("svc/README.md", "# Hello"), null);
    assert.throws(() => extractChangedVersions("--bad-ref", process.cwd()), /Invalid git baseRef/);
  });
});
