# Architecture and evidence-backed decisions

## Runtime

- `android/`: native Kotlin/Compose, Hilt DI, Room offline outbox, encrypted session storage, OkHttp REST/WebSocket, and FCM receiver hook. API 36 target; min 26.
- `backend/`: TypeScript/Node 22, REST plus WebSocket, JWT access and rotating refresh tokens, PostgreSQL JSONB-backed logical tables, optional Redis event fanout.
- `web-legal/`: public deletion request, privacy and child-safety page; same service as the API.

## Product decisions

1. Separate dating from community RSVPs. The supplied independent UX portfolio suggests intent separation; it is not a controlled production experiment.
2. Use three guided prompts and a capped daily drop. The supplied designer case study reports ~60% initial meme swiping and ~15% shortcut daily revenue; these are designer-reported, not independent causal results.
3. Rank inbox by explainable intent, not a public score. The independent inbox portfolio proposed ranking; it does not validate our weights.
4. Use freemium initially. RevenueCat 2026 cross-category data reports 10.7% hard vs 2.1% freemium D35 conversion and 31% Google Play billing cancellations; it is not proof that a hard paywall suits a new two-sided marketplace.
5. Schmooze's Apple and Google store notices confirm the app would stop functioning after 1 Dec 2026 following an agreement to acquire its AI. They do not establish a reachable Hyderabad cohort. Do not scrape or contact former users.

## Operational boundaries

- Production requires PostgreSQL and a 32+ character JWT secret. `STORE=memory` is explicitly for development/testing only.
- The public deletion form records a verified-ownership workflow; it does not auto-delete based only on an email. The admin completion endpoint requires `ADMIN_TOKEN`.
- Inactivity erasure jobs have a 48-hour warning hook. The scheduler does not claim a notice was sent unless a notification provider is supplied; explicit account deletion is separate.
- Billing verification is a provider hook: `GET /subscriptions` reports free/active/grace/account-hold state; `POST /subscriptions/verify` returns 503 when not configured. No purchase token is stored or logged.
- Analytics is optional and consent-gated; the cohort SQL is in `backend/queries/cohorts.sql`.
- `scripts/check_16kb.py` inspects ELF LOAD alignments for arm64/x86_64 in an APK.
