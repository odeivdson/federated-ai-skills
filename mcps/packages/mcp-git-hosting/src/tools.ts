import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { toToolErrorResult, toToolTextResult } from "@dev-context-mcps/shared";
import { z } from "zod";
import { HttpGitHostingClient } from "./clients.js";

export function registerGitHostingTools(server: McpServer, client: HttpGitHostingClient): void {
  const repoSchema = z
    .string()
    .min(1)
    .optional()
    .describe("Repository path (e.g., owner/repo, group/project, or Azure DevOps repo/project/repo). Optional if inferred from local git.");

  server.tool(
    "git_get_pull_request",
    "Read Pull Request / Merge Request metadata, state, and description.",
    {
      repo: repoSchema,
      prNumber: z.number().int().positive(),
    },
    async ({ repo, prNumber }) => {
      try {
        return toToolTextResult(await client.getPullRequest(repo, prNumber));
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.tool(
    "git_list_pr_files",
    "List changed files and diff stats for a Pull Request / Merge Request.",
    {
      repo: repoSchema,
      prNumber: z.number().int().positive(),
      perPage: z.number().int().min(1).max(100).default(50),
    },
    async ({ repo, prNumber, perPage }) => {
      try {
        return toToolTextResult(await client.listPrFiles(repo, prNumber, perPage));
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.tool(
    "git_get_pr_comments",
    "Read review comments and discussion threads on a Pull Request / Merge Request.",
    {
      repo: repoSchema,
      prNumber: z.number().int().positive(),
      perPage: z.number().int().min(1).max(100).default(50),
    },
    async ({ repo, prNumber, perPage }) => {
      try {
        return toToolTextResult(await client.getPrComments(repo, prNumber, perPage));
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.tool(
    "git_get_pipeline_status",
    "Read CI check runs / pipeline status for a branch, commit SHA, or PR ID.",
    {
      repo: repoSchema,
      ref: z.string().min(1).describe("Branch name, tag, commit SHA, or Azure DevOps PR ID"),
    },
    async ({ repo, ref }) => {
      try {
        return toToolTextResult(await client.getPipelineStatus(repo, ref));
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.tool(
    "git_get_job_log_tail",
    "Fetch bounded, masked tail lines of a failed CI job/build log.",
    {
      repo: repoSchema,
      jobId: z.number().int().positive().describe("Job ID (GitHub/GitLab) or Build ID (Azure DevOps)"),
      tailLines: z.number().int().min(10).max(300).default(120),
    },
    async ({ repo, jobId, tailLines }) => {
      try {
        return toToolTextResult(await client.getJobLogTail(repo, jobId, tailLines));
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );
}
