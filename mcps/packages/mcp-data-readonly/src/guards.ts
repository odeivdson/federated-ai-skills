const FORBIDDEN_SQL_KEYWORDS =
  /\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|EXEC|EXECUTE|CREATE|GRANT|REVOKE|MERGE|INTO|SHUTDOWN|DBCC|WAITFOR|CALL|DUMP|LOAD|SETUSER|RECONFIGURE|WRITETEXT|UPDATETEXT|READTEXT|HOLDLOCK)\b|\bFOR\s+UPDATE\b/i;
const SAFE_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_.]*$/;
const FORBIDDEN_MONGO_KEYS = new Set(["$where", "$function", "$accumulator", "$expr"]);
const SENSITIVE_KEY_RE = /^(password|passwd|pwd|token|access_?token|refresh_?token|secret|api_?key|cpf|ssn|credit_?card)$/i;
const NESTED_QUANTIFIER_RE = /\([^)]*[+*][^)]*\)[+*?]/;

function stripSqlCommentsAndStrings(sql: string): string {
  const stripped = sql.replace(/('(?:''|[^'])*'|\/\*[\s\S]*?\*\/|--[^\r\n]*)/g, (match) =>
    match.startsWith("'") ? "''" : " ",
  );
  if (stripped.includes("/*")) {
    throw new Error("Unclosed SQL block comment.");
  }
  return stripped;
}

export function assertReadOnlySql(rawSql: string): string {
  const cleaned = rawSql.trim().replace(/;+\s*$/, "");
  if (!cleaned) {
    throw new Error("SQL query cannot be empty.");
  }
  const stripped = stripSqlCommentsAndStrings(cleaned).trim().replace(/;+\s*$/, "");
  if (!stripped) {
    throw new Error("SQL query cannot be empty.");
  }
  if (stripped.includes(";")) {
    throw new Error("Multiple SQL statements are not allowed.");
  }
  if (!/^(SELECT|WITH)\b/i.test(stripped)) {
    throw new Error("Only SELECT or WITH ... SELECT queries are allowed.");
  }
  if (FORBIDDEN_SQL_KEYWORDS.test(stripped)) {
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
      const lowerKey = k.toLowerCase();
      if (FORBIDDEN_MONGO_KEYS.has(lowerKey)) {
        throw new Error(`Forbidden MongoDB operator: ${k}`);
      }
      if (lowerKey === "$regex") {
        const pattern = v instanceof RegExp ? v.source : typeof v === "string" ? v : null;
        if (pattern === null || pattern.length > 128 || NESTED_QUANTIFIER_RE.test(pattern)) {
          throw new Error("Unsafe or overly complex $regex pattern.");
        }
      }
      walk(v);
    }
  };
  walk(filter);
}

export function assertSafeMongoProjection(
  projection?: Record<string, unknown>,
): Record<string, 0 | 1> | undefined {
  if (!projection || Object.keys(projection).length === 0) {
    return undefined;
  }
  const safe: Record<string, 0 | 1> = {};
  for (const [key, val] of Object.entries(projection)) {
    const safeKey = assertSafeIdentifier(key);
    if (val !== 0 && val !== 1 && val !== true && val !== false) {
      throw new Error(`Invalid MongoDB projection value for '${key}'. Only 0, 1, or boolean is allowed.`);
    }
    safe[safeKey] = val ? 1 : 0;
  }
  return safe;
}

export function maskSensitiveFields<T>(value: T): T {
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => maskSensitiveFields(item)) as unknown as T;
  }
  const masked: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY_RE.test(k) && v !== null && v !== undefined) {
      masked[k] = "[REDACTED]";
    } else {
      masked[k] = maskSensitiveFields(v);
    }
  }
  return masked as T;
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
