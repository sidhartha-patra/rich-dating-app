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

test("development sign-in rejects minors and gives adult users an opaque session", async () => {
  const minor = await fetch(`${base}/auth/dev`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "minor@example.test", adult: false }),
  });
  assert.equal(minor.status, 403);
  assert.deepEqual(await minor.json(), { error: "adults_only" });

  const adult = await fetch(`${base}/auth/dev`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "adult@example.test", adult: true }),
  });
  assert.equal(adult.status, 200);
  const body = await adult.json() as { token: string; user: { id: string } };
  assert.ok(body.token.length > 30);
  assert.ok(body.user.id);
  assert.equal((body.user as { email?: string }).email, undefined);
});

test("refresh tokens rotate once and old tokens are rejected", async () => {
  const login = await fetch(`${base}/auth/dev`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "refresh@example.test", adult: true }) });
  const first = await login.json() as { token: string; refreshToken: string };
  assert.ok(first.refreshToken);
  const refresh = () => fetch(`${base}/auth/refresh`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ refreshToken: first.refreshToken }) });
  const rotated = await refresh();
  assert.equal(rotated.status, 200);
  const second = await rotated.json() as { token: string; refreshToken: string };
  assert.notEqual(second.refreshToken, first.refreshToken);
  assert.equal((await refresh()).status, 401);
});
