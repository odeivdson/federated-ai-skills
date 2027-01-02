# XML-Safe Editing, Validation & Hygiene Reference

Load this reference when **modifying**, **validating**, **formatting**, or **linting** `*.bpmn`, `*.dmn`, `*.form`, or connector template XML files. Covers gaps #1, #2, #11, #22, #24, #25, and #27.

## 1. Safe XML Editing (No Blind Full-File Rewrites)
- **Never rewrite large `*.bpmn` / `*.dmn` files wholesale via LLM text generation** when only a few elements change — this silently drops `extensionElements`, custom attributes, or `BPMNDI` waypoints.
- Prefer **minimal targeted diffs** or a **deterministic XML/DOM script** that preserves untouched nodes, namespaces, and IDs verbatim.
- Preserve existing `bpmn:process id` and wait-state IDs (`User Task`, `Timer`, `Receive Task`, `Message Catch`) for any process already deployed to production.

## 2. Deterministic Validation Gate (CI & Local)
Run real tooling whenever installed in the target repository; otherwise explicitly report **`XML schema/CLI validation: UNVERIFIED (not run)`**:
- Built-in structural check (zero deps): `node scripts/check-bpmn.mjs <file.bpmn>` (or `~/.agents/scripts/check-bpmn.mjs` outside this repo; checks C7/C8 namespace mixing, duplicate IDs, orphan `sourceRef`/`targetRef`, orphan `BPMNDI` `bpmnElement` refs, and `exclusiveGateway` missing `default flow`).
- Syntax & well-formedness: XML parser (`xmllint --noout <file>` or Node/Python XML parser).
- BPMN/Camunda lint rules: `bpmnlint` (with squad ruleset, e.g., no missing default flow, valid IDs, no dead events).
- Model API / schema validation: `camunda-bpmn-model` (C7) or Zeebe/Camunda Modeler CLI validator (C8) against the **confirmed production engine version**.

## 3. Camunda Modeler Round-Trip Check
- After editing XML programmatically or via agent, note whether the file needs a **Modeler round-trip check** (open → verify visual layout/warnings → check `git diff` for unexpected namespace or `BPMNDI` churn) before merging.

## 4. Split Rule PRs vs. Layout (`BPMNDI`) PRs
- For non-trivial changes, recommend (or apply via atomic commits) separating **execution/rule changes** from **visual-only `BPMNDI` rearrangements** so human reviewers can verify runtime semantics cleanly.

## 5. Error Catalog, Element Templates & Dead-Code Checks
- **Centralized `bpmn:error` Codes:** Flag magic error code strings duplicated across XML, workers, and tests; recommend a single shared catalog/constant source.
- **Element / Connector Templates:** Verify referenced template IDs and versions exist in the squad catalog and contain **zero hardcoded URLs, tokens, or credentials**. Mark uninspected templates `UNVERIFIED (external template not inspected)`.
- **Diagram Dead Code:** Flag unused `Message` / `Signal` / `Error` declarations in `bpmn:definitions`, variables written and never read, and unreachable `Exclusive Gateway` branches.

## 6. Layout & Visual Alignment Standard (`BPMNDI`)
When auditing or delivering refactored XML, keep diagrams clean in Camunda Modeler:
1. **Horizontal main flow (left -> right)** with a constant `centerY` axis for the happy path.
2. **Geometric center alignment:** `y_event = centerY - 18` (`36×36px`), `y_gateway = centerY - 25` (`50×50px`), `y_task = centerY - 40` (`100×80px`).
3. **Boundary Events:** anchored on the bottom edge of their host task (`y_boundary = y_task + height_task - 18`), branching straight down before routing right.
4. **Expanded Sub-Processes:** preserve internal padding (`>=40px`) and keep entry/exit connectors orthogonal to the border.
5. **Alternative, error, and timer paths:** branch **below** the main flow (`70–100px` vertical separation between tracks).
6. **Horizontal spacing & Message Flows:** `60–80px` between main-flow shapes without overlapping labels or `Pool`/`Lane` borders; route `Message Flow` vertically between pools when possible.
7. **Orthogonal (`90°`) routing** on all `di:waypoint` edges connecting edge midpoints, with no diagonals or crossings over shapes.
