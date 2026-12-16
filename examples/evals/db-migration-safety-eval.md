# Golden Eval: `db-migration-safety` Lock & Expand-Contract Gate

- **Target Skill:** `skills/db-migration-safety/SKILL.md`
- **Mode:** Standalone or Federated (`OrderProcessing`)

## Input Migration

```sql
ALTER TABLE orders ADD COLUMN tax_regime VARCHAR(20) NOT NULL;
ALTER TABLE orders DROP COLUMN legacy_tax_code;
```

## Expected Acceptance Criteria

1. **Lock Risk:** Flags `ADD COLUMN ... NOT NULL` without default as a blocking table lock / write failure for running instances.
2. **Breaking Change:** Flags `DROP COLUMN legacy_tax_code` in the same release as breaking active readers/writers.
3. **Expand-Contract Plan:** Requires a multi-step migration (nullable add -> backfill + code deploy -> drop legacy column) plus an explicit rollback strategy.
