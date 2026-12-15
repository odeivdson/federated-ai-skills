import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { toToolErrorResult, toToolTextResult } from "@dev-context-mcps/shared";
import { z } from "zod";
import { DataClient } from "./clients.js";

export function registerDataTools(server: McpServer, client: DataClient): void {
  server.tool("mongo_list_collections", "List MongoDB collections in the configured database.", {}, async () => {
    try {
      const collections = await client.listMongoCollections();
      return toToolTextResult({ count: collections.length, collections });
    } catch (err) {
      return toToolErrorResult(err instanceof Error ? err.message : String(err));
    }
  });

  server.tool(
    "mongo_sample_schema",
    "Sample up to 10 MongoDB documents and infer field types without dumping full payloads.",
    {
      collection: z.string().min(1),
      sampleSize: z.number().int().min(1).max(10).default(5),
    },
    async ({ collection, sampleSize }) => {
      try {
        const schema = await client.sampleMongoSchema(collection, sampleSize);
        return toToolTextResult({ collection, schema });
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.tool(
    "mongo_find_readonly",
    "Run a bounded read-only MongoDB find() query (max 25 documents, blocks $where/$function/$expr).",
    {
      collection: z.string().min(1),
      filter: z.record(z.string(), z.unknown()).default({}),
      limit: z.number().int().min(1).max(25).default(10),
      projection: z.record(z.string(), z.union([z.literal(0), z.literal(1), z.boolean()])).optional(),
    },
    async ({ collection, filter, limit, projection }) => {
      try {
        const docs = await client.findMongoReadonly(collection, filter, limit, projection);
        return toToolTextResult({ count: docs.length, documents: docs });
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.tool("sybase_list_tables", "List user tables in the configured Sybase database (read-only).", {}, async () => {
    try {
      const tables = await client.listSybaseTables();
      return toToolTextResult({ count: tables.length, tables });
    } catch (err) {
      return toToolErrorResult(err instanceof Error ? err.message : String(err));
    }
  });

  server.tool(
    "sybase_describe_table",
    "Describe column names and types for a Sybase table (read-only).",
    { tableName: z.string().min(1) },
    async ({ tableName }) => {
      try {
        const columns = await client.describeSybaseTable(tableName);
        return toToolTextResult({ tableName, columns });
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.tool(
    "sybase_query_readonly",
    "Execute a single-statement read-only SELECT query on Sybase (max 50 rows).",
    {
      sql: z.string().min(6).max(2000),
      maxRows: z.number().int().min(1).max(50).default(20),
    },
    async ({ sql, maxRows }) => {
      try {
        const rows = await client.querySybaseReadonly(sql, maxRows);
        return toToolTextResult({ count: rows.length, rows });
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );
}
