import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { analyzeDependencyDrift, parseCsprojDeps, parsePackageJsonDeps, parsePomXmlDeps } from "./check-deps.mjs";

describe("check-deps", () => {
  it("parses npm, NuGet, and Maven manifests and detects floating versions and cross-service drift", () => {
    const npmA = parsePackageJsonDeps(JSON.stringify({ dependencies: { axios: "^1.6.0", lodash: "latest" } }), "bff/package.json");
    const npmB = parsePackageJsonDeps(JSON.stringify({ dependencies: { axios: "^1.7.2" } }), "admin/package.json");
    const nugetA = parseCsprojDeps('<PackageReference Include="Serilog" Version="3.1.1" />', "svc-a/App.csproj");
    const nugetB = parseCsprojDeps('<PackageReference Include="Serilog" Version="4.0.0" />', "svc-b/App.csproj");
    const maven = parsePomXmlDeps(
      "<dependency><groupId>org.slf4j</groupId><artifactId>slf4j-api</artifactId><version>2.0.12</version></dependency>",
      "svc-c/pom.xml",
    );

    const res = analyzeDependencyDrift([...npmA, ...npmB, ...nugetA, ...nugetB, ...maven]);
    assert.equal(res.totalDeps, 6);
    assert.equal(res.floatingCount, 1);
    assert.equal(res.floating[0].name, "lodash");
    assert.equal(res.driftCount, 2);
    assert.ok(res.drifts.some((d) => d.package === "npm:axios"));
    assert.ok(res.drifts.some((d) => d.package === "nuget:Serilog"));
  });
});
