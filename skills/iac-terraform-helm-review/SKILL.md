---
name: iac-terraform-helm-review
version: 1.1.1
status: stable
layer: public-core
compatible_with:
  - standalone
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_STACK
      description: Infrastructure tooling (Dockerfile, Kubernetes, Helm, Terraform/Bicep)
    - key: POL_SECURITY_CHECKLIST
      description: Least-privilege IAM, network, and container hardening rules
  optional:
    - key: CTX_INSTRUCTIONS_FILE
      default: "AGENTS.md"
    - key: CMD_LINT
      default: "Run IaC/container lint or validate command if configured"
---

# IaC, Container & Helm Review

Review Dockerfiles, Kubernetes manifests, Helm charts, and Terraform/Bicep changes for least-privilege security, reliability, and safe rollouts.

## Context Resolution Protocol

1. Read `{{CTX_INSTRUCTIONS_FILE}}` and `{{POL_SECURITY_CHECKLIST}}`.
2. Apply `default` values for missing `optional` placeholders and list assumed defaults.
3. Halt and ask the user **only** if `{{PROJECT_STACK}}` or `{{POL_SECURITY_CHECKLIST}}` cannot be resolved.
4. **Never** invent cloud account IDs, cluster topologies, or IAM policies not present in the repository.

## Execution Steps

1. **Container & Supply-Chain Hardening:**
   - Run `node ~/.agents/scripts/check-iac.mjs [dir-or-file] --summary` (preferring repo `scripts/check-iac.mjs`) first to deterministically scan Dockerfiles, K8s/Helm YAML, and Terraform `.tf` files for root execution, `:latest` tags, `privileged: true`, plaintext secrets, missing limits/probes, and open `0.0.0.0/0` CIDRs.
   - Flag `:latest` image tags, root `USER`, leaked build-time secrets in `ARG`/`ENV`, and missing multi-stage builds.
2. **Kubernetes & Helm Reliability:**
   - Verify `readinessProbe`/`livenessProbe`, `resources.requests`/`limits`, `PodDisruptionBudget`, and graceful shutdown (`terminationGracePeriodSeconds` / `preStop`).
3. **IAM & Network Least Privilege (`{{POL_SECURITY_CHECKLIST}}`):**
   - Reject wildcard IAM (`*`), public exposure of internal services, unencrypted storage, and missing secret-manager references.
4. **Validation:**
   - Run `{{CMD_LINT}}` (e.g., `helm lint`, `terraform validate`, `hadolint`) if available and report observed output.
   - Load `references/k8s-helm-security-baseline.md` for container hardening, probes, PDB, and least-privilege IAM checks.

## Anti-Bias & Evidence Gate

- Load `critical-evidence-gate` when claiming findings, root causes, risks, or *As-Is* behavior: cite `file:line` (`PROVEN`), label inferences (`OBSERVED_INFERENCE`), and mark uninspected assumptions or missing runtime/config data as `UNVERIFIED`.
