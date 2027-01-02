import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  estimateSkillTokenBudgets,
  parseFrontmatter,
  validateArtifacts,
  validateCatalog,
  validateDocsAndLinks,
  validateSanitization,
  validateSingleFileSanitization,
} from "./validate-repo.mjs";

const OFFICIAL_KEYS = new Set(["BROKER_TYPE", "OBSERVABILITY_TOOL", "ISSUE_TRACKER"]);
const VALID_STATUSES = new Set(["draft", "stable", "deprecated"]);

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "validate-repo-test-"));
}

function writeFile(root, relPath, content) {
  const full = path.join(root, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, "utf8");
}

function validSkillContent(extraBody = "") {
  return `---
name: sample-skill
version: "1.0.0"
status: stable
layer: core
compatible_with:
  - antigravity
  - copilot
context_contract:
  required:
    - key: BROKER_TYPE
      description: Messaging broker
  optional: []
---

# Sample Skill

Uses {{BROKER_TYPE}} safely.
${extraBody}
`;
}

function validAgentContent() {
  return `---
name: sample-agent
version: "1.0.0"
status: stable
layer: core
compatible_with:
  - antigravity
  - copilot
context_contract:
  required: []
  optional: []
---

# Sample Agent

Coordinates test tasks.
`;
}

describe("parseFrontmatter", () => {
  it("extracts frontmatter fields and context_contract keys", () => {
    const { fm, body } = parseFrontmatter(validSkillContent());
    assert.equal(fm.name, "sample-skill");
    assert.equal(fm.status, "stable");
    assert.equal(fm.context_contract.required.length, 1);
    assert.equal(fm.context_contract.required[0].key, "BROKER_TYPE");
    assert.ok(body.includes("Uses {{BROKER_TYPE}} safely."));
  });

  it("throws when frontmatter delimiters are missing", () => {
    assert.throws(() => parseFrontmatter("# No frontmatter"), /frontmatter/i);
  });
});

