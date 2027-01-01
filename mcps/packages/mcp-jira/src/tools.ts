import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { toToolErrorResult, toToolTextResult } from "@dev-context-mcps/shared";
import { z } from "zod";
import { buildCreateIssuePayload, buildXrayExecutionPayload, JiraClient } from "./jira-client.js";

const ISSUE_KEY_REGEX = /^[A-Z][A-Z0-9_]+-\d+$/;
const TECH_NOTES_MARKER = "--- Technical Notes (AI-Assisted) ---";

export function extractChecklistItems(description: string): string[] {
  return description
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^([-*•]|\d+\.|\[[ xX]\])\s+/.test(line))
    .map((line) => line.replace(/^([-*•]|\d+\.|\[[ xX]\])\s+/, "").trim())
    .filter(Boolean);
}

export function mergeTechnicalNotes(existingDescription: string, technicalNotes: string): string {
  const idx = existingDescription.indexOf(TECH_NOTES_MARKER);
  const businessPart = (idx >= 0 ? existingDescription.slice(0, idx) : existingDescription).trimEnd();
  const block = `${TECH_NOTES_MARKER}\n${technicalNotes.trim()}`;
  return businessPart ? `${businessPart}\n\n${block}` : block;
}

export function formatXrayTestDescription(
  description: string,
  steps?: Array<{ action: string; data?: string; expectedResult: string }>,
  gherkin?: string,
): string {
  const parts = [description.trim()];
  if (steps && steps.length > 0) {
    parts.push(
      "### Xray Manual Test Steps\n" +
        steps
          .map(
            (s, i) =>
              `- Step ${i + 1}: Action: ${s.action}${s.data ? ` | Data: ${s.data}` : ""} | Expected: ${s.expectedResult}`,
          )
          .join("\n"),
    );
  }
  if (gherkin && gherkin.trim()) {
    parts.push(`### Gherkin Scenario\n${gherkin.trim()}`);
  }
  return parts.join("\n\n");
}

