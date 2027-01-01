# Script JSON Output Contract

To keep deterministic helper scripts predictable for agents, CI pipelines, and editors, new and updated scripts emitting `--json` follow this lightweight envelope:

```json
{
  "ok": true,
  "warnings": [],
  "errors": [],
  "durationMs": 12,
  "exitCode": 0
}
```

| Field | Type | Required | Description |
| :--- | :--- | :---: | :--- |
| `ok` | `boolean` | Yes | `true` when zero blocking errors occurred. |
| `warnings` | `string[]` | Yes | Non-blocking advisories or drift notices. |
| `errors` | `string[]` | Yes | Blocking failures formatted with remediation context when possible. |
| `durationMs` | `number` | Yes | Wall-clock runtime in milliseconds. |
| `exitCode` | `number` | Yes | Mirrors the process exit code (`0` pass, non-zero fail). |

Scripts may attach domain-specific fields (for example `broken`, `results`, `synced`, `missingEnvVars`) alongside these five base keys.

## Opt-In Local Stats

No script sends telemetry over the network. When users want local usage visibility across sessions, set `FEDERATED_STATS=1` to keep hook/script summary counters strictly on disk under the local state directory inspected by `node scripts/doctor.mjs --insights`.