describe("validateArtifacts", () => {
  it("passes on valid skill and agent artifacts", () => {
    const tmp = makeTempDir();
    try {
      writeFile(tmp, "skills/sample-skill/SKILL.md", validSkillContent());
      writeFile(tmp, "agents/sample-agent.md", validAgentContent());

      const { errors, discovered } = validateArtifacts(
        OFFICIAL_KEYS,
        VALID_STATUSES,
        "core",
        tmp
      );
      assert.deepEqual(errors, []);
      assert.equal(Object.keys(discovered).length, 2);
      assert.ok("skills/sample-skill/SKILL.md" in discovered);
      assert.ok("agents/sample-agent.md" in discovered);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("fails on unofficial or undeclared placeholders", () => {
    const tmp = makeTempDir();
    try {
      writeFile(
        tmp,
        "skills/sample-skill/SKILL.md",
        validSkillContent("Also uses {{UNOFFICIAL_KEY}} and {{OBSERVABILITY_TOOL}}.")
      );

      const { errors } = validateArtifacts(OFFICIAL_KEYS, VALID_STATUSES, "core", tmp);
      assert.ok(errors.some((e) => e.includes("UNOFFICIAL_KEY")));
      assert.ok(errors.some((e) => e.includes("OBSERVABILITY_TOOL")));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("fails on duplicate context_contract keys", () => {
    const tmp = makeTempDir();
    try {
      const dupSkill = `---
name: dup-skill
description: Duplicate key test
version: "1.0.0"
status: stable
layer: core
domain: testing
compatible_with:
  - antigravity
tags: [test]
mcp_dependencies: []
context_contract:
  required:
    - key: BROKER_TYPE
      description: First
  optional:
    - key: BROKER_TYPE
      description: Duplicate
---

# Dup Skill
Uses {{BROKER_TYPE}}.
`;
      writeFile(tmp, "skills/dup-skill/SKILL.md", dupSkill);
      const { errors } = validateArtifacts(OFFICIAL_KEYS, VALID_STATUSES, "core", tmp);
      assert.ok(errors.some((e) => e.toLowerCase().includes("duplicate")));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("validateDocsAndLinks", () => {
  it("flags missing catalog references in README and broken relative links", () => {
    const tmp = makeTempDir();
    try {
      writeFile(tmp, "README.md", "# Docs\nSee [missing](docs/missing.md)\n");
      writeFile(
        tmp,
        "catalog.json",
        JSON.stringify({
          catalogVersion: "1.0.0",
          skills: [{ name: "sample-skill", path: "skills/sample-skill/SKILL.md" }],
          agents: [],
        }),
      );
      const errors = validateDocsAndLinks(tmp, path.join(tmp, "catalog.json"));
      assert.ok(errors.some((e) => e.includes("README.md is missing reference to skills entry 'sample-skill'")));
      assert.ok(errors.some((e) => e.includes("Broken relative link in README.md:2 -> docs/missing.md")));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("validateCatalog", () => {
  it("reports mismatch when catalog.json is out of sync", () => {
    const tmp = makeTempDir();
    try {
      const catalogPath = path.join(tmp, "catalog.json");
      fs.writeFileSync(
        catalogPath,
        JSON.stringify({
          skills: [{ name: "other-skill", path: "skills/other-skill/SKILL.md", version: "1.0.0", status: "stable" }],
          agents: [],
        }),
        "utf8"
      );

      const discovered = {
        "skills/sample-skill/SKILL.md": { kind: "skill", name: "sample-skill", version: "1.0.0", status: "stable" },
      };

      const errors = validateCatalog(discovered, catalogPath);
      assert.ok(errors.length > 0);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("rejects unknown frontmatter properties and missing catalogVersion/summary", () => {
    const tmp = makeTempDir();
    try {
      const badSkill = validSkillContent().replace("version: \"1.0.0\"", "version: \"1.0.0\"\nextra_unknown: true");
      writeFile(tmp, "skills/sample-skill/SKILL.md", badSkill);
      const { errors } = validateArtifacts(OFFICIAL_KEYS, VALID_STATUSES, "core", tmp);
      assert.ok(errors.some((e) => e.includes("unknown frontmatter property 'extra_unknown'")));

      const catalogPath = path.join(tmp, "catalog.json");
      fs.writeFileSync(
        catalogPath,
        JSON.stringify({
          catalogVersion: "bad",
          skills: [{ name: "sample-skill", path: "skills/sample-skill/SKILL.md", version: "1.0.0", status: "stable", summary: "ok" }],
          agents: [],
        }),
        "utf8",
      );
      const catErrors = validateCatalog(
        { "skills/sample-skill/SKILL.md": { kind: "skill", name: "sample-skill", version: "1.0.0", status: "stable" } },
        catalogPath,
      );
      assert.ok(catErrors.some((e) => e.includes("invalid catalogVersion")));
      assert.ok(catErrors.some((e) => e.includes("missing valid summary")));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("validateDocsAndLinks", () => {
  it("flags missing catalog references in README and broken relative links", () => {
    const tmp = makeTempDir();
    try {
      writeFile(tmp, "README.md", "# Docs\nSee [missing](docs/missing.md)\n");
      writeFile(
        tmp,
        "catalog.json",
        JSON.stringify({
          catalogVersion: "1.0.0",
          skills: [{ name: "sample-skill", path: "skills/sample-skill/SKILL.md" }],
          agents: [],
        }),
      );
      const errors = validateDocsAndLinks(tmp, path.join(tmp, "catalog.json"));
      assert.ok(errors.some((e) => e.includes("README.md is missing reference to skills entry 'sample-skill'")));
      assert.ok(errors.some((e) => e.includes("Broken relative link in README.md:2 -> docs/missing.md")));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("validateSanitization", () => {
  it("detects leaked local paths and custom FORBIDDEN_TERMS_REGEX", () => {
    const tmp = makeTempDir();
    const prevRegex = process.env.FORBIDDEN_TERMS_REGEX;
    try {
      const fakeWindowsPath = "C:" + "\\Users\\dev\\secret-repo";
      writeFile(tmp, "README.md", `Path: ${fakeWindowsPath}\nTerm: acme-secret-corp\n`);

      process.env.FORBIDDEN_TERMS_REGEX = "acme-secret-corp";
      const errors = validateSanitization(tmp);
      assert.ok(errors.some((e) => e.includes("README.md")));
      assert.ok(errors.some((e) => e.includes("FORBIDDEN_TERMS_REGEX match")));
    } finally {
      if (prevRegex === undefined) {
        delete process.env.FORBIDDEN_TERMS_REGEX;
      } else {
        process.env.FORBIDDEN_TERMS_REGEX = prevRegex;
      }
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("validateDocsAndLinks", () => {
  it("flags missing catalog references in README and broken relative links", () => {
    const tmp = makeTempDir();
    try {
      writeFile(tmp, "README.md", "# Docs\nSee [missing](docs/missing.md)\n");
      writeFile(
        tmp,
        "catalog.json",
        JSON.stringify({
          catalogVersion: "1.0.0",
          skills: [{ name: "sample-skill", path: "skills/sample-skill/SKILL.md" }],
          agents: [],
        }),
      );
      const errors = validateDocsAndLinks(tmp, path.join(tmp, "catalog.json"));
      assert.ok(errors.some((e) => e.includes("README.md is missing reference to skills entry 'sample-skill'")));
      assert.ok(errors.some((e) => e.includes("Broken relative link in README.md:2 -> docs/missing.md")));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("flags broken relative links inside skills, references, agents, and docs", () => {
    const tmp = makeTempDir();
    try {
      writeFile(tmp, "README.md", "# Docs\n");
      writeFile(
        tmp,
        "catalog.json",
        JSON.stringify({ catalogVersion: "1.0.0", skills: [], agents: [] }),
      );
      writeFile(tmp, "skills/sample-skill/SKILL.md", validSkillContent("See [ref](references/missing.md)\n"));
      writeFile(tmp, "skills/sample-skill/references/guide.md", "See [other](../missing-other.md)\n");
      writeFile(tmp, "agents/sample-agent.md", `${validAgentContent()}\nSee [doc](../docs/missing-agent-doc.md)\n`);
      writeFile(tmp, "docs/overview.md", "See [valid](../README.md) and [broken](missing-doc.md)\n");

      const errors = validateDocsAndLinks(tmp, path.join(tmp, "catalog.json"));
      assert.ok(errors.some((e) => e.includes("Broken relative link in skills/sample-skill/SKILL.md:") && e.includes("references/missing.md")));
      assert.ok(errors.some((e) => e.includes("Broken relative link in skills/sample-skill/references/guide.md:") && e.includes("../missing-other.md")));
      assert.ok(errors.some((e) => e.includes("Broken relative link in agents/sample-agent.md:") && e.includes("../docs/missing-agent-doc.md")));
      assert.ok(errors.some((e) => e.includes("Broken relative link in docs/overview.md:") && e.includes("missing-doc.md")));
      assert.ok(!errors.some((e) => e.includes("../README.md")));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("estimateSkillTokenBudgets", () => {
  it("computes total frontmatter baseline and warns only when thresholds are exceeded", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fais-tok-"));
    try {
      writeFile(tmp, "skills/lean/SKILL.md", "---\nname: lean\ndescription: Short.\n---\n# Body\nOK.\n");
      writeFile(
        tmp,
        "skills/heavy/SKILL.md",
        `---\nname: heavy\ndescription: ${"word ".repeat(60)}\n---\n# Body\n${"text ".repeat(200)}\n`,
      );
      const res = estimateSkillTokenBudgets(tmp, { maxFrontmatterTokens: 40, maxBodyTokens: 100 });
      assert.equal(res.skillCount, 2);
      assert.ok(res.totalFrontmatterTokens > 40);
      assert.equal(res.warnings.length, 2);
      assert.ok(res.warnings.some((w) => w.includes("skills/heavy/SKILL.md frontmatter")));
      assert.ok(res.warnings.some((w) => w.includes("skills/heavy/SKILL.md body")));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("validateSingleFileSanitization", () => {
  it("passes clean disposable HTML and flags leaked local path or forbidden term", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fais-html-scan-"));
    const prev = process.env.FORBIDDEN_TERMS_REGEX;
    try {
      const leakedPath = ["/", "Users", "/alice/secret"].join("");
      const leakedTerm = ["ACME", "INTERNAL", "TOKEN"].join("_");
      process.env.FORBIDDEN_TERMS_REGEX = leakedTerm;
      const cleanHtml = path.join(tmp, "clean.html");
      const dirtyHtml = path.join(tmp, "dirty.html");
      fs.writeFileSync(cleanHtml, "<html><body><h1>PR Walkthrough</h1></body></html>\n", "utf8");
      fs.writeFileSync(dirtyHtml, `<html><body>path=${leakedPath} ${leakedTerm}</body></html>\n`, "utf8");

      assert.deepEqual(validateSingleFileSanitization(cleanHtml), []);
      const findings = validateSingleFileSanitization(dirtyHtml);
      assert.ok(findings.length >= 2, `expected >= 2 findings, got ${findings.join("; ")}`);
    } finally {
      if (prev === undefined) delete process.env.FORBIDDEN_TERMS_REGEX;
      else process.env.FORBIDDEN_TERMS_REGEX = prev;
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("validateCatalog compatibility tags", () => {
  it("accepts valid optional compatibility tags and rejects unknown runtime names", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fais-compat-"));
    try {
      const catPath = path.join(tmp, "catalog.json");
      const discovered = {
        "skills/demo/SKILL.md": { kind: "skill", name: "demo", version: "1.0.0", status: "stable" },
      };
      fs.writeFileSync(
        catPath,
        JSON.stringify({
          catalogVersion: "2.3.0",
          skills: [{ name: "demo", path: "skills/demo/SKILL.md", version: "1.0.0", status: "stable", summary: "Demo skill summary.", compatibility: ["claude", "copilot", "generic"] }],
          agents: [],
          mcps: [],
        }),
        "utf8",
      );
      assert.deepEqual(validateCatalog(discovered, catPath), []);

      fs.writeFileSync(
        catPath,
        JSON.stringify({
          catalogVersion: "2.3.0",
          skills: [{ name: "demo", path: "skills/demo/SKILL.md", version: "1.0.0", status: "stable", summary: "Demo skill summary.", compatibility: ["unknown-cli"] }],
          agents: [],
          mcps: [],
        }),
        "utf8",
      );
      assert.ok(validateCatalog(discovered, catPath).some((e) => e.includes("invalid compatibility tags")));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

