import { MongoClient } from "mongodb";
import {
  assertReadOnlySql,
  assertSafeIdentifier,
  assertSafeMongoFilter,
  assertSafeMongoProjection,
  inferDocumentSchema,
  maskSensitiveFields,
} from "./guards.js";

export interface DataClient {
  listMongoCollections(): Promise<string[]>;
  sampleMongoSchema(collection: string, sampleSize: number): Promise<Record<string, string[]>>;
  findMongoReadonly(
    collection: string,
    filter: Record<string, unknown>,
    limit: number,
    projection?: Record<string, unknown>,
  ): Promise<unknown[]>;
  listSybaseTables(): Promise<unknown[]>;
  describeSybaseTable(tableName: string): Promise<unknown[]>;
  querySybaseReadonly(sql: string, maxRows: number): Promise<unknown[]>;
}

export interface DataConfig {
  mongoUri?: string;
  mongoDb?: string;
  sybaseConnectionString?: string;
  timeoutMs: number;
}

type OdbcModule = {
  connect: (connStr: string) => Promise<{
    query: (sql: string) => Promise<unknown[]>;
    close: () => Promise<void>;
  }>;
};

export class LiveDataClient implements DataClient {
  private mongoClient: MongoClient | null = null;
  private mongoConnectPromise: Promise<MongoClient> | null = null;

  constructor(private readonly config: DataConfig) {}

  private async getMongoDb() {
    if (!this.config.mongoUri || !this.config.mongoDb) {
      throw new Error("MONGODB_URI and MONGODB_DB are required.");
    }
    if (!this.mongoClient) {
      if (!this.mongoConnectPromise) {
        const client = new MongoClient(this.config.mongoUri, {
          connectTimeoutMS: this.config.timeoutMs,
          serverSelectionTimeoutMS: this.config.timeoutMs,
          socketTimeoutMS: this.config.timeoutMs,
        });
        this.mongoConnectPromise = client
          .connect()
          .then(() => {
            this.mongoClient = client;
            return client;
          })
          .finally(() => {
            this.mongoConnectPromise = null;
          });
      }
      await this.mongoConnectPromise;
    }
    return this.mongoClient!.db(this.config.mongoDb);
  }

  async listMongoCollections(): Promise<string[]> {
    const db = await this.getMongoDb();
    const cols = await db.listCollections({}, { nameOnly: true }).toArray();
    return cols.map((c) => c.name).sort();
  }

  async sampleMongoSchema(collection: string, sampleSize: number): Promise<Record<string, string[]>> {
    const safeCol = assertSafeIdentifier(collection);
    const db = await this.getMongoDb();
    const capped = Math.min(Math.max(sampleSize, 1), 10);
    const docs = await db
      .collection(safeCol)
      .find({}, { maxTimeMS: this.config.timeoutMs })
      .limit(capped)
      .toArray();
    return inferDocumentSchema(docs as Array<Record<string, unknown>>);
  }

  async findMongoReadonly(
    collection: string,
    filter: Record<string, unknown>,
    limit: number,
    projection?: Record<string, unknown>,
  ): Promise<unknown[]> {
    const safeCol = assertSafeIdentifier(collection);
    assertSafeMongoFilter(filter);
    const safeProjection = assertSafeMongoProjection(projection);
    const db = await this.getMongoDb();
    const capped = Math.min(Math.max(limit, 1), 25);
    const docs = await db
      .collection(safeCol)
      .find(filter, { maxTimeMS: this.config.timeoutMs, ...(safeProjection ? { projection: safeProjection } : {}) })
      .limit(capped)
      .toArray();
    return maskSensitiveFields(docs);
  }

  private async withTimeout<T>(promise: Promise<T>, label: string, onTimeout?: () => void): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        onTimeout?.();
        reject(new Error(`${label} timed out after ${this.config.timeoutMs}ms`));
      }, this.config.timeoutMs);
    });
    try {
      return await Promise.race([promise, timeoutPromise]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private async runSybaseSql(sql: string, maxRows: number): Promise<unknown[]> {
    if (!this.config.sybaseConnectionString) {
      throw new Error("SYBASE_CONNECTION_STRING is not configured.");
    }
    const safeSql = assertReadOnlySql(sql);
    const capped = Math.min(Math.max(maxRows, 1), 50);
    let odbc: OdbcModule;
    try {
      const modName = "odbc";
      odbc = (await import(modName)) as OdbcModule;
    } catch {
      throw new Error("Optional 'odbc' package is not installed. Install SAP Sybase ODBC driver + 'npm install odbc'.");
    }

    const conn = await this.withTimeout(odbc.connect(this.config.sybaseConnectionString), "Sybase connect");
    const abortConn = () => {
      void conn.close().catch(() => undefined);
    };
    try {
      await this.withTimeout(conn.query(`SET ROWCOUNT ${capped}`), "Sybase SET ROWCOUNT", abortConn);
      const rows = await this.withTimeout(conn.query(safeSql), "Sybase query", abortConn);
      return Array.isArray(rows) ? maskSensitiveFields(rows.slice(0, capped)) : [];
    } finally {
      await conn.close().catch(() => undefined);
    }
  }

  async listSybaseTables(): Promise<unknown[]> {
    return this.runSybaseSql("SELECT name FROM sysobjects WHERE type = 'U' ORDER BY name", 50);
  }

  async describeSybaseTable(tableName: string): Promise<unknown[]> {
    const safeTable = assertSafeIdentifier(tableName);
    return this.runSybaseSql(
      `SELECT c.name AS column_name, t.name AS data_type, c.length FROM syscolumns c JOIN systypes t ON c.usertype = t.usertype WHERE c.id = object_id('${safeTable}') ORDER BY c.colid`,
      50,
    );
  }

  async querySybaseReadonly(sql: string, maxRows: number): Promise<unknown[]> {
    return this.runSybaseSql(sql, maxRows);
  }

  async close(): Promise<void> {
    if (this.mongoClient) {
      await this.mongoClient.close().catch(() => undefined);
      this.mongoClient = null;
    }
  }
}
