import path from 'node:path';

export type SqlValue = string | number | bigint | null | Uint8Array;
export type SqlRow = Record<string, unknown>;

/** Minimal DB contract the tests rely on. Add adapters for other engines here. */
export interface DbClient {
  readonly kind: string;
  query<T extends SqlRow = SqlRow>(sql: string, params?: SqlValue[]): Promise<T[]>;
  one<T extends SqlRow = SqlRow>(sql: string, params?: SqlValue[]): Promise<T | undefined>;
  execute(sql: string, params?: SqlValue[]): Promise<{ changes: number }>;
  close(): Promise<void>;
}

class SqliteClient implements DbClient {
  readonly kind = 'sqlite';
  constructor(private readonly db: import('node:sqlite').DatabaseSync) {}

  async query<T extends SqlRow>(sql: string, params: SqlValue[] = []) {
    return this.db.prepare(sql).all(...params) as T[];
  }
  async one<T extends SqlRow>(sql: string, params: SqlValue[] = []) {
    return this.db.prepare(sql).get(...params) as T | undefined;
  }
  async execute(sql: string, params: SqlValue[] = []) {
    const r = this.db.prepare(sql).run(...params);
    return { changes: Number(r.changes) };
  }
  async close() {
    this.db.close();
  }
}

/**
 * Postgres adapter. `pg` is an optional dependency: `npm i pg` when a profile uses postgres://.
 * Placeholders are written as `?` in tests and translated to $1, $2 … here.
 */
class PostgresClient implements DbClient {
  readonly kind = 'postgres';
  constructor(
    private readonly pool: {
      query: (sql: string, params?: unknown[]) => Promise<{ rows: SqlRow[]; rowCount: number | null }>;
      end: () => Promise<void>;
    },
  ) {}

  private tr(sql: string) {
    let i = 0;
    return sql.replace(/\?/g, () => `$${++i}`);
  }
  async query<T extends SqlRow>(sql: string, params: SqlValue[] = []) {
    return (await this.pool.query(this.tr(sql), params)).rows as T[];
  }
  async one<T extends SqlRow>(sql: string, params: SqlValue[] = []): Promise<T | undefined> {
    return (await this.query<T>(sql, params))[0];
  }
  async execute(sql: string, params: SqlValue[] = []) {
    return { changes: (await this.pool.query(this.tr(sql), params)).rowCount ?? 0 };
  }
  async close() {
    await this.pool.end();
  }
}

export async function connectDb(url: string): Promise<DbClient> {
  if (!url) throw new Error('No DB_URL configured for this environment; DB checks are unavailable.');
  if (url.startsWith('sqlite:')) {
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(path.resolve(url.slice('sqlite:'.length)));
    db.exec('PRAGMA busy_timeout = 5000;');
    return new SqliteClient(db);
  }
  if (/^postgres(ql)?:\/\//.test(url)) {
    const moduleName = 'pg';
    const pg = (await import(moduleName).catch(() => {
      throw new Error('DB_URL is postgres but the "pg" package is not installed. Run: npm i pg');
    })) as {
      default: { Pool: new (o: { connectionString: string; max: number }) => ConstructorParameters<typeof PostgresClient>[0] };
    };
    return new PostgresClient(new pg.default.Pool({ connectionString: url, max: 2 }));
  }
  throw new Error(`Unsupported DB_URL scheme: ${url}`);
}
