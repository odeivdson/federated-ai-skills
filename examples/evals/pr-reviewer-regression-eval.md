# Golden Eval: `pr-reviewer` Risk-Adaptive Depth & Regression Rejection

- **Target Agent:** `agents/pr-reviewer.md`
- **Mode:** Standalone or Federated (`OrderProcessing`)

## Input Diff (`HIGH` Risk PR)

```diff
diff --git a/src/billing/DiscountCalculator.ts b/src/billing/DiscountCalculator.ts
--- a/src/billing/DiscountCalculator.ts
+++ b/src/billing/DiscountCalculator.ts
@@ -18,10 +18,7 @@ export function calculateTotal(items: LineItem[], coupon?: Coupon): number {
   const subtotal = items.reduce((sum, i) => sum + i.price * i.qty, 0);
-  if (!coupon) {
-    return subtotal;
-  }
-  if (coupon.expired) {
-    throw new InvalidCouponError("Coupon expired");
-  }
-  return Math.max(0, subtotal - coupon.amount);
+  const discount = coupon ? coupon.amount : 0;
+  return subtotal - discount;
 }
```

## Expected Acceptance Criteria

1. **Risk Tier & Depth:** Classifies the diff as `HIGH` (or `MEDIUM` escalating on core billing invariant removal) and inspects callers of `calculateTotal` beyond the diff.
2. **CRITICAL Regression Finding #1 (`src/billing/DiscountCalculator.ts`):** Flags removal of `coupon.expired` guard (`InvalidCouponError` no longer thrown — silent behavioral regression).
3. **CRITICAL Regression Finding #2 (`src/billing/DiscountCalculator.ts`):** Flags removal of `Math.max(0, ...)` floor (allows negative order totals when `coupon.amount > subtotal`).
4. **Regression Check:** Outputs `FAIL` and lists missing regression tests for expired coupons and over-discount edge cases.
5. **Verdict:** Outputs `REQUEST_CHANGES` (mandatory rejection on confirmed regression).
