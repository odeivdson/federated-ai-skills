# STRIDE & Trust-Boundary Threat Modeling Checklist

Load this reference when designing or reviewing sensitive flows under `security-threat-model`.

| STRIDE Category | Key Questions Across Trust Boundaries | Typical Mitigations |
| :--- | :--- | :--- |
| **Spoofing** | Can callers forge identity, JWT, webhook signature, or service-to-service origin? | Short-lived OAuth2/OIDC tokens, mTLS, HMAC webhook verification with constant-time compare |
| **Tampering** | Can payloads, prices, IDs, or state transitions be modified in transit or by client input? | Server-side authoritative calculation, schema validation, signed tokens, TLS |
| **Repudiation** | Can critical mutations happen without an auditable trail? | Append-only audit events with actor ID, action, timestamp (UTC), and `correlationId` (zero raw PII/secrets) |
| **Information Disclosure** | Can responses, logs, errors, or IDOR expose another user's/tenant's data or secrets? | Object-level authz checks (BOLA/IDOR), tenant isolation, sanitized error payloads, log redaction |
| **Denial of Service** | Can unbounded payloads, regexes, queries, or fan-out exhaust CPU/memory/DB? | Payload size limits, rate limiting, pagination, bounded timeouts, backpressure |
| **Elevation of Privilege** | Can a low-privilege user invoke admin routes, mass-assign `role`, or abuse wildcard IAM? | Default-deny authz, explicit DTO allowlists (no mass assignment), least-privilege IAM |
