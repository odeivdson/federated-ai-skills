import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { toToolErrorResult, toToolTextResult } from "@dev-context-mcps/shared";
import { z } from "zod";
import { HttpConfluenceClient } from "./clients.js";

export function buildConfluenceCql(query: string, spaceKey?: string): string {
  const safeQuery = query.replace(/[\\"]/g, "").trim();
  if (!safeQuery) {
    throw new Error("Search query cannot be empty after sanitization.");
  }
  if (spaceKey) {
    const safeSpace = spaceKey.replace(/[\\"]/g, "").trim();
    return `space = "${safeSpace}" AND text ~ "${safeQuery}"`;
  }
  return `text ~ "${safeQuery}"`;
}

export function registerConfluenceTools(server: McpServer, client: HttpConfluenceClient): void {
  server.tool(
    "docs_search_pages",
    "Search Confluence runbooks, ADRs, and RFCs using CQL (read-only).",
    {
      query: z.string().min(1).describe("Text or CQL expression to search"),
      spaceKey: z.string().optional(),
      limit: z.number().int().min(1).max(25).default(10),
    },
    async ({ query, spaceKey, limit }) => {
      try {
        const cql = buildConfluenceCql(query, spaceKey);
        return toToolTextResult(await client.searchPages(cql, limit));
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.tool(
    "docs_get_page",
    "Fetch a Confluence page by numeric ID and convert HTML storage content to plain text.",
    {
      pageId: z.string().min(1),
    },
    async ({ pageId }) => {
      try {
        return toToolTextResult(await client.getPage(pageId));
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );
}
