import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createApplication } from "../src/server.js";

let application: ReturnType<typeof createApplication>;
let base: string;
before(async () => { application = createApplication({ store: "memory", devAuth: true }); await application.listen(0); base = `http://127.0.0.1:${application.port}`; });
after(async () => application.close());

async function call(path: string, token?: string, body?: unknown, method = "POST") {
  return fetch(`${base}${path}`, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}

test("relationship exits suppress win-back and deletion revokes access and removes profile data", async () => {
  const user = await (await call("/auth/dev", undefined, { email: "delete@example.test", adult: true })).json() as { token: string; user: { id: string } };
  await call("/consent", user.token, { noticeVersion: "v1", purposes: { dating: true } });
  await call("/profile", user.token, { displayName: "Delete Me", intent: "relationship", prompts: { weekend: "a", food: "b", values: "c" } }, "PUT");
  assert.equal((await call("/account/exit", user.token, { reason: "found_relationship" })).status, 200);
  assert.equal((await (await call("/me", user.token, undefined, "GET")).json() as { winbackSuppressed: boolean }).winbackSuppressed, true);
  const request = await (await call("/delete-account", undefined, { email: "uninstalled@example.test" })).json() as { requestId: string };
  assert.ok(request.requestId);
  assert.equal((await call("/account", user.token, undefined, "DELETE")).status, 200);
  assert.equal((await call("/me", user.token, undefined, "GET")).status, 401);
  assert.equal((await call("/profile", user.token, { displayName: "Again", intent: "relationship", prompts: { weekend: "a", food: "b", values: "c" } }, "PUT")).status, 401);
});
