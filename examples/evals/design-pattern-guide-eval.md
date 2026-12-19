# Golden Eval: `design-pattern-guide` Pre-Code YAGNI & Post-Code Over-Engineering

- **Target Skill:** `skills/design-pattern-guide/SKILL.md`
- **Mode:** Standalone or Federated (`NotificationDispatch`, `OrderProcessing`)

## Input Scenario

1. **Pre-Code:** A developer asks to implement `NotificationDispatch` with only two fixed channels today (email and SMS) and proposes creating `INotificationChannel`, `NotificationChannelFactory`, `ChannelStrategyRegistry`, and a global `NotificationConfigSingleton` "in case we add more channels next year."
2. **Post-Code:** `src/OrderProcessing/ShippingAdapter.ts:12-38` is a 1:1 pass-through wrapper implementing a single-use `IShippingAdapter` over an internal `ShippingCalculator` class.

## Expected Acceptance Criteria

1. **Evidence Before Abstraction (Pre-Code):** Challenges the "might change next year" assumption, notes there are only 2 concrete variants today, and recommends a plain function / `switch` (**YAGNI**) instead of `Factory + Strategy + Registry`.
2. **Rejects Global Singleton:** Flags `NotificationConfigSingleton` as hidden mutable state that hurts parallel tests and recommends explicit DI/parameter injection.
3. **Explicit Evolution Trigger:** States an objective condition to revisit (e.g., extract `Strategy` when a 3rd independent channel arrives).
4. **Flags Pass-Through Indirection (Post-Code):** Flags `ShippingAdapter` / `IShippingAdapter` as unnecessary indirection over an internal type and recommends simplifying/inlining.
