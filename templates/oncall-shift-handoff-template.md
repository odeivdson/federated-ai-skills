# On-Call Shift Handoff: `<PROJECT_NAME>`

> **Language:** Write the filled handoff in the **developer's language**.  
> **Output Path (when saving a shareable file):** Generate via `node scripts/artifact-path.mjs oncall-shift-handoff.md --mkdir` (or `~/.agents/scripts/artifact-path.mjs`) so ephemeral handoffs stay outside target Git repos and IDE-internal artifact/brain directories.

| Field | Value |
| :--- | :--- |
| **Service / Squad** | `<PROJECT_NAME>` |
| **Shift Window (UTC)** | `<YYYY-MM-DD HH:MM -> YYYY-MM-DD HH:MM>` |
| **Shift Status** | `GREEN` / `ELEVATED` / `INCIDENT_ACTIVE` |
| **Outgoing -> Incoming** | `<Outgoing> -> <Incoming>` |
| **Assumed Defaults** | `<Optional context defaults applied, or "None">` |

---

## 1. Active Incidents & Alerts

| Source (`Dynatrace` / `Grafana` / `Pager` / `Notes`) | Alert / Incident | Status | Owner / Runbook |
| :--- | :--- | :--- | :--- |
| `<Source>` | `<ID & summary, or "None observed">` | `<Open / Ack / Mitigated / UNVERIFIED (not checked)>` | `<Link>` |

## 2. Recent Deploys, Rollbacks & GMUDs

| Service / Component | Version / Change | Window (UTC) | Observed Post-Deploy Health |
| :--- | :--- | :--- | :--- |
| `<Component>` | `<Version / GMUD ID>` | `<Time>` | `<Healthy / Degraded / UNVERIFIED (not checked)>` |

## 3. Queues, DLQs & Consumer Lag

| Broker / Topic / Queue | Observed State | Trend | Action Needed |
| :--- | :--- | :--- | :--- |
| `<Topic / Queue>` | `<Count / lag / UNVERIFIED (not checked)>` | `<Stable / Rising / Draining>` | `<Action or "Monitor">` |

## 4. Watch Items & Explicit Next Actions

- [ ] `<Immediate follow-up for incoming engineer, with runbook link>`

## 5. Unqueried / `UNVERIFIED` Sources

- `<List every telemetry, ticketing, or broker source not checked during this handoff>`
