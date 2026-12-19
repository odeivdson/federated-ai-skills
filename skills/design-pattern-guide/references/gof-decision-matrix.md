# GoF Pragmatic Decision Matrix

Use this matrix only when an **observed variation axis** exists today. Default to plain functions, modules, and direct calls when variants are fewer than 3 and no external boundary requires isolation.

## Common Wrong Assumptions (Block Upfront)

| Assumption ("Achismo") | Why It Hurts | Pragmatic Alternative |
| :--- | :--- | :--- |
| "Use `Singleton` so we only create one instance" | Hides global mutable state, couples callers, breaks parallel tests | Constructor/DI injection with explicit lifecycle |
| "Create `Strategy` + `Factory` + `Registry` upfront" | Adds files/indirection for 1–2 fixed branches | Plain function or `switch` until a 3rd independent variant arrives |
| "Put an interface in front of every class" | Single-implementation noise with zero substitution need | Add interfaces only at real boundaries (I/O, clock, external SDK) |
| "Extend base class to reuse helper logic" | Rigid hierarchy; fragile base class problem | Compose focused helper objects |
| "Fire an in-process event/Observer for everything" | Hides control flow and complicates error handling/tracing | Direct function call unless >=2 independent subscribers exist |
| "Wrap every SDK in Adapter + Facade + Repository" | Pass-through layers duplicating types and boilerplate | Wrap only where domain language or vendor lock-in matters |

## Variation Axis → Minimal Pattern

| Observed Variation Today | Category | Minimal Pattern | Avoid When |
| :--- | :--- | :--- | :--- |
| Multiple ways to assemble a complex object with many optional invariants (e.g., `OrderProcessing` request) | Creational | `Builder` / Named Factory Function | <=3 simple parameters (use constructor/options object) |
| Selecting concrete implementation by config/input across 3+ variants (e.g., `NotificationDispatch` channels) | Creational | `Factory Method` / Map Lookup | Only 1–2 static implementations |
| External SDK/legacy API mismatches your domain contract | Structural | `Adapter` | Internal types you already control |
| Layering optional cross-cutting behaviors (retry, cache, logging) without subclass explosion | Structural | `Decorator` | Fixed single behavior (inline function wrapper is simpler) |
| Simplifying a genuinely noisy multi-subsystem API | Structural | `Facade` | Thin 1:1 wrapper over a single class |
| Swapping an algorithm/policy at runtime across 3+ rules (e.g., `InventoryReservation` allocation policy) | Behavioral | `Strategy` | Static branch unlikely to grow |
| Entity transitions follow strict lifecycle rules with duplicated status checks | Behavioral | `State` | Simple 2-state boolean/enum |
| Multiple independent reactions to a completed domain action | Behavioral | `Observer` / Domain Event | Single synchronous consumer |
| Request passes through optional ordered checks/filters | Behavioral | `Chain of Responsibility` / Middleware | Fixed 2-step validation |
