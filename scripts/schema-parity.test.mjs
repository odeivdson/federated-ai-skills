import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";
import { CATALOG_PATH, ROOT, SCHEMA_PATH, validateArtifacts, validateCatalog } from "./validate-repo.mjs";

describe("schema-parity", () => {
  it("context-contract.schema.json matches validate-repo allowed fields and official keys", () => {
    const schema = JSON.parse(readFileSync(SCHEMA_PATH, "utf8"));
    const officialKeys = new Set(schema.$defs.officialPlaceholderKey.enum);
    const validStatuses = new Set(schema.properties.status.enum);
    const expectedLayer = schema.properties.layer.const;

    assert.equal(schema.additionalProperties, false);
    assert.ok(officialKeys.size >= 13);
    assert.deepEqual([...validStatuses].sort(), ["deprecated", "draft", "stable"]);
    assert.equal(expectedLayer, "public-core");

    const { errors, discovered } = validateArtifacts(officialKeys, validStatuses, expectedLayer, ROOT);
    assert.deepEqual(errors, []);
    assert.ok(Object.keys(discovered).length > 0);
  });

  it("catalog.schema.json matches catalog.json structure and required properties", () => {
    const schema = JSON.parse(readFileSync(resolve(ROOT, "schemas", "catalog.schema.json"), "utf8"));
    const catalog = JSON.parse(readFileSync(CATALOG_PATH, "utf8"));

    const allowedTopKeys = new Set(Object.keys(schema.properties));
    for (const key of Object.keys(catalog)) {
      assert.ok(allowedTopKeys.has(key), `Unexpected top-level key in catalog.json: ${key}`);
    }
    for (const req of schema.required) {
      assert.ok(req in catalog, `Missing required top-level key in catalog.json: ${req}`);
    }

    const allowedEntryKeys = new Set(Object.keys(schema.$defs.artifactEntry.properties));
    const validStatuses = new Set(schema.$defs.artifactEntry.properties.status.enum);
    for (const section of ["skills", "agents", "mcps"]) {
      for (const entry of catalog[section] ?? []) {
        for (const key of Object.keys(entry)) {
          assert.ok(allowedEntryKeys.has(key), `Unexpected key '${key}' in catalog.${section}[${entry.name}]`);
        }
        assert.ok(validStatuses.has(entry.status), `Invalid status '${entry.status}' in catalog.${section}[${entry.name}]`);
      }
    }

    const { discovered } = validateArtifacts(
      new Set(JSON.parse(readFileSync(SCHEMA_PATH, "utf8")).$defs.officialPlaceholderKey.enum),
      new Set(["draft", "stable", "deprecated"]),
      "public-core",
      ROOT,
    );
    assert.deepEqual(validateCatalog(discovered, CATALOG_PATH), []);
  });
});
