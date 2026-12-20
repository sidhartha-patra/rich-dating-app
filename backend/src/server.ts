import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { WebSocket, WebSocketServer } from "ws";
import { readFileSync } from "node:fs";
import { Auth } from "./auth.js";
import { MemoryStore } from "./store.js";
import type { Store } from "./store.js";
import { communityEvents, localDay, promptDefinitions } from "./domain.js";
import type { AnalyticsEvent, Block, Candidate, Consent, DeletionRequest, Drop, ErasureJob, Match, Message, Profile, Report, Rsvp, Subscription, User } from "./domain.js";
import { rankCandidates, rankMatches } from "./ranking.js";
import type { EventBus } from "./bus.js";

export interface ApplicationOptions {
  store?: "memory" | "postgres";
  devAuth?: boolean;
  secret?: string;
  storage?: Store;
  googleClientId?: string;
  verifyGoogle?: (token: string) => Promise<{ sub: string; email?: string } | undefined>;
  bus?: EventBus;
  adminToken?: string;
  supportEmail?: string;
  verifyPurchase?: (token: string, productId: string) => Promise<{ state: Subscription["state"]; expiresAt?: string }>;
}

class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

function json(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  response.end(JSON.stringify(body));
}

async function readJson(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const value = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += value.length;
    if (size > 65536) throw new ApiError(413, "payload_too_large");
    chunks.push(value);
  }
  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString());
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
    return parsed as Record<string, unknown>;
  } catch {
    throw new ApiError(400, "invalid_json");
  }
}

