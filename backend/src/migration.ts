import { readFileSync } from "node:fs";

export const migrationSql = readFileSync(new URL("../migrations/001_init.sql", import.meta.url), "utf8");
