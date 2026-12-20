import pg from "pg";
import { createApplication } from "./server.js";
import { PostgresStore } from "./postgres.js";
import { RedisBus } from "./bus.js";

const memory = process.env.STORE === "memory";
if (!memory && !process.env.DATABASE_URL) throw new Error("DATABASE_URL is required unless STORE=memory is explicit");
if (!memory && (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32)) throw new Error("JWT_SECRET must be at least 32 characters in production");
const pool = process.env.DATABASE_URL ? new pg.Pool({ connectionString: process.env.DATABASE_URL }) : undefined;
const bus = process.env.REDIS_URL ? new RedisBus(process.env.REDIS_URL) : undefined;
if (bus) await bus.connect();
const application = createApplication({
  store: memory ? "memory" : "postgres",
  storage: pool ? new PostgresStore(pool) : undefined,
  devAuth: process.env.ALLOW_DEV_AUTH === "true",
  secret: process.env.JWT_SECRET,
  googleClientId: process.env.GOOGLE_CLIENT_ID,
  adminToken: process.env.ADMIN_TOKEN,
  supportEmail: process.env.SUPPORT_EMAIL,
  bus,
});
const port = Number(process.env.PORT ?? 8080);
await application.listen(port, "0.0.0.0");
console.log(`rich-dating listening on ${port}`);
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, async () => {
  await application.close();
  if (bus) await bus.close();
  if (pool) await pool.end();
  process.exit(0);
});