export function registerJiraTools(
  server: McpServer,
  client: JiraClient,
  options: { allowWrites: boolean },
): void {
  server.tool(
    "jira_get_issue",
    "Read a Jira Epic, Story, or Subtask including status, parent Epic, subtasks, and normalized description.",
    {
      issueKey: z.string().regex(ISSUE_KEY_REGEX, "Expected Jira key format like PROJ-123"),
    },
    async ({ issueKey }) => {
      try {
        const issue = await client.getIssue(issueKey);
        return toToolTextResult(issue);
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.tool(
    "jira_get_epic_tree",
    "Fetch an Epic and its child Stories/Tasks (bounded to 25 results).",
    {
      epicKey: z.string().regex(ISSUE_KEY_REGEX, "Expected Jira Epic key format like PROJ-100"),
      maxResults: z.number().int().min(1).max(25).default(20),
    },
    async ({ epicKey, maxResults }) => {
      try {
        const epic = await client.getIssue(epicKey);
        const children = await client.searchIssues(
          `parent = ${epicKey} OR "Epic Link" = ${epicKey} ORDER BY created ASC`,
          maxResults,
        );
        return toToolTextResult({ epic, children });
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.tool(
    "jira_search_issues",
    "Search Jira issues using a bounded JQL query (max 25 results).",
    {
      jql: z.string().min(3).max(500),
      maxResults: z.number().int().min(1).max(25).default(10),
    },
    async ({ jql, maxResults }) => {
      try {
        const allowedProjects = (process.env.JIRA_ALLOWED_PROJECT_KEYS ?? "")
          .split(",")
          .map((s) => s.trim().toUpperCase())
          .filter((s) => /^[A-Z][A-Z0-9_]+$/.test(s));
        let scopedJql = jql;
        if (allowedProjects.length > 0) {
          const orderMatch = jql.match(/^(.*?)\s+(ORDER\s+BY\s+[\s\S]+)$/i);
          const filterPart = orderMatch && orderMatch[1] !== undefined ? orderMatch[1].trim() : jql.trim();
          const orderPart = orderMatch && orderMatch[2] !== undefined ? ` ${orderMatch[2].trim()}` : "";
          scopedJql = `project IN (${allowedProjects.join(", ")}) AND (${filterPart})${orderPart}`;
        }
        const issues = await client.searchIssues(scopedJql, maxResults);
        return toToolTextResult({ count: issues.length, issues });
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.tool(
    "jira_validate_branch_alignment",
    "Extract acceptance criteria from a Jira Story/Subtask and structure them alongside branch/diff context for alignment review.",
    {
      issueKey: z.string().regex(ISSUE_KEY_REGEX, "Expected Jira key format like PROJ-123"),
      branchName: z.string().min(1),
      diffSummary: z.string().min(1).max(12000),
    },
    async ({ issueKey, branchName, diffSummary }) => {
      try {
        const issue = await client.getIssue(issueKey);
        const checklist = extractChecklistItems(issue.descriptionText);

        const branchMentionsKey = branchName.toUpperCase().includes(issueKey.toUpperCase());

        return toToolTextResult({
          issueKey: issue.key,
          issueType: issue.issueType,
          status: issue.status,
          summary: issue.summary,
          branchName,
          branchMentionsKey,
          extractedCriteria: checklist,
          subtasks: issue.subtasks,
          diffSummaryLength: diffSummary.length,
          reviewInstruction:
            "Verify every item in extractedCriteria against the diff. If any requirement is missing or unrelated changes exist, flag scope drift and reject the PR.",
        });
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.tool(
    "jira_add_comment",
    "Add a technical or review comment to a Jira issue (requires JIRA_ALLOW_WRITES=true).",
    {
      issueKey: z.string().regex(ISSUE_KEY_REGEX),
      comment: z.string().min(1).max(4000),
    },
    async ({ issueKey, comment }) => {
      if (!options.allowWrites) {
        return toToolTextResult({
          dryRun: true,
          blockedBy: "JIRA_ALLOW_WRITES=false",
          issueKey,
          previewComment: comment,
        });
      }
      try {
        await client.addComment(issueKey, comment);
        return toToolTextResult({ updated: true, issueKey });
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.tool(
    "jira_update_technical_notes",
    "Append or update the Technical Notes section of a Jira issue without overwriting business criteria (requires JIRA_ALLOW_WRITES=true).",
    {
      issueKey: z.string().regex(ISSUE_KEY_REGEX),
      technicalNotes: z.string().min(1).max(4000),
    },
    async ({ issueKey, technicalNotes }) => {
      try {
        const issue = await client.getIssue(issueKey);
        const merged = mergeTechnicalNotes(issue.descriptionText, technicalNotes);

        if (!options.allowWrites) {
          return toToolTextResult({
            dryRun: true,
            blockedBy: "JIRA_ALLOW_WRITES=false",
            issueKey,
            previewDescription: merged,
          });
        }

        await client.updateDescription(issueKey, merged, issue.rawDescription);
        return toToolTextResult({ updated: true, issueKey });
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.tool(
    "jira_create_issue",
    "Create a Jira Epic, Story, Task, Bug, or Subtask (requires JIRA_ALLOW_WRITES=true).",
    {
      projectKey: z.string().regex(/^[A-Z][A-Z0-9_]+$/),
      issueType: z.string().min(2),
      summary: z.string().min(3).max(255),
      description: z.string().min(1).max(8000),
      parentKey: z.string().regex(ISSUE_KEY_REGEX).optional(),
      labels: z.array(z.string()).optional(),
    },
    async (input) => {
      if (!options.allowWrites) {
        return toToolTextResult({
          dryRun: true,
          blockedBy: "JIRA_ALLOW_WRITES=false",
          previewPayload: buildCreateIssuePayload(input, client.getApiVersion()),
        });
      }
      try {
        const created = await client.createIssue(input);
        return toToolTextResult({ created: true, key: created.key });
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.tool(
    "jira_update_issue",
    "Update summary, labels, or workflow status transition on a Jira issue (requires JIRA_ALLOW_WRITES=true).",
    {
      issueKey: z.string().regex(ISSUE_KEY_REGEX),
      summary: z.string().min(3).max(255).optional(),
      labels: z.array(z.string()).optional(),
      transitionName: z.string().min(1).optional(),
    },
    async ({ issueKey, summary, labels, transitionName }) => {
      if (!options.allowWrites) {
        return toToolTextResult({
          dryRun: true,
          blockedBy: "JIRA_ALLOW_WRITES=false",
          issueKey,
          previewUpdate: { summary, labels, transitionName },
        });
      }
      try {
        await client.updateIssue(issueKey, { summary, labels, transitionName });
        return toToolTextResult({ updated: true, issueKey });
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.tool(
    "xray_get_tests_for_story",
    "List Xray Test issues linked to a Jira Story or Requirement.",
    {
      storyKey: z.string().regex(ISSUE_KEY_REGEX),
      maxResults: z.number().int().min(1).max(25).default(20),
    },
    async ({ storyKey, maxResults }) => {
      try {
        const tests = await client.searchIssues(
          `issuetype = Test AND issue in linkedIssues("${storyKey}") ORDER BY created ASC`,
          maxResults,
        );
        return toToolTextResult({ storyKey, count: tests.length, tests });
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.tool(
    "xray_create_test",
    "Create an Xray Test issue with optional manual steps or Gherkin scenario and link it to a Story (requires JIRA_ALLOW_WRITES=true).",
    {
      projectKey: z.string().regex(/^[A-Z][A-Z0-9_]+$/),
      summary: z.string().min(3).max(255),
      description: z.string().min(1).max(8000),
      steps: z
        .array(
          z.object({
            action: z.string().min(1),
            data: z.string().optional(),
            expectedResult: z.string().min(1),
          }),
        )
        .max(25)
        .optional(),
      gherkin: z.string().max(4000).optional(),
      storyKey: z.string().regex(ISSUE_KEY_REGEX).optional(),
      linkTypeName: z.string().default("Tests"),
      labels: z.array(z.string()).optional(),
    },
    async ({ projectKey, summary, description, steps, gherkin, storyKey, linkTypeName, labels }) => {
      const fullDescription = formatXrayTestDescription(description, steps, gherkin);
      if (!options.allowWrites) {
        return toToolTextResult({
          dryRun: true,
          blockedBy: "JIRA_ALLOW_WRITES=false",
          previewTest: { projectKey, issueType: "Test", summary, fullDescription, storyKey, linkTypeName, labels },
        });
      }
      try {
        const created = await client.createIssue({
          projectKey,
          issueType: "Test",
          summary,
          description: fullDescription,
          labels,
        });
        if (storyKey) {
          await client.linkIssues(created.key, storyKey, linkTypeName);
        }
        return toToolTextResult({ created: true, testKey: created.key, linkedTo: storyKey ?? null });
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.tool(
    "xray_create_test_execution",
    "Record an Xray Test Execution with PASS/FAIL/TODO/EXECUTING results (requires JIRA_ALLOW_WRITES=true).",
    {
      summary: z.string().min(3).max(255),
      testPlanKey: z.string().regex(ISSUE_KEY_REGEX).optional(),
      tests: z
        .array(
          z.object({
            testKey: z.string().regex(ISSUE_KEY_REGEX),
            status: z.enum(["PASS", "FAIL", "TODO", "EXECUTING"]),
            comment: z.string().optional(),
          }),
        )
        .min(1)
        .max(50),
    },
    async ({ summary, testPlanKey, tests }) => {
      const payload = buildXrayExecutionPayload(summary, testPlanKey, tests);
      if (!options.allowWrites) {
        return toToolTextResult({
          dryRun: true,
          blockedBy: "JIRA_ALLOW_WRITES=false",
          previewPayload: payload,
        });
      }
      try {
        const result = await client.importXrayExecution(payload);
        return toToolTextResult({ imported: true, result });
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );
}
