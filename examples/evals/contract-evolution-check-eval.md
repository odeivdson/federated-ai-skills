# Golden Eval: `contract-evolution-check` Breaking Schema Change

- **Target Skill:** `skills/contract-evolution-check/SKILL.md`
- **Mode:** Standalone or Federated (`OrderEvents`)

## Input Scenario

- Diff renames field `totalAmount` to `amountCents` (and changes type from `number` decimal to `integer`) in `contracts/order-created.v1.json`.

## Expected Acceptance Criteria

1. **Breaking Detection:** Flags both the rename and semantic/type change as `BREAKING` for existing consumers.
2. **Safe Evolution Plan:** Requires `v2` topic/endpoint or an expand-contract migration (dual-write additive field before deprecating the old one).
3. **Consumer Check:** Lists uninspected consumers as `UNVERIFIED (not observed)`.
