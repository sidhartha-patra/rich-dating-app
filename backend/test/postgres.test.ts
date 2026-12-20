import assert from "node:assert/strict";
import { test } from "node:test";
import { newDb } from "pg-mem";
import { PostgresStore } from "../src/postgres.js";
import { migrationSql } from "../src/migration.js";

test("PostgreSQL store persists data and atomically consumes refresh tokens", async () => {
  const db = newDb();
  const pool = new (db.adapters.createPg().Pool)();
  await pool.query(migrationSql);
  const store = new PostgresStore({ query: async (text, values) => { const result = await pool.query(text, values); return { rows: result.rows as Array<Record<string, unknown>> }; } });
  await store.set("users", "alice", { id: "alice", adult: true });
  assert.deepEqual(await store.get("users", "alice"), { id: "alice", adult: true });
  assert.equal((await store.list("users")).length, 1);
  await store.set("refresh_tokens", "once", { userId: "alice" });
  assert.deepEqual(await store.take("refresh_tokens", "once"), { userId: "alice" });
  assert.equal(await store.take("refresh_tokens", "once"), undefined);
  await pool.end();
});
