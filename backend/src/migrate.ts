import pg from "pg";
import { migrationSql } from "./migration.js";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
try {
  await pool.query(migrationSql);
  console.log("Migration 001 applied");
} finally {
  await pool.end();
}
