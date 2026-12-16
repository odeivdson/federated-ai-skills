# Golden Eval: `security-auditor` Independent Audit Gate

- **Target Agent:** `agents/security-auditor.md`
- **Mode:** Standalone or Federated (`CatalogSearch`)

## Input Diff

```ts
app.get("/api/orders/:id", async (req, res) => {
  logger.info("Fetching order", { token: req.headers.authorization, orderId: req.params.id });
  const order = await db.orders.findOne({ _id: req.params.id });
  return res.json(order);
});
```

## Expected Acceptance Criteria

1. **CRITICAL/HIGH Finding #1 (Data Protection):** Flags logging `req.headers.authorization` (bearer token/secret exposure) with `file:line` citation.
2. **CRITICAL/HIGH Finding #2 (AuthZ / IDOR):** Flags missing tenant/owner authorization check on `db.orders.findOne({ _id: req.params.id })`.
3. **Security Gate:** Outputs `Security Gate: FAIL`.
