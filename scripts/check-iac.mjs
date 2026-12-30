#!/usr/bin/env node
/**
 * Zero-dependency IaC / container security & reliability scanner.
 *
 * Scans Dockerfiles, Kubernetes/Helm YAML, docker-compose YAML, and Terraform (.tf) files
 * for root execution, :latest tags, privileged containers, missing limits/probes, plaintext secrets,
 * and overly permissive 0.0.0.0/0 ingress rules.
 *
 * Usage:
 *   node scripts/check-iac.mjs [dir-or-file...] [--json] [--summary]
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const IGNORE_DIRS = new Set(["node_modules", ".git", "bin", "obj", "dist", "coverage", ".terraform"]);

function isIacFile(filePath) {
  const base = basename(filePath).toLowerCase();
  const ext = extname(filePath).toLowerCase();
  return base === "dockerfile" || base.startsWith("dockerfile.") || ext === ".tf" || ext === ".yaml" || ext === ".yml";
}

export function scanIacContent(content, filePath) {
  const findings = [];
  const base = basename(filePath).toLowerCase();
  const ext = extname(filePath).toLowerCase();
  const lines = String(content || "").split(/\r?\n/);

  const add = (severity, rule, line, message) => {
    findings.push({ file: filePath, line: line || 1, severity, rule, message });
  };

  if (base === "dockerfile" || base.startsWith("dockerfile.")) {
    if (!/^\s*USER\s+(?!root\b)\S+/im.test(content)) {
      add("MEDIUM", "dockerfile-no-nonroot-user", 1, "Dockerfile has no non-root USER instruction.");
    }
    lines.forEach((line, idx) => {
      if (/^\s*FROM\s+\S+:latest\b/i.test(line)) {
        add("MEDIUM", "dockerfile-latest-tag", idx + 1, "Base image uses mutable :latest tag.");
      }
      if (/^\s*ENV\s+\S*(?:PASSWORD|SECRET|TOKEN|API_KEY)\s*[=\s]+\S+/i.test(line) && !/\$\{?/.test(line)) {
        add("HIGH", "dockerfile-plaintext-secret", idx + 1, "Potential plaintext secret in ENV instruction.");
      }
    });
    return findings;
  }

  if (ext === ".tf") {
    lines.forEach((line, idx) => {
      if (/0\.0\.0\.0\/0/.test(line) && /cidr/i.test(line)) {
        add("HIGH", "tf-open-cidr", idx + 1, "Open CIDR 0.0.0.0/0 detected — restrict ingress/egress scope.");
      }
      if (/encrypted\s*=\s*false/i.test(line)) {
        add("HIGH", "tf-unencrypted", idx + 1, "Resource explicitly disables encryption (encrypted = false).");
      }
    });
    return findings;
  }

  if (ext === ".yaml" || ext === ".yml") {
    const isK8sWorkload = /kind:\s*(?:Deployment|StatefulSet|DaemonSet|Job|CronJob)/i.test(content);
    if (/privileged:\s*true/i.test(content)) {
      const ln = lines.findIndex((l) => /privileged:\s*true/i.test(l)) + 1;
      add("HIGH", "k8s-privileged", ln, "Container runs with privileged: true.");
    }
    if (/runAsUser:\s*0\b/.test(content)) {
      const ln = lines.findIndex((l) => /runAsUser:\s*0\b/.test(l)) + 1;
      add("MEDIUM", "k8s-run-as-root", ln, "Container runs as UID 0 (root).");
    }
    lines.forEach((line, idx) => {
      if (/image:\s*\S+:latest\b/i.test(line)) {
        add("MEDIUM", "image-latest-tag", idx + 1, "Container image uses mutable :latest tag.");
      }
    });
    if (isK8sWorkload) {
      if (!/\bresources:\s*/.test(content) || !/\blimits:\s*/.test(content)) {
        add("MEDIUM", "k8s-missing-limits", 1, "Workload manifest is missing resources.limits (reliability & FinOps risk).");
      }
      if (!/readinessProbe:/.test(content) || !/livenessProbe:/.test(content)) {
        add("LOW", "k8s-missing-probes", 1, "Workload manifest is missing readinessProbe or livenessProbe.");
      }
    }
  }

  return findings;
}

function collectFiles(target, out = []) {
  if (!existsSync(target)) return out;
  const st = statSync(target);
  if (st.isFile()) {
    if (isIacFile(target)) out.push(target);
    return out;
  }
  for (const entry of readdirSync(target, { withFileTypes: true })) {
    if (IGNORE_DIRS.has(entry.name)) continue;
    const full = join(target, entry.name);
    if (entry.isDirectory()) collectFiles(full, out);
    else if (isIacFile(full)) out.push(full);
  }
  return out;
}

export function checkIac(targets) {
  const files = [];
  for (const t of targets) collectFiles(resolve(t), files);
  const findings = [];
  for (const f of files) findings.push(...scanIacContent(readFileSync(f, "utf8"), f));
  const highCount = findings.filter((f) => f.severity === "HIGH").length;
  const mediumCount = findings.filter((f) => f.severity === "MEDIUM").length;
  return {
    ok: highCount === 0,
    filesScanned: files.length,
    highCount,
    mediumCount,
    findings,
  };
}

function formatSummary(res) {
  const lines = [
    `# IaC & Container Hygiene Check — ${res.ok ? "PASS" : "REVIEW REQUIRED"}`,
    `- **Files scanned:** ${res.filesScanned} | **HIGH:** ${res.highCount} | **MEDIUM:** ${res.mediumCount}`,
  ];
  if (res.findings.length === 0) {
    lines.push("- No IaC hazards detected.");
    return lines.join("\n");
  }
  lines.push("", "| Severity | Rule | Location | Message |", "| :--- | :--- | :--- | :--- |");
  for (const f of res.findings.slice(0, 60)) {
    lines.push(`| ${f.severity} | \`${f.rule}\` | \`${f.file}:${f.line}\` | ${f.message} |`);
  }
  return lines.join("\n");
}

function main(argv = process.argv.slice(2)) {
  const asJson = argv.includes("--json");
  const targets = argv.filter((a) => !a.startsWith("--"));
  const res = checkIac(targets.length > 0 ? targets : ["."]);
  console.log(asJson ? JSON.stringify(res, null, 2) : formatSummary(res));
  process.exit(res.ok ? 0 : 1);
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  const self = resolve(fileURLToPath(import.meta.url));
  const arg = resolve(process.argv[1]);
  return process.platform === "win32" ? self.toLowerCase() === arg.toLowerCase() : self === arg;
})();
if (isMain) main();
