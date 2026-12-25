# Kubernetes, Helm & Container Security Baseline

Load this reference when reviewing Dockerfiles, Kubernetes manifests, Helm charts, or Terraform under `iac-terraform-helm-review`.

## 1. Container & Pod Hardening
- Pin explicit base image tags/digests (never `:latest`); use minimal multi-stage images.
- Run as **non-root** (`runAsNonRoot: true`, `runAsUser`), `allowPrivilegeEscalation: false`, drop `ALL` capabilities, `readOnlyRootFilesystem: true` when feasible, and `seccompProfile: RuntimeDefault`.
- Never embed secrets in `Dockerfile`, `ENV`, `values.yaml`, or `ConfigMap` — use secret managers / external secrets.

## 2. Availability & Rollout Safety
- Set explicit CPU/memory **requests and limits** (avoid unbounded memory OOM kills and noisy-neighbor throttling).
- Define `readinessProbe`, `livenessProbe`, and `startupProbe` (do not tie liveness to flaky downstream dependencies).
- Include `PodDisruptionBudget` (`minAvailable` / `maxUnavailable`), `terminationGracePeriodSeconds`, and `preStop` hook for zero-downtime drains.
- Scope IAM/RBAC roles to least privilege (no wildcard `*` actions or resources).
