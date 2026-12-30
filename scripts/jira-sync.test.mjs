import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildSyncPlan,
  detectJiraFields,
  runJiraSync,
  validateJiraPlan,
} from "./jira-sync.mjs";

describe("jira-sync", () => {
  it("detects Story Points and Technical Specs custom fields in English and Portuguese", () => {
    const detected = detectJiraFields([
      { id: "summary", name: "Summary" },
      { id: "customfield_10016", name: "Story Points" },
      { id: "customfield_10099", name: "Especificações Técnicas" },
    ]);
    assert.deepEqual(detected, {
      storyPointsField: "customfield_10016",
      technicalSpecsField: "customfield_10099",
    });

    const detectedEn = detectJiraFields([
      { id: "customfield_20001", name: "Pontos de História" },
      { id: "customfield_20002", name: "Technical Specifications" },
    ]);
    assert.deepEqual(detectedEn, {
      storyPointsField: "customfield_20001",
      technicalSpecsField: "customfield_20002",
    });
  });

  it("validates plan structure, duplicates, negative SP, and warns on SP mismatch", () => {
    const invalid = validateJiraPlan({
      parentKey: "bad-key",
      parent: { storyPoints: -1 },
      subtasks: [
        { summary: "Phase 1: Backend", storyPoints: 2 },
        { summary: "phase 1:  backend", storyPoints: 1 },
        { summary: "Phase 2: Tests", storyPoints: -3 },
        { summary: "   " },
      ],
    });
    assert.equal(invalid.ok, false);
    assert.ok(invalid.errors.some((e) => e.includes("Invalid or missing parentKey")));
    assert.ok(invalid.errors.some((e) => e.includes("parent.storyPoints")));
    assert.ok(invalid.errors.some((e) => e.includes("Duplicate subtask summary")));
    assert.ok(invalid.errors.some((e) => e.includes("subtasks[2].storyPoints")));
    assert.ok(invalid.errors.some((e) => e.includes("subtasks[3].summary")));

    const mismatch = validateJiraPlan({
      parentKey: "PROJ-42",
      parent: { storyPoints: 8 },
      subtasks: [
        { summary: "Phase 1: Analysis", storyPoints: 2 },
        { summary: "Phase 2: Implementation", storyPoints: 3 },
      ],
    });
    assert.equal(mismatch.ok, true);
    assert.equal(mismatch.stats.subtaskStoryPointsSum, 5);
    assert.equal(mismatch.stats.parentStoryPoints, 8);
    assert.equal(mismatch.warnings.length, 1);
    assert.match(mismatch.warnings[0], /Story Points mismatch/);
  });

  it("builds idempotent sync plan skipping normalized existing summaries", () => {
    const syncPlan = buildSyncPlan(
      {
        parentKey: "PROJ-10",
        parent: { technicalSpecs: "Contract v2" },
        subtasks: [
          { summary: "Fase 1: Analise Tecnica", storyPoints: 1 },
          { summary: "Fase 2: Implementacao API", storyPoints: 3 },
        ],
      },
      [
        { key: "PROJ-11", fields: { summary: "Fase 1: Análise Técnica" } },
      ],
    );
    assert.equal(syncPlan.updateParent, true);
    assert.equal(syncPlan.toSkip.length, 1);
    assert.equal(syncPlan.toSkip[0].existingKey, "PROJ-11");
    assert.equal(syncPlan.toCreate.length, 1);
    assert.equal(syncPlan.toCreate[0].summary, "Fase 2: Implementacao API");
  });

  it("runs dryRun with zero mutating HTTP calls", async () => {
    const calls = [];
    const mockFetch = async (url, init = {}) => {
      calls.push({ url, method: init.method || "GET" });
      if (url.includes("/issue/PROJ-10?")) {
        return new Response(
          JSON.stringify({
            key: "PROJ-10",
            fields: {
              summary: "Story",
              subtasks: [{ key: "PROJ-11", fields: { summary: "Step 1" } }],
            },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/field")) {
        return new Response(
          JSON.stringify([
            { id: "customfield_10016", name: "Story Points" },
            { id: "customfield_10050", name: "Technical Specs" },
          ]),
          { status: 200 },
        );
      }
      if (url.includes("/project/PROJ")) {
        return new Response(
          JSON.stringify({
            issueTypes: [
              { id: "1", name: "Story", subtask: false },
              { id: "2", name: "Sub-task", subtask: true },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response("{}", { status: 404 });
    };

    const res = await runJiraSync(
      {
        parentKey: "PROJ-10",
        parent: { technicalSpecs: "Specs body", storyPoints: 3 },
        subtasks: [
          { summary: "Step 1", storyPoints: 1 },
          { summary: "Step 2", storyPoints: 2 },
        ],
      },
      {
        apply: false,
        config: { baseUrl: "https://jira.example", apiVersion: "3", authHeader: "Bearer test" },
        fetchImpl: mockFetch,
      },
    );

    assert.equal(res.ok, true);
    assert.equal(res.dryRun, true);
    assert.equal(res.subtaskIssueType, "Sub-task");
    assert.equal(res.toSkipCount, 1);
    assert.equal(res.toCreateCount, 1);
    assert.equal(res.parentUpdated, false);
    assert.ok(calls.every((c) => c.method === "GET"));
  });

  it("applies parent ADF update in API v3, creates only missing subtasks, and stops on failure", async () => {
    const requests = [];
    let postCount = 0;
    const mockFetch = async (url, init = {}) => {
      const method = init.method || "GET";
      const body = init.body ? JSON.parse(init.body) : null;
      requests.push({ url, method, body });

      if (method === "GET" && url.includes("/issue/PROJ-10?")) {
        return new Response(
          JSON.stringify({
            key: "PROJ-10",
            fields: {
              summary: "Story",
              subtasks: [{ key: "PROJ-11", fields: { summary: "Step 1" } }],
            },
          }),
          { status: 200 },
        );
      }
      if (method === "GET" && url.endsWith("/field")) {
        return new Response(
          JSON.stringify([
            { id: "customfield_10016", name: "Story Points" },
            { id: "customfield_10050", name: "Technical Specs" },
          ]),
          { status: 200 },
        );
      }
      if (method === "GET" && url.includes("/project/PROJ")) {
        return new Response(
          JSON.stringify({ issueTypes: [{ id: "2", name: "Sub-task", subtask: true }] }),
          { status: 200 },
        );
      }
      if (method === "PUT" && url.endsWith("/issue/PROJ-10")) {
        return new Response(null, { status: 204 });
      }
      if (method === "POST" && url.endsWith("/issue")) {
        postCount += 1;
        if (postCount === 1) {
          return new Response(JSON.stringify({ key: "PROJ-12" }), { status: 201 });
        }
        return new Response(JSON.stringify({ errorMessages: ["permission denied"] }), { status: 403 });
      }
      return new Response("{}", { status: 404 });
    };

    const res = await runJiraSync(
      {
        parentKey: "PROJ-10",
        parent: { technicalSpecs: "Para 1\n\nPara 2", storyPoints: 6 },
        subtasks: [
          { summary: "Step 1", storyPoints: 1 },
          { summary: "Step 2", storyPoints: 2, description: "Do step 2" },
          { summary: "Step 3", storyPoints: 3 },
          { summary: "Step 4", storyPoints: 0 },
        ],
      },
      {
        apply: true,
        config: { baseUrl: "https://jira.example", apiVersion: "3", authHeader: "Basic test" },
        fetchImpl: mockFetch,
      },
    );

    assert.equal(res.ok, false);
    assert.equal(res.dryRun, false);
    assert.equal(res.parentUpdated, true);
    assert.deepEqual(res.skipped, ["PROJ-11"]);
    assert.deepEqual(res.created, [{ key: "PROJ-12", summary: "Step 2" }]);
    assert.equal(res.errors.length, 1);
    assert.match(res.errors[0], /Failed creating "Step 3"/);
    // Stopped fail-fast after Step 3 failed; Step 4 was never attempted.
    assert.equal(postCount, 2);

    const putReq = requests.find((r) => r.method === "PUT");
    assert.ok(putReq);
    assert.equal(putReq.body.fields.customfield_10016, 6);
    assert.equal(putReq.body.fields.customfield_10050.type, "doc");
    assert.equal(putReq.body.fields.customfield_10050.content.length, 2);

    const firstPost = requests.find((r) => r.method === "POST");
    assert.equal(firstPost.body.fields.issuetype.name, "Sub-task");
    assert.equal(firstPost.body.fields.parent.key, "PROJ-10");
    assert.equal(firstPost.body.fields.description.type, "doc");
    assert.equal(firstPost.body.fields.customfield_10016, 2);
  });
});
