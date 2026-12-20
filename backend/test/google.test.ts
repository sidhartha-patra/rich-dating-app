import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createApplication } from "../src/server.js";

let application: ReturnType<typeof createApplication>;
let base: string;
before(async () => {
  application = createApplication({ store: "memory", verifyGoogle: async token => token === "valid" ? { sub: "google-subject", email: "google@example.test" } : undefined });
  await application.listen(0);
  base = `http://127.0.0.1:${application.port}`;
});
after(async () => application.close());

test("Google sign-in verifies the provider token and still requires adult attestation", async () => {
  const post = (idToken: string, adult: boolean) => fetch(`${base}/auth/google`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ idToken, adult }) });
  assert.equal((await post("invalid", true)).status, 401);
  assert.equal((await post("valid", false)).status, 403);
  const result = await post("valid", true);
  assert.equal(result.status, 200);
  assert.ok((await result.json() as { refreshToken: string }).refreshToken);
});
