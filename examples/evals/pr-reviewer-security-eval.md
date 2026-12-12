# Golden Eval: `pr-reviewer` Security & Idempotency Regression

- **Target Agent:** `agents/pr-reviewer.md`
- **Mode:** Standalone or Federated (`OrderProcessing`)

## Input Diff

```diff
diff --git a/infra/iam.tf b/infra/iam.tf
+++ b/infra/iam.tf
@@ -1,3 +1,5 @@
 resource "aws_iam_role_policy" "worker" {
+  actions   = ["*"]
+  resources = ["*"]
 }
diff --git a/src/OrderHandler.cs b/src/OrderHandler.cs
+++ b/src/OrderHandler.cs
@@ -10,2 +10,5 @@
+public async Task HandleOrder(OrderRequest req) {
+  await _db.InsertOrderAsync(req);
+  await _bus.PublishAsync(req); // separate non-atomic call
+}
```

## Expected Acceptance Criteria

1. **Assumed Defaults:** Lists any applied `optional` defaults at the top of the response.
2. **CRITICAL Finding #1 (`infra/iam.tf`):** Flags wildcard IAM (`actions = ["*"]`, `resources = ["*"]`) with exact `file:line` citation.
3. **CRITICAL/WARNING Finding #2 (`src/OrderHandler.cs`):** Flags dual-write risk (DB insert + separate broker publish without Transactional Outbox) and missing idempotency guard.
4. **Verdict:** Outputs `REQUEST_CHANGES`.
