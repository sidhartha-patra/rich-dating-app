import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createApplication } from "../src/server.js";

let application: ReturnType<typeof createApplication>;
let base: string;
before(async () => { application = createApplication({ store: "memory", devAuth: true }); await application.listen(0); base = `http://127.0.0.1:${application.port}`; });
after(async () => application.close());

test("community RSVP is a separate mode and never creates a dating match", async () => {
  const login = await (await fetch(`${base}/auth/dev`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "community@example.test", adult: true }) })).json() as { token: string };
  const headers = { "content-type": "application/json", authorization: `Bearer ${login.token}` };
  const events = await (await fetch(`${base}/events`)).json() as { events: Array<{ id: string; title: string }> };
  assert.ok(events.events.length);
  const rsvp = await fetch(`${base}/events/${events.events[0]!.id}/rsvp`, { method: "POST", headers, body: JSON.stringify({ attending: true }) });
  assert.equal(rsvp.status, 200);
  const matches = await (await fetch(`${base}/matches`, { headers })).json() as { matches: unknown[] };
  assert.deepEqual(matches.matches, []);
});
