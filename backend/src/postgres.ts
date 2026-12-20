import { collections } from "./store.js";
import type { Collection, Store } from "./store.js";

export interface QueryExecutor {
  query(text: string, values?: unknown[]): Promise<{ rows: Array<Record<string, unknown>> }>;
}

export class PostgresStore implements Store {
  constructor(private client: QueryExecutor) {}

  private table(collection: Collection): string {
    if (!collections.includes(collection)) throw new Error("invalid_collection");
    return `"${collection}"`;
  }

  async get<T>(collection: Collection, id: string): Promise<T | undefined> {
    const result = await this.client.query(`SELECT data FROM ${this.table(collection)} WHERE id = $1`, [id]);
    return result.rows[0]?.data as T | undefined;
  }

  async list<T>(collection: Collection): Promise<T[]> {
    const result = await this.client.query(`SELECT data FROM ${this.table(collection)} ORDER BY created_at, id`);
    return result.rows.map(row => row.data as T);
  }

  async set<T>(collection: Collection, id: string, value: T): Promise<void> {
    await this.client.query(`INSERT INTO ${this.table(collection)} (id, data) VALUES ($1, $2::jsonb) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data`, [id, JSON.stringify(value)]);
  }

  async delete(collection: Collection, id: string): Promise<void> {
    await this.client.query(`DELETE FROM ${this.table(collection)} WHERE id = $1`, [id]);
  }

  async take<T>(collection: Collection, id: string): Promise<T | undefined> {
    const result = await this.client.query(`DELETE FROM ${this.table(collection)} WHERE id = $1 RETURNING data`, [id]);
    return result.rows[0]?.data as T | undefined;
  }
}
