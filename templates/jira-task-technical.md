# Jira Subtask Template — Technical Implementation

- **Parent Story:** `<PROJ-123>`
- **Subtask Type:** Technical Task
- **Story Points:** `<N>` *(sum across subtasks should match parent Story Points)*

## Technical Scope

- **Target Module / Repo:** `<service-name>`
- **Implementation Details:** `<Endpoint, consumer handler, outbox/idempotency, or migration>`

## Technical Checklist

- [ ] Contract schema verified (`contracts/`)
- [ ] Domain validation and named errors implemented
- [ ] Structured logs + `correlationId` added
- [ ] Unit & edge-case tests passing without slow-test anti-patterns (`Task.Delay`/`Thread.Sleep`/`DisableParallelization`)
- [ ] `README.md` / `service-memory.md` updated if boundaries changed
