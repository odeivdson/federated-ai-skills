import { maskSensitiveText } from "@dev-context-mcps/shared";

export interface PostgresRedisConfig {
  postgresUrl?: string;
  redisUrl?: string;
  timeoutMs: number;
}

const FORBIDDEN_SQL_PATTERN =
  /\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE|GRANT|REVOKE|COPY|CALL|DO|EXECUTE|LOCK|VACUUM|SET)\b/i;
const SENSITIVE_KEY_RE = /^(password|passwd|pwd|token|access_?token|refresh_?token|secret|api_?key|cpf|ssn|credit_?card)$/i;

function stripSqlCommentsAndStrings(sql: string): string {
  const stripped = sql.replace(/('(?:''|[^'])*'|\/\*[\s\S]*?\*\/|--[^\r\n]*)/g, (match) =>
    match.startsWith("'") ? "''" : " ",
  );
  if (stripped.includes("/*")) {
    throw new Error("Unclosed SQL block comment.");
  }
  return stripped;
}

export function maskSensitiveRows<T>(value: T): T {
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === "string") {
    return maskSensitiveText(value) as unknown as T;
  }
  if (typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => maskSensitiveRows(item)) as unknown as T;
  }
  const masked: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY_RE.test(k) && v !== null && v !== undefined) {
      masked[k] = "[REDACTED]";
    } else {
      masked[k] = maskSensitiveRows(v);
    }
  }
  return masked as T;
}

export function assertReadOnlyPostgresSql(sql: string, maxRows = 50): string {
  const trimmed = sql.trim().replace(/;+\s*$/, "");
  if (!trimmed) {
    throw new Error("SQL query cannot be empty.");
  }
  const stripped = stripSqlCommentsAndStrings(trimmed).trim().replace(/;+\s*$/, "");
  if (!stripped) {
    throw new Error("SQL query cannot be empty.");
  }
  if (stripped.includes(";")) {
    throw new Error("Stacked SQL statements are forbidden in read-only mode.");
  }
  if (!/^(SELECT|WITH|EXPLAIN)\b/i.test(stripped)) {
    throw new Error("Only SELECT, WITH, or EXPLAIN queries are permitted in read-only mode.");
  }
  if (FORBIDDEN_SQL_PATTERN.test(stripped)) {
    throw new Error("Potentially mutating or privileged SQL keyword detected.");
  }
  const bounded = Math.min(Math.max(1, maxRows), 200);
  if (/^EXPLAIN\b/i.test(stripped) || /\bLIMIT\s+\d+\b/i.test(stripped)) {
    return trimmed;
  }
  return `${trimmed} LIMIT ${bounded}`;
}

export function assertSafeRedisKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed || /[\r\n\0]/.test(trimmed)) {
    throw new Error("Invalid Redis key.");
  }
  return trimmed;
}

export class ReadOnlyPostgresRedisClient {
  constructor(private readonly cfg: PostgresRedisConfig) {}

  async queryPostgres(sql: string, maxRows = 50): Promise<unknown> {
    if (!this.cfg.postgresUrl) {
      throw new Error("POSTGRES_URL is not configured.");
    }
    const safeSql = assertReadOnlyPostgresSql(sql, maxRows);
    let pgMod: { Client: new (opts: { connectionString: string; statement_timeout?: number }) => {
      connect(): Promise<void>;
      query(q: string): Promise<{ rows: unknown[]; rowCount: number | null }>;
      end(): Promise<void>;
    } };
    try {
      pgMod = (await import("pg" as string)) as typeof pgMod;
    } catch {
      throw new Error("Optional driver 'pg' is not installed. Run 'npm install pg' in mcps/ to enable PostgreSQL queries.");
    }
    const client = new pgMod.Client({
      connectionString: this.cfg.postgresUrl,
      statement_timeout: this.cfg.timeoutMs,
    });
    await client.connect();
    try {
      const res = await client.query(safeSql);
      return { rowCount: res.rowCount ?? res.rows.length, rows: maskSensitiveRows(res.rows) };
    } finally {
      await client.end().catch(() => {});
    }
  }

  async inspectRedisKey(key: string): Promise<unknown> {
    if (!this.cfg.redisUrl) {
      throw new Error("REDIS_URL is not configured.");
    }
    const safeKey = assertSafeRedisKey(key);
    let RedisCtor: new (url: string, opts?: Record<string, unknown>) => {
      type(k: string): Promise<string>;
      ttl(k: string): Promise<number>;
      get(k: string): Promise<string | null>;
      quit(): Promise<void>;
    };
    try {
      const mod = (await import("ioredis" as string)) as { default?: typeof RedisCtor };
      RedisCtor = mod.default ?? (mod as unknown as typeof RedisCtor);
    } catch {
      throw new Error("Optional driver 'ioredis' is not installed. Run 'npm install ioredis' in mcps/ to enable Redis inspection.");
    }
    const redis = new RedisCtor(this.cfg.redisUrl, { connectTimeout: this.cfg.timeoutMs, maxRetriesPerRequest: 1 });
    try {
      const [type, ttlSeconds] = await Promise.all([redis.type(safeKey), redis.ttl(safeKey)]);
      const value = type === "string" ? await redis.get(safeKey) : null;
      return {
        key: safeKey,
        type,
        ttlSeconds,
        valuePreview: typeof value === "string" ? maskSensitiveText(value.slice(0, 2000)) : null,
      };
    } finally {
      await redis.quit().catch(() => {});
    }
  }
}
