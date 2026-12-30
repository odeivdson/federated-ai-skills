import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { scanIacContent } from "./check-iac.mjs";

describe("check-iac", () => {
  it("flags root user, :latest tag, and plaintext secret in Dockerfile", () => {
    const df = [
      "FROM node:latest",
      "ENV API_KEY=supersecretvalue",
      "CMD [\"node\", \"index.js\"]",
    ].join("\n");
    const rules = new Set(scanIacContent(df, "Dockerfile").map((f) => f.rule));
    assert.ok(rules.has("dockerfile-no-nonroot-user"));
    assert.ok(rules.has("dockerfile-latest-tag"));
    assert.ok(rules.has("dockerfile-plaintext-secret"));
  });

  it("flags privileged mode, missing limits, and missing probes in K8s Deployment", () => {
    const yaml = [
      "kind: Deployment",
      "spec:",
      "  template:",
      "    spec:",
      "      containers:",
      "        - name: app",
      "          image: org/app:latest",
      "          securityContext:",
      "            privileged: true",
    ].join("\n");
    const rules = new Set(scanIacContent(yaml, "deploy.yaml").map((f) => f.rule));
    assert.ok(rules.has("k8s-privileged"));
    assert.ok(rules.has("image-latest-tag"));
    assert.ok(rules.has("k8s-missing-limits"));
    assert.ok(rules.has("k8s-missing-probes"));
  });

  it("flags 0.0.0.0/0 CIDR and encrypted = false in Terraform", () => {
    const tf = [
      'cidr_blocks = ["0.0.0.0/0"]',
      "encrypted = false",
    ].join("\n");
    const rules = new Set(scanIacContent(tf, "main.tf").map((f) => f.rule));
    assert.ok(rules.has("tf-open-cidr"));
    assert.ok(rules.has("tf-unencrypted"));
  });
});
