const FORBIDDEN_SQL_KEYWORDS =
  /\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|EXEC|EXECUTE|CREATE|GRANT|REVOKE|MERGE|INTO|SHUTDOWN|DBCC)\b/i;
const SAFE_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_.]*$/;
const FORBIDDEN_MONGO_KEYS = new Set(["$where", "$function", "$accumulator"]);

export function assertReadOnlySql(rawSql: string): string {
  const cleaned = rawSql.trim().replace(/;+\s*$/, "");
  if (!cleaned) {
    throw new Error("SQL query cannot be empty.");
  }
  if (cleaned.includes(";")) {
    throw new Error("Multiple SQL statements are not allowed.");
  }
  if (!/^(SELECT|WITH)\b/i.test(cleaned)) {
    throw new Error("Only SELECT or WITH ... SELECT queries are allowed.");
  }
  if (FORBIDDEN_SQL_KEYWORDS.test(cleaned)) {
    throw new Error("Query contains forbidden write/DDL/execution keywords.");
  }
  return cleaned;
}

export function assertSafeIdentifier(identifier: string): string {
  const trimmed = identifier.trim();
  if (!SAFE_IDENTIFIER.test(trimmed)) {
    throw new Error(`Invalid SQL/Mongo identifier: ${identifier}`);
  }
  return trimmed;
}

export function assertSafeMongoFilter(filter: Record<string, unknown>): void {
  const walk = (node: unknown): void => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      if (FORBIDDEN_MONGO_KEYS.has(k)) {
        throw new Error(`Forbidden MongoDB operator: ${k}`);
      }
      walk(v);
    }
  };
  walk(filter);
}

export function inferDocumentSchema(docs: Array<Record<string, unknown>>): Record<string, string[]> {
  const fieldTypes = new Map<string, Set<string>>();
  for (const doc of docs) {
    for (const [key, val] of Object.entries(doc)) {
      const kind = val === null ? "null" : Array.isArray(val) ? "array" : typeof val;
      if (!fieldTypes.has(key)) {
        fieldTypes.set(key, new Set());
      }
      fieldTypes.get(key)!.add(kind);
    }
  }
  const result: Record<string, string[]> = {};
  for (const [key, types] of fieldTypes.entries()) {
    result[key] = Array.from(types).sort();
  }
  return result;
}
