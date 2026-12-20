import pg from "pg";
import { PostgresStore } from "./postgres.js";
import type { ErasureJob, User } from "./domain.js";
import type { Store } from "./store.js";

export async function runErasure(store: Store, notify?: (userId: string) => Promise<void>) {
  let pending = 0;
  let erased = 0;
  const now = Date.now();
  for (const job of await store.list<ErasureJob>("erasure_jobs")) {
    if (job.completedAt) continue;
    const user = await store.get<User>("users", job.userId);
    if (!user || user.deletedAt || (user.lastActiveAt && Date.parse(user.lastActiveAt) > Date.parse(job.noticeAt))) { await store.delete("erasure_jobs", job.id); continue; }
    if (!job.noticeSentAt && Date.parse(job.noticeAt) <= now) {
      if (!notify) { pending++; continue; }
      await notify(job.userId);
      job.noticeSentAt = new Date().toISOString();
      job.eraseAt = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
      await store.set("erasure_jobs", job.id, job);
      pending++;
      continue;
    }
    if (job.noticeSentAt && Date.parse(job.eraseAt) <= now) {
      await store.delete("profiles", user.id);
      await store.set("users", user.id, { id: user.id, adult: true, createdAt: user.createdAt, deletedAt: new Date().toISOString() });
      await store.set("erasure_jobs", job.id, { ...job, completedAt: new Date().toISOString() });
      erased++;
    }
  }
  return { pending, erased };
}

if (process.argv[1]?.endsWith("erasure.ts") || process.argv[1]?.endsWith("erasure.js")) {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  try { console.log(JSON.stringify(await runErasure(new PostgresStore(pool)))); } finally { await pool.end(); }
}
