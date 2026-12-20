import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import WebSocket from "ws";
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
  return fetch(`${base}${path}`, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}
async function user(email: string) {
  return await (await call("/auth/dev", undefined, { email, adult: true })).json() as { token: string; user: { id: string } };
}

test("mutual opt-in, idempotent messages, live delivery and blocking work through public seams", async () => {
  const alice = await user("alice-chat@example.test");
  const bob = await user("bob-chat@example.test");
  assert.equal((await call("/matches", alice.token, { targetId: bob.user.id })).status, 200);
  assert.equal((await (await call("/matches", bob.token, { targetId: alice.user.id })).json() as { matched: boolean }).matched, true);
  const matches = await (await call("/matches", alice.token, undefined, "GET")).json() as { matches: Array<{ id: string }> };
  const matchId = matches.matches[0]!.id;
  const socket = new WebSocket(`ws://127.0.0.1:${application.port}/ws`, { headers: { Authorization: `Bearer ${bob.token}` } });
  await new Promise<void>((resolve, reject) => { socket.once("open", resolve); socket.once("error", reject); });
  const received = new Promise<unknown>((resolve, reject) => {
    socket.once("message", data => resolve(JSON.parse(data.toString())));
    socket.once("error", reject);
  });
  const payload = { clientMessageId: "offline-1", text: "Hi Bob, board games this weekend?" };
  const sent = await call(`/matches/${matchId}/messages`, alice.token, payload);
  assert.equal(sent.status, 200);
  assert.equal((await sent.json() as { text: string }).text, payload.text);
  assert.equal((await received as { type: string }).type, "message");
  const retry = await (await call(`/matches/${matchId}/messages`, alice.token, payload)).json() as { id: string };
  const history = await (await call(`/matches/${matchId}/messages`, bob.token, undefined, "GET")).json() as { messages: Array<{ id: string }> };
  assert.equal(history.messages.length, 1);
  assert.equal(history.messages[0]!.id, retry.id);
  socket.close();
  assert.equal((await call("/blocks", bob.token, { targetId: alice.user.id })).status, 200);
  assert.equal((await call(`/matches/${matchId}/messages`, alice.token, { clientMessageId: "after-block", text: "no" })).status, 403);
});

test("inbox ranks a specific opener above a generic greeting", async () => {
  const alice = await user("rank-alice@example.test");
  const bob = await user("rank-bob@example.test");
  const carol = await user("rank-carol@example.test");
  for (const target of [bob, carol]) {
    await call("/matches", alice.token, { targetId: target.user.id });
    await call("/matches", target.token, { targetId: alice.user.id });
  }
  const matches = await (await call("/matches", alice.token, undefined, "GET")).json() as { matches: Array<{ id: string; users: string[] }> };
  const bobMatch = matches.matches.find(match => match.users.includes(bob.user.id))!;
  const carolMatch = matches.matches.find(match => match.users.includes(carol.user.id))!;
  await call(`/matches/${bobMatch.id}/messages`, bob.token, { clientMessageId: "generic", text: "hey" });
  await call(`/matches/${carolMatch.id}/messages`, carol.token, { clientMessageId: "specific", text: "I saw your board games prompt and I love Catan too" });
  const ranked = await (await call("/matches", alice.token, undefined, "GET")).json() as { matches: Array<{ id: string }> };
  assert.equal(ranked.matches[0]!.id, carolMatch.id);
});
