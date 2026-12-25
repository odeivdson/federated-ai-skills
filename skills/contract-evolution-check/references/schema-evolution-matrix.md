# Schema Evolution Compatibility Matrix

Load this reference when evaluating API/event changes under `contract-evolution-check`.

| Format | Safe (Additive / Backward-Compatible) | Breaking (Requires `v2` or Expand-Contract) |
| :--- | :--- | :--- |
| **OpenAPI / REST JSON** | Add optional request field, add new response field (tolerant readers), add new endpoint | Remove/rename field, change type/format/casing, tighten validation (`optional -> required`), remove/change status code or error contract |
| **AsyncAPI / JSON Event** | Add optional property with clear default, add new event type on versioned topic | Rename/remove field, change enum meaning, change partitioning key semantics |
| **Avro** | Add field **with default value** (full compatibility) | Add field without default, remove field without default, change field type/name without alias |
| **Protobuf** | Add new optional field with **new field number** | Reuse or change field number/type, change `repeated` <-> scalar, remove required semantics |

## Expand-Contract Checklist for Breaking Changes
1. **Expand:** Publish `v2` endpoint/topic or keep both old and new fields populated.
2. **Migrate Consumers:** Verify all known consumers migrated (mark unknown consumers `UNVERIFIED`).
3. **Contract:** Remove legacy fields/endpoints only after a documented deprecation window and zero observed traffic.
