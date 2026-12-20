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

test("health reports readiness without exposing internal configuration", async () => {
  const response = await fetch(`${base}/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ok", service: "rich-dating" });
});

test("public deletion and child-safety pages are reachable without authentication", async () => {
  const deletion = await fetch(`${base}/delete-account`);
  assert.equal(deletion.status, 200);
  assert.match(await deletion.text(), /id="deletion-form"/);
  const safety = await fetch(`${base}/child-safety`, { redirect: "manual" });
  assert.equal(safety.status, 302);
  assert.equal(safety.headers.get("location"), "/delete-account#child-safety");
});
