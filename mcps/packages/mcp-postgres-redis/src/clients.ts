import { maskSensitiveDeep, maskSensitiveText, stripSqlCommentsAndStrings } from "@dev-context-mcps/shared";

export interface PostgresRedisConfig {
  postgresUrl?: string;
  redisUrl?: string;
  timeoutMs: number;
}

const FORBIDDEN_SQL_PATTERN =
  /\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE|GRANT|REVOKE|COPY|CALL|DO|EXECUTE|LOCK|VACUUM|SET|INTO|PG_SLEEP|PG_READ_FILE|PG_TERMINATE_BACKEND|PG_CANCEL_BACKEND|NEXTVAL|SETVAL|DBLINK|LO_IMPORT|LO_EXPORT)\b|\bFOR\s+(?:UPDATE|NO\s+KEY\s+UPDATE|SHARE|KEY\s+SHARE)\b/i;

export function maskSensitiveRows<T>(value: T): T {
  return maskSensitiveDeep(value);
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
  if (/^EXPLAIN\b.*\bANALYZE\b/i.test(stripped)) {
    throw new Error("EXPLAIN ANALYZE is forbidden in read-only mode.");
  }
  if (FORBIDDEN_SQL_PATTERN.test(stripped)) {
    throw new Error("Potentially mutating or privileged SQL keyword detected.");
  }
  const bounded = Math.min(Math.max(1, maxRows), 200);
  if (/^EXPLAIN\b/i.test(stripped)) {
    return trimmed;
  }
  return `SELECT * FROM (${trimmed}\n) AS _mcp_sub LIMIT ${bounded}`;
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
    let pgMod: { Client: new (opts: { connectionString: string; statement_timeout?: number; connectionTimeoutMillis?: number }) => {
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
      connectionTimeoutMillis: this.cfg.timeoutMs,
    });
    await client.connect();
    try {
      await client.query("BEGIN READ ONLY");
      const res = await client.query(safeSql);
      return { rowCount: res.rowCount ?? res.rows.length, rows: maskSensitiveRows(res.rows) };
    } finally {
      await client.query("ROLLBACK").catch(() => {});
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
        valuePreview: typeof value === "string" ? maskSensitiveText(value).slice(0, 2000) : null,
      };
    } finally {
      await redis.quit().catch(() => {});
    }
  }
}
