import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createApplication } from "../src/server.js";

let application: ReturnType<typeof createApplication>;
let base: string;

before(async () => {
  application = createApplication({ store: "memory", devAuth: true });
  await application.listen(0);
  base = `http://127.0.0.1:${application.port}`;
});
after(async () => application.close());

async function call(path: string, token?: string, body?: unknown, method = "POST") {
  return fetch(`${base}${path}`, {
    method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function adult(email: string) {
  const result = await call("/auth/dev", undefined, { email, adult: true });
  return (await result.json() as { token: string; user: { id: string } });
}

test("consent and three prompts unlock stable capped daily introductions", async () => {
  const alice = await adult("alice@example.test");
  assert.equal((await call("/drops", alice.token, undefined, "GET")).status, 403);
  assert.equal((await call("/consent", alice.token, { noticeVersion: "2026-12", purposes: { dating: true, analytics: false } })).status, 200);
  assert.equal((await call("/drops", alice.token, undefined, "GET")).status, 403);
  const prompts = { weekend: "Board games", food: "Biryani", values: "Kindness" };
  assert.equal((await call("/profile", alice.token, { displayName: "Alice", intent: "relationship", prompts }, "PUT")).status, 200);

  for (let i = 0; i < 10; i++) {
    const user = await adult(`person${i}@example.test`);
    assert.equal((await call("/consent", user.token, { noticeVersion: "2026-12", purposes: { dating: true } })).status, 200);
    assert.equal((await call("/profile", user.token, { displayName: `Person ${i}`, intent: "relationship", prompts }, "PUT")).status, 200);
  }

  const first = await call("/drops", alice.token, undefined, "GET");
  assert.equal(first.status, 200);
  const data = await first.json() as { cap: number; candidates: Array<{ userId: string; displayName: string }> };
  assert.equal(data.cap, 8);
  assert.equal(data.candidates.length, 8);
  assert.equal(data.candidates.some(candidate => candidate.userId === alice.user.id), false);
  assert.equal((await (await call("/drops", alice.token, undefined, "GET")).json() as { candidates: unknown[] }).candidates.length, 8);
  const blocked = data.candidates[0]!.userId;
  assert.equal((await call("/blocks", alice.token, { targetId: blocked })).status, 200);
  const afterBlock = await (await call("/drops", alice.token, undefined, "GET")).json() as { candidates: Array<{ userId: string }> };
  assert.equal(afterBlock.candidates.some(candidate => candidate.userId === blocked), false);
});
