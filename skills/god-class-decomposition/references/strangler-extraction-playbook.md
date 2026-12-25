# Strangler Extraction Playbook (God Classes & Patchwork Services)

Load this reference when decomposing oversized files (>~500–2,000+ lines) or legacy modules under `god-class-decomposition`.

## 1. Characterization Safety Net (Before Moving Any Line)
- Capture observed behavior of public entry points as **characterization tests** (including weird legacy edge cases, null returns, and error codes).
- Keep the original class signature and DI registration intact; expose a thin delegating facade so callers do not need coordinated changes.
- Verify green baseline with `build` + `test` before the first extraction.

## 2. Seam Selection Order (Lowest Risk First)
1. **Pure calculations & validators:** zero I/O, easiest to isolate and test thoroughly.
2. **Mappers & serializers:** explicit DTO/event conversion with round-trip contract tests.
3. **Outbound I/O adapters:** HTTP clients, DB queries, message publishers (isolate behind clear boundary only where needed).
4. **Orchestration workflow:** keep coordination explicit and readable; delete dead branches only once covered and verified.

## 3. Anti-Patterns to Reject During Decomposition
- **Big-bang rewrites** mixing extraction with new features or behavioral changes.
- **Circular dependencies** between extracted collaborators and the original facade.
- **Anemic naming / dumping grounds:** avoid `*Helper`, `*Utils`, `*Manager`, or `*Common` classes; name after the domain responsibility (e.g., `OrderPricingCalculator`, `InventoryReservationWriter`).
- **Premature interfaces:** extract concrete cohesive classes first; introduce interfaces only for real variation axes or I/O test seams.

## 4. Commit-per-Extraction Gate
- Extract **one** cohesive collaborator -> run build & tests -> verify zero behavior change -> commit atomically before starting the next seam.
