# Benchmarks & Observed Efficiency

This document records measured, reproducible observations from the `federated-ai-skills` harness rather than synthetic marketing claims.

## Local Script Speed (Linux, Node 22)

Measured directly against this repository:

| Command | Typical Runtime | Scope |
| :--- | :---: | :--- |
| `node scripts/check-drift.mjs` | `~2 ms` | Version parity, catalog duplicates/paths, MCP profile alignment |
| `node scripts/check-links.mjs` | `~13 ms` | 152 Markdown files checked for broken relative links |
| `node scripts/run-evals.mjs --fixtures examples/evals/fixtures` | `~10 ms` | 29 golden evals / 117 acceptance criteria / 29 offline fixtures |
| `node scripts/lint-repo.mjs` | `< 1 s` | 100 `.mjs` files (55 production + tests) + `mcps/` workspace checks |

## Windows Shell Cold Start (Field Observation)

| Invocation | Observed Time | Notes |
| :--- | :---: | :--- |
| Direct `node` invocation | `~377–486 ms` | Recommended wherever host allows direct `node` execution |
| `pwsh` wrapper cold start | `~2.4–2.9 s` | Antivirus/EDR scanning amplifies PowerShell startup overhead |

> Use `FEDERATED_HOOK_MODE=fast` on restricted Windows disks to skip non-critical `PostToolUse` hygiene/large-read checks and keep feedback responsive.

## Context & Prompt Slimming

| Artifact | Before | After | Reduction |
| :--- | :---: | :---: | :---: |
| `agents/engineering-orchestrator.md` | `32,278 B` | `24,313 B` | `-24.7%` (conditional rules moved to `docs/orchestrator-guardrails.md`) |
| `skills/camunda-bpmn-authority/SKILL.md` | `13,375 B` | `7,007 B` | `-47.6%` |
| `agents/pr-reviewer.md` | `12,551 B` | `6,171 B` | `-50.8%` |
| Root `README.md` | `237 lines` | `93 lines` | `-60.8%` (indexes extracted to `skills/README.md` & `scripts/README.md`) |

## Why 1 Agent + Deterministic Scripts Outperforms Multi-Agent Swarms

In real day-to-day IDE testing, adding more parallel subagents frequently increases tail latency and makes the session feel frozen because of silent waiting and repeated context duplication. Keeping **one focused agent backed by fast, zero-dependency `.mjs` scripts** gives deterministic answers in milliseconds with far lower token consumption.
