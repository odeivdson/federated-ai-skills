import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { validateJiraPlan } from "./jira-sync.mjs";
import {
  appendDeferredDebt,
  buildGitHubIssueDrafts,
  buildJiraFollowUpPlan,
  buildProviderIssuePreviews,
  filterAndGroupFollowUps,
  parseFollowUpItems,
} from "./spec-followup.mjs";

const SAMPLE_SPEC = `# Plan

### 6.1 Gaps & Technical Debt

- [x] **Fix Now:** \`src/orders/service.ts:12\` null check
- [ ] **Follow-up (out of scope):** \`src/orders/legacy.ts:40\` HIGH — extract pricing helper
- [ ] **Follow-up (out of scope):** \`src/orders/utils.ts:8\` MEDIUM — deduplicate currency formatting
- [ ] **Follow-up (out of scope):** \`src/docs/readme.md:1\` LOW — minor wording polish
- [ ] **Follow-up (out of scope):** \`<Larger hotspot/dep/duplication>\` *(Only recommend Jira/GitHub Issue cards...)*
`;

describe("spec-followup.mjs", () => {
  it("parses unchecked follow-up items and ignores Fix Now and template placeholders", () => {
    const items = parseFollowUpItems(SAMPLE_SPEC);
    assert.equal(items.length, 3);
    assert.equal(items[0].severity, "HIGH");
    assert.equal(items[0].module, "orders");
    assert.equal(items[2].severity, "LOW");
  });

  it("filters out LOW items by default and groups by module", () => {
    const items = parseFollowUpItems(SAMPLE_SPEC);
    const { eligible, skippedCount, groups } = filterAndGroupFollowUps(items);
    assert.equal(eligible.length, 2);
    assert.equal(skippedCount, 1);
    assert.deepEqual(Object.keys(groups), ["orders"]);
    assert.equal(groups.orders.length, 2);
  });

  it("builds a dry-run Jira plan that passes jira-sync validateJiraPlan and keeps labels in fields", () => {
    const items = parseFollowUpItems(SAMPLE_SPEC);
    const { groups } = filterAndGroupFollowUps(items);
    const plan = buildJiraFollowUpPlan({ parentKey: "PROJ-123", groups, specSource: "plan.md" });
    const validation = validateJiraPlan(plan);
    assert.equal(validation.ok, true);
    assert.equal(plan.subtasks.length, 1);
    assert.match(plan.subtasks[0].summary, /orders/);
    assert.deepEqual(plan.subtasks[0].fields.labels, ["tech-debt", "spec-followup"]);
    assert.equal("labels" in plan.subtasks[0], false);
  });

  it("avoids false severity from lowercase prose and normalizes Windows paths for module detection", () => {
    const md = [
      "- [ ] **Follow-up (out of scope):** `src\\orders\\parser.ts:12` refactor low-level helper to cut high latency",
      "- [ ] **Follow-up (out of scope):** `src\\billing\\calc.ts:5` severity: MEDIUM — deduplicate tax logic",
    ].join("\n");
    const items = parseFollowUpItems(md);
    assert.equal(items.length, 2);
    assert.equal(items[0].severity, "LOW");
    assert.equal(items[0].module, "orders");
    assert.equal(items[1].severity, "MEDIUM");
    assert.equal(items[1].module, "billing");
  });

  it("builds GitHub issue drafts grouped by module", () => {
    const items = parseFollowUpItems(SAMPLE_SPEC);
    const { groups } = filterAndGroupFollowUps(items);
    const drafts = buildGitHubIssueDrafts({ groups, specSource: "plan.md" });
    assert.equal(drafts.length, 1);
    assert.match(drafts[0].title, /chore\(orders\)/);
    assert.match(drafts[0].body, /HIGH/);
  });

  it("builds read-only dry-run CLI previews for github, gitlab, and ado", () => {
    const { groups } = filterAndGroupFollowUps(parseFollowUpItems(SAMPLE_SPEC));
    const gh = buildProviderIssuePreviews({ groups, specSource: "plan.md", provider: "github" });
    const gl = buildProviderIssuePreviews({ groups, specSource: "plan.md", provider: "gitlab" });
    const ado = buildProviderIssuePreviews({ groups, specSource: "plan.md", provider: "ado" });
    assert.equal(gh[0].dryRun, true);
    assert.match(gh[0].command, /^gh issue create /);
    assert.match(gl[0].command, /^glab issue create /);
    assert.match(ado[0].command, /^az boards work-item create /);
    assert.throws(
      () => buildProviderIssuePreviews({ groups, specSource: "plan.md", provider: "bitbucket" }),
      /Invalid provider/i,
    );
  });

  it("appends deferred debt idempotently to local .ai/deferred-debt.md", () => {
    const tmp = mkdtempSync(join(tmpdir(), "spec-followup-test-"));
    try {
      const { eligible } = filterAndGroupFollowUps(parseFollowUpItems(SAMPLE_SPEC));
      const first = appendDeferredDebt({ repoDir: tmp, items: eligible, date: "2027-01-01" });
      assert.equal(first.added, 2);
      assert.equal(first.skippedDuplicates, 0);

      const second = appendDeferredDebt({ repoDir: tmp, items: eligible, date: "2027-01-02" });
      assert.equal(second.added, 0);
      assert.equal(second.skippedDuplicates, 2);

      const content = readFileSync(join(tmp, ".ai", "deferred-debt.md"), "utf8");
      assert.match(content, /Local Project Memory/);
      assert.match(content, /extract pricing helper/);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