export function createApplication(options: ApplicationOptions = {}) {
  const storage = options.storage ?? new MemoryStore();
  const auth = new Auth(options.secret);
  const sockets = new WebSocketServer({ noServer: true });
  const connections = new Map<string, Set<WebSocket>>();
  const messageTimes = new Map<string, number[]>();
  const origin = randomUUID();

  function deliver(userId: string, payload: unknown) {
    for (const socket of connections.get(userId) ?? []) if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(payload));
  }

  async function googleIdentity(token: string) {
    if (options.verifyGoogle) return options.verifyGoogle(token);
    if (!options.googleClientId) throw new ApiError(503, "google_signin_not_configured");
    const response = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(token)}`);
    if (!response.ok) return undefined;
    const data = await response.json() as { sub?: string; aud?: string; iss?: string; exp?: string; email?: string };
    if (!data.sub || data.aud !== options.googleClientId || !["accounts.google.com", "https://accounts.google.com"].includes(data.iss ?? "") || !data.exp || Number(data.exp) <= Date.now() / 1000) return undefined;
    return { sub: data.sub, ...(data.email ? { email: data.email } : {}) };
  }

  async function issueRefresh(userId: string) {
    const token = randomBytes(32).toString("base64url");
    const key = createHash("sha256").update(token).digest("hex");
    await storage.set("refresh_tokens", key, { id: key, userId, expiresAt: Date.now() + 30 * 24 * 60 * 60 * 1000 });
    return token;
  }

  function publish(userId: string, data: unknown) {
    deliver(userId, data);
    if (options.bus) void options.bus.publish({ origin, userId, payload: data }).catch(error => console.error("event_publish_failed", error instanceof Error ? error.message : "unknown"));
  }

  options.bus?.subscribe(envelope => { if (envelope.origin !== origin) deliver(envelope.userId, envelope.payload); });

  function matchId(a: string, b: string) {
    return createHash("sha256").update([a, b].sort().join(":")).digest("hex").slice(0, 32);
  }

  async function isBlocked(a: string, b: string) {
    return Boolean(await storage.get<Block>("blocks", `${a}:${b}`) ?? await storage.get<Block>("blocks", `${b}:${a}`));
  }

  async function memberMatch(id: string, user: User) {
    const match = await storage.get<Match>("matches", id);
    if (!match?.matched || !match.users.includes(user.id)) throw new ApiError(404, "not_found");
    if (await isBlocked(match.users[0]!, match.users[1]!)) throw new ApiError(403, "blocked");
    return match;
  }

  async function eraseUser(user: User) {
    const owned = ["profiles", "drops", "drop_candidates", "consent_records", "subscriptions", "analytics_events", "ranking_decisions", "erasure_jobs", "refresh_tokens", "mixer_rsvps"] as const;
    for (const collection of owned) {
      for (const item of await storage.list<{ id: string; userId?: string }>(collection)) {
        if (item.userId === user.id || item.id.startsWith(`${user.id}:`)) await storage.delete(collection, item.id);
      }
    }
    for (const identity of await storage.list<{ userId: string }>("identities")) {
      if (identity.userId === user.id) {
        // Identity IDs are email hashes; locate the key through the stored list without exposing it.
        const key = (identity as { key?: string }).key;
        if (key) await storage.delete("identities", key);
      }
    }
    for (const match of await storage.list<Match>("matches")) if (match.users.includes(user.id)) await storage.delete("matches", match.id);
    for (const message of await storage.list<Message>("messages")) if (message.senderId === user.id) await storage.delete("messages", message.id);
    for (const block of await storage.list<Block>("blocks")) if (block.blockerId === user.id || block.targetId === user.id) await storage.delete("blocks", block.id);
    for (const report of await storage.list<Report>("reports")) if (report.reporterId === user.id) await storage.delete("reports", report.id);
    await storage.set<User>("users", user.id, { id: user.id, adult: true, createdAt: user.createdAt, deletedAt: new Date().toISOString() });
  }

  function admin(request: IncomingMessage) {
    if (!options.adminToken || request.headers.authorization !== `Bearer ${options.adminToken}`) throw new ApiError(401, "unauthorized");
  }

  function legal(response: ServerResponse, page: string) {
    const html = readFileSync(new URL("../../web-legal/index.html", import.meta.url), "utf8").replaceAll("__SUPPORT_EMAIL__", options.supportEmail ?? "Not configured; use in-app reporting for sensitive issues.");
    if (page !== "index") {
      response.writeHead(302, { location: `/delete-account#${page}` });
      response.end();
      return;
    }
    response.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" });
    response.end(html);
  }

  async function authorized(request: IncomingMessage): Promise<User> {
    const header = request.headers.authorization;
    const session = auth.verify(header?.startsWith("Bearer ") ? header.slice(7) : undefined);
    if (!session) throw new ApiError(401, "unauthorized");
    const user = await storage.get<User>("users", session.sub);
    if (!user || !user.adult || user.deletedAt) throw new ApiError(401, "unauthorized");
    return user;
  }

  async function hasConsent(userId: string): Promise<boolean> {
    const value = await storage.get<Consent>("consent_records", `${userId}:dating`);
    return Boolean(value?.grantedAt && !value.withdrawnAt);
  }

  async function readyProfile(user: User): Promise<Profile> {
    if (!await hasConsent(user.id)) throw new ApiError(403, "dating_consent_required");
    const profile = await storage.get<Profile>("profiles", user.id);
    if (!profile || promptDefinitions.some(prompt => !profile.prompts[prompt.id])) throw new ApiError(403, "profile_incomplete");
    return profile;
  }

  const server = createServer(async (request, response) => {
    try {
      if (request.url === "/health" && request.method === "GET") {
        json(response, 200, { status: "ok", service: "rich-dating" });
        return;
      }
      if (request.method === "GET" && ["/delete-account", "/privacy", "/child-safety"].includes(request.url ?? "")) {
        legal(response, request.url === "/delete-account" ? "index" : request.url!.slice(1));
        return;
      }
      if (request.url === "/auth/dev" && request.method === "POST") {
        if (!options.devAuth) throw new ApiError(404, "not_found");
        const body = await readJson(request);
        if (body.adult === false) throw new ApiError(403, "adults_only");
        if (body.adult !== true) throw new ApiError(400, "adult_attestation_required");
        if (typeof body.email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)) throw new ApiError(400, "valid_email_required");
        const key = createHash("sha256").update(body.email.toLowerCase()).digest("hex");
        let identity = await storage.get<{ userId: string; key: string }>("identities", key);
        if (identity && (await storage.get<User>("users", identity.userId))?.deletedAt) identity = undefined;
        if (!identity) {
          identity = { userId: randomUUID(), key };
          await storage.set("identities", key, identity);
          await storage.set<User>("users", identity.userId, { id: identity.userId, adult: true, createdAt: new Date().toISOString() });
        }
        const user = await storage.get<User>("users", identity.userId);
        if (!user) throw new ApiError(404, "not_found");
        json(response, 200, { token: auth.issue(user.id), refreshToken: await issueRefresh(user.id), user: { id: user.id } });
        return;
      }
      if (request.url === "/auth/google" && request.method === "POST") {
        const body = await readJson(request);
        if (body.adult === false) throw new ApiError(403, "adults_only");
        if (body.adult !== true) throw new ApiError(400, "adult_attestation_required");
        if (typeof body.idToken !== "string" || body.idToken.length > 8000) throw new ApiError(401, "unauthorized");
        const identity = await googleIdentity(body.idToken);
        if (!identity) throw new ApiError(401, "unauthorized");
        const key = `google:${identity.sub}`;
        let stored = await storage.get<{ userId: string; key: string }>("identities", key);
        if (stored && (await storage.get<User>("users", stored.userId))?.deletedAt) stored = undefined;
        if (!stored) {
          stored = { userId: randomUUID(), key };
          await storage.set("identities", key, stored);
          await storage.set<User>("users", stored.userId, { id: stored.userId, adult: true, createdAt: new Date().toISOString() });
        }
        json(response, 200, { token: auth.issue(stored.userId), refreshToken: await issueRefresh(stored.userId), user: { id: stored.userId } });
        return;
      }
      if (request.url === "/auth/refresh" && request.method === "POST") {
        const body = await readJson(request);
        if (typeof body.refreshToken !== "string" || body.refreshToken.length > 200) throw new ApiError(401, "unauthorized");
        const key = createHash("sha256").update(body.refreshToken).digest("hex");
        const stored = await storage.take<{ userId: string; expiresAt: number }>("refresh_tokens", key);
        if (!stored || stored.expiresAt <= Date.now()) throw new ApiError(401, "unauthorized");
        const user = await storage.get<User>("users", stored.userId);
        if (!user || user.deletedAt) throw new ApiError(401, "unauthorized");
        json(response, 200, { token: auth.issue(user.id), refreshToken: await issueRefresh(user.id) });
        return;
      }
      if (request.url === "/prompts" && request.method === "GET") {
        json(response, 200, { prompts: promptDefinitions });
        return;
      }
      if (request.url === "/events" && request.method === "GET") {
        json(response, 200, { events: communityEvents });
        return;
      }
      const eventRoute = request.url?.match(/^\/events\/([a-z-]+)\/rsvp$/);
      if (eventRoute && request.method === "POST") {
        const user = await authorized(request);
        if (!communityEvents.some(event => event.id === eventRoute[1])) throw new ApiError(404, "not_found");
        const body = await readJson(request);
        if (typeof body.attending !== "boolean") throw new ApiError(400, "attending_required");
        const id = `${user.id}:${eventRoute[1]}`;
        await storage.set<Rsvp>("mixer_rsvps", id, { id, userId: user.id, eventId: eventRoute[1]!, attending: body.attending, updatedAt: new Date().toISOString() });
        json(response, 200, { attending: body.attending });
        return;
      }
      if (request.url === "/me" && request.method === "GET") {
        const user = await authorized(request);
        const profile = await storage.get<Profile>("profiles", user.id);
        if (!user.lastActiveAt || Date.now() - Date.parse(user.lastActiveAt) > 60 * 60 * 1000) await storage.set("users", user.id, { ...user, lastActiveAt: new Date().toISOString() });
        json(response, 200, { id: user.id, consent: await hasConsent(user.id), profile: profile ?? null, winbackSuppressed: Boolean(user.winbackSuppressed) });
        return;
      }
      if (request.url === "/account/exit" && request.method === "POST") {
        const user = await authorized(request);
        const body = await readJson(request);
        if (typeof body.reason !== "string" || !["found_relationship", "taking_break", "bad_experience", "other"].includes(body.reason)) throw new ApiError(400, "exit_reason_invalid");
        const updated = { ...user, exitReason: body.reason, winbackSuppressed: body.reason === "found_relationship" };
        await storage.set("users", user.id, updated);
        json(response, 200, { reason: body.reason, winbackSuppressed: updated.winbackSuppressed });
        return;
      }
      if (request.url === "/account" && request.method === "DELETE") {
        const user = await authorized(request);
        await eraseUser(user);
        json(response, 200, { deleted: true });
        return;
      }
      if (request.url === "/delete-account" && request.method === "POST") {
        const body = await readJson(request);
        if (typeof body.email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)) throw new ApiError(400, "valid_email_required");
        const id = randomUUID();
        await storage.set<DeletionRequest>("deletion_requests", id, { id, email: body.email.toLowerCase(), status: "pending", createdAt: new Date().toISOString() });
        json(response, 200, { requestId: id, status: "pending_verification" });
        return;
      }
      if (request.url === "/admin/deletion-requests" && request.method === "GET") {
        admin(request);
        json(response, 200, { requests: await storage.list<DeletionRequest>("deletion_requests") });
        return;
      }
      const deletionRoute = request.url?.match(/^\/admin\/deletion-requests\/([a-f0-9-]{36})\/complete$/);
      if (deletionRoute && request.method === "POST") {
        admin(request);
        const requestData = await storage.get<DeletionRequest>("deletion_requests", deletionRoute[1]!);
        if (!requestData) throw new ApiError(404, "not_found");
        const body = await readJson(request);
        if (typeof body.userId !== "string") throw new ApiError(400, "verified_user_id_required");
        const user = await storage.get<User>("users", body.userId);
        if (!user) throw new ApiError(404, "not_found");
        await eraseUser(user);
        await storage.set("deletion_requests", requestData.id, { ...requestData, status: "completed" });
        json(response, 200, { completed: true });
        return;
      }
      if (request.url === "/admin/erasure-jobs" && request.method === "POST") {
        admin(request);
        const body = await readJson(request);
        if (typeof body.userId !== "string" || !await storage.get("users", body.userId)) throw new ApiError(400, "user_invalid");
        const id = `${body.userId}:inactivity`;
        const eraseAt = Date.now() + 48 * 60 * 60 * 1000;
        const job: ErasureJob = { id, userId: body.userId, eraseAt: new Date(eraseAt).toISOString(), noticeAt: new Date().toISOString() };
        await storage.set("erasure_jobs", id, job);
        json(response, 200, job);
        return;
      }
      if (request.url === "/subscriptions" && request.method === "GET") {
        const user = await authorized(request);
        const subscription = await storage.get<Subscription>("subscriptions", user.id);
        json(response, 200, { entitlement: subscription?.state === "active" || subscription?.state === "grace_period" ? "active" : "free", state: subscription?.state ?? "free", billingConfigured: Boolean(options.verifyPurchase) });
        return;
      }
      if (request.url === "/subscriptions/verify" && request.method === "POST") {
        const user = await authorized(request);
        if (!options.verifyPurchase) throw new ApiError(503, "billing_not_configured");
        const body = await readJson(request);
        if (typeof body.purchaseToken !== "string" || body.purchaseToken.length > 4096 || body.productId !== "rich_shortcut") throw new ApiError(400, "purchase_invalid");
        const result = await options.verifyPurchase(body.purchaseToken, body.productId);
        await storage.set<Subscription>("subscriptions", user.id, { id: user.id, userId: user.id, productId: body.productId, state: result.state, ...(result.expiresAt ? { expiresAt: result.expiresAt } : {}), updatedAt: new Date().toISOString() });
        json(response, 200, { state: result.state });
        return;
      }
      if (request.url === "/analytics" && request.method === "POST") {
        const user = await authorized(request);
        const consent = await storage.get<Consent>("consent_records", `${user.id}:analytics`);
        if (!consent?.grantedAt || consent.withdrawnAt) throw new ApiError(403, "analytics_consent_required");
        const body = await readJson(request);
        if (typeof body.name !== "string" || !["onboarding_step", "first_drop_unlocked", "prompt_completed", "opener_sent", "chat_mutual_3msg", "offline_mixer_rsvp", "exit_reason", "session_active"].includes(body.name)) throw new ApiError(400, "event_invalid");
        const fields: Record<string, string> = {};
        if (body.fields && typeof body.fields === "object" && !Array.isArray(body.fields)) for (const [key, value] of Object.entries(body.fields)) if (["step", "channel"].includes(key) && typeof value === "string" && value.length < 80) fields[key] = value;
        const id = randomUUID();
        await storage.set<AnalyticsEvent>("analytics_events", id, { id, userId: user.id, name: body.name, cohortId: user.createdAt.slice(0, 10), occurredAt: new Date().toISOString(), fields });
        json(response, 200, { recorded: true });
        return;
      }
      if (request.url === "/consent" && request.method === "POST") {
        const user = await authorized(request);
        const body = await readJson(request);
        if (typeof body.noticeVersion !== "string" || !body.noticeVersion.trim() || !body.purposes || typeof body.purposes !== "object" || Array.isArray(body.purposes)) throw new ApiError(400, "itemized_consent_required");
        const purposes = body.purposes as Record<string, unknown>;
        for (const [purpose, granted] of Object.entries(purposes)) {
          if (!["dating", "analytics"].includes(purpose) || typeof granted !== "boolean") throw new ApiError(400, "invalid_purpose");
          const key = `${user.id}:${purpose}`;
          const previous = await storage.get<Consent>("consent_records", key);
          const now = new Date().toISOString();
          await storage.set<Consent>("consent_records", key, { userId: user.id, purpose, noticeVersion: body.noticeVersion, grantedAt: granted ? previous?.grantedAt ?? now : undefined, withdrawnAt: granted ? undefined : now });
        }
        json(response, 200, { purposes });
        return;
      }
      if (request.url === "/profile" && request.method === "PUT") {
        const user = await authorized(request);
        if (!await hasConsent(user.id)) throw new ApiError(403, "dating_consent_required");
        const body = await readJson(request);
        if (typeof body.displayName !== "string" || body.displayName.trim().length < 2 || body.displayName.length > 40) throw new ApiError(400, "display_name_invalid");
        if (typeof body.intent !== "string" || !["relationship", "open_to_relationship", "exploring"].includes(body.intent)) throw new ApiError(400, "intent_invalid");
        if (!body.prompts || typeof body.prompts !== "object" || Array.isArray(body.prompts)) throw new ApiError(400, "prompts_required");
        const prompts = body.prompts as Record<string, unknown>;
        const answers: Record<string, string> = {};
        for (const prompt of promptDefinitions) {
          const value = prompts[prompt.id];
          if (typeof value !== "string" || !value.trim() || value.length > 160) throw new ApiError(400, "prompts_required");
          answers[prompt.id] = value.trim();
        }
        const profile: Profile = { userId: user.id, displayName: body.displayName.trim(), intent: body.intent, prompts: answers, locality: "Hyderabad", updatedAt: new Date().toISOString() };
        await storage.set("profiles", user.id, profile);
        json(response, 200, profile);
        return;
      }
      if (request.url === "/drops" && request.method === "GET") {
        const user = await authorized(request);
        const profile = await readyProfile(user);
        const date = localDay();
        const id = `${user.id}:${date}`;
        const existing = await storage.get<Drop>("drops", id);
        if (existing?.candidates.length) {
          const candidates: Candidate[] = [];
          for (const candidate of existing.candidates) if (!await isBlocked(user.id, candidate.userId)) candidates.push(candidate);
          const filtered = { ...existing, candidates };
          await storage.set("drops", id, filtered);
          json(response, 200, filtered);
          return;
        }
        const available: Profile[] = [];
        for (const candidate of await storage.list<Profile>("profiles")) {
          if (candidate.userId !== user.id && await hasConsent(candidate.userId) && !await isBlocked(user.id, candidate.userId)) available.push(candidate);
        }
        const candidates: Candidate[] = rankCandidates(profile, available);
        const drop: Drop = { id, userId: user.id, localDate: date, cap: 8, candidates };
        if (candidates.length) await storage.set("drops", id, drop);
        json(response, 200, drop);
        return;
      }
      if (request.url === "/matches" && request.method === "GET") {
        const user = await authorized(request);
        const matches = (await storage.list<Match>("matches")).filter(match => match.matched && match.users.includes(user.id));
        const visible = [];
        for (const match of matches) if (!await isBlocked(match.users[0]!, match.users[1]!)) visible.push(match);
        const profiles = new Map((await storage.list<Profile>("profiles")).map(profile => [profile.userId, profile]));
        json(response, 200, { matches: rankMatches(user.id, visible, await storage.list<Message>("messages"), profiles) });
        return;
      }
      if (request.url === "/matches" && request.method === "POST") {
        const user = await authorized(request);
        const body = await readJson(request);
        if (typeof body.targetId !== "string" || body.targetId === user.id || !await storage.get("users", body.targetId)) throw new ApiError(400, "target_invalid");
        if (await isBlocked(user.id, body.targetId)) throw new ApiError(403, "blocked");
        const id = matchId(user.id, body.targetId);
        const match = await storage.get<Match>("matches", id) ?? { id, users: [user.id, body.targetId].sort(), likes: [], matched: false, createdAt: new Date().toISOString() };
        if (!match.likes.includes(user.id)) match.likes.push(user.id);
        match.matched = match.likes.length === 2;
        await storage.set("matches", id, match);
        json(response, 200, { matched: match.matched, matchId: match.matched ? id : undefined });
        return;
      }
      const messagesRoute = request.url?.match(/^\/matches\/([a-f0-9]{32})\/messages$/);
      if (messagesRoute) {
        const user = await authorized(request);
        const match = await memberMatch(messagesRoute[1]!, user);
        if (request.method === "GET") {
          const messages = (await storage.list<Message>("messages")).filter(message => message.matchId === match.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
          json(response, 200, { messages });
          return;
        }
        if (request.method === "POST") {
          const body = await readJson(request);
          if (typeof body.clientMessageId !== "string" || !/^[A-Za-z0-9_.:-]{1,100}$/.test(body.clientMessageId)) throw new ApiError(400, "client_message_id_invalid");
          if (typeof body.text !== "string" || !body.text.trim() || body.text.length > 2000) throw new ApiError(400, "message_invalid");
          const id = createHash("sha256").update(`${match.id}:${user.id}:${body.clientMessageId}`).digest("hex");
          const prior = await storage.get<Message>("messages", id);
          if (prior) { json(response, 200, prior); return; }
          const now = Date.now();
          const times = (messageTimes.get(user.id) ?? []).filter(time => now - time < 30_000);
          if (times.length >= 10) throw new ApiError(429, "message_rate_limited");
          times.push(now);
          messageTimes.set(user.id, times);
          const message: Message = { id, matchId: match.id, senderId: user.id, clientMessageId: body.clientMessageId, text: body.text.trim(), createdAt: new Date(now).toISOString() };
          await storage.set("messages", id, message);
          for (const target of match.users) publish(target, { type: "message", matchId: match.id, message });
          json(response, 200, message);
          return;
        }
      }
      if (request.url === "/blocks" && request.method === "POST") {
        const user = await authorized(request);
        const body = await readJson(request);
        if (typeof body.targetId !== "string" || body.targetId === user.id || !await storage.get("users", body.targetId)) throw new ApiError(400, "target_invalid");
        const id = `${user.id}:${body.targetId}`;
        await storage.set<Block>("blocks", id, { id, blockerId: user.id, targetId: body.targetId, createdAt: new Date().toISOString() });
        json(response, 200, { blocked: true });
        return;
      }
      if (request.url === "/reports" && request.method === "POST") {
        const user = await authorized(request);
        const body = await readJson(request);
        if (typeof body.targetId !== "string" || body.targetId === user.id || !await storage.get("users", body.targetId)) throw new ApiError(400, "target_invalid");
        if (typeof body.reason !== "string" || !["harassment", "scam", "inappropriate", "minor", "other"].includes(body.reason)) throw new ApiError(400, "reason_invalid");
        if (body.detail !== undefined && (typeof body.detail !== "string" || body.detail.length > 500)) throw new ApiError(400, "detail_invalid");
        const id = randomUUID();
        await storage.set<Report>("reports", id, { id, reporterId: user.id, targetId: body.targetId, reason: body.reason, ...(typeof body.detail === "string" ? { detail: body.detail } : {}), createdAt: new Date().toISOString() });
        json(response, 200, { id });
        return;
      }
      throw new ApiError(404, "not_found");
    } catch (error) {
      if (error instanceof ApiError) json(response, error.status, { error: error.message });
      else {
        console.error("request_failed", error instanceof Error ? error.message : "unknown");
        json(response, 500, { error: "internal_error" });
      }
    }
  });

  server.on("upgrade", (request, socket, head) => {
    if (request.url !== "/ws") { socket.destroy(); return; }
    const header = request.headers.authorization;
    const session = auth.verify(header?.startsWith("Bearer ") ? header.slice(7) : undefined);
    if (!session) { socket.end("HTTP/1.1 401 Unauthorized\r\n\r\n"); return; }
    void storage.get<User>("users", session.sub).then(user => {
      if (!user || user.deletedAt) { socket.end("HTTP/1.1 401 Unauthorized\r\n\r\n"); return; }
      sockets.handleUpgrade(request, socket, head, webSocket => {
        const userSockets = connections.get(user.id) ?? new Set<WebSocket>();
        userSockets.add(webSocket);
        connections.set(user.id, userSockets);
        webSocket.on("close", () => { userSockets.delete(webSocket); if (!userSockets.size) connections.delete(user.id); });
        webSocket.on("error", () => webSocket.close());
      });
    }).catch(() => socket.destroy());
  });

  return {
    server,
    get port() {
      const address = server.address() as AddressInfo | null;
      return address?.port ?? 0;
    },
    listen(port: number, host = "127.0.0.1") {
      return new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, host, () => {
          server.off("error", reject);
          resolve();
        });
      });
    },
    close() {
      return new Promise<void>((resolve, reject) => {
        for (const client of sockets.clients) client.terminate();
        sockets.close();
        server.close(error => error ? reject(error) : resolve());
      });
    },
  };
}
