# Rich Dating

Public MVP repository for an intent-first, 18+ native Android dating app with curated Hyderabad community connections. The app separates romantic introductions from community RSVPs and uses deterministic service-side matching; it does not call an external LLM at runtime.

## Run locally

Prerequisites: Node 22+, JDK 17, Android SDK API 36, and Docker Compose for PostgreSQL/Redis.

```powershell
cd backend
npm ci
npm test
npm run typecheck
npm run build
$env:STORE="memory"; $env:ALLOW_DEV_AUTH="true"; npm start
```

The development backend listens on `http://localhost:8080`. The Android emulator uses `http://10.0.2.2:8080`. Build/run Android with:

```powershell
cd android
.\gradlew.bat lintDebug assembleDebug testDebugUnitTest
```

Use Android Studio to run `app` on an API 36 emulator. `connectedDebugAndroidTest` runs the Compose age-gate test on a booted device. For a demo cohort, start the backend with `ALLOW_DEV_AUTH=true`, then run `node scripts/seed-demo.mjs` from the repository root. It creates eight synthetic adults with reserved `example.test` addresses; it does not create real accounts or contact people.

## PostgreSQL and Redis

```powershell
docker compose up -d postgres redis
cd backend
npm run build
$env:DATABASE_URL="postgres://richdating:local-only-change-me@localhost:5432/richdating"
npm run migrate
```

Then run the service with `DATABASE_URL`, `REDIS_URL` and `JWT_SECRET` from `.env.example` (copy to `.env` and set real values; do not commit it). Redis is optional for single-instance development and required for cross-instance WebSocket fanout. The Dockerfile builds the production service; `docker compose up --build` also starts it. The service does not auto-run migrations in production.

## Product and safety boundaries

- 18+ attestation gates all dating features; it is not identity verification. Google Play must also be configured to block minors.
- Daily introductions are capped at 8; no endless feed. Mutual opt-in is required before chat.
- The inbox ranks profile completeness, opener specificity, prompt overlap and reciprocal replies; it does not expose a public score.
- Chat includes a Room offline outbox, idempotent message IDs, reconnect/backoff, report/block and rate limits.
- Account deletion is available in-app and at `/delete-account`; the public form records a request for operator ownership verification. The operator endpoint is protected with `ADMIN_TOKEN`.
- Privacy and child-safety standards are at `/privacy` and `/child-safety`. Configure `SUPPORT_EMAIL` with a monitored address before public launch.
- Production Google Sign-In requires `GOOGLE_CLIENT_ID` and Android `-PgoogleWebClientId=...`. Development sign-in exists only in debug builds and must not be enabled in production.
- Selfie verification, FCM sender configuration, Play purchase verification and inactivity-notification delivery are explicit integration hooks, not enabled services. No real user data or credentials are bundled.
- Google Play API 36, 16 KB native alignment, account deletion, Data safety, child safety and closed-testing requirements are release gates, not claims of legal compliance.

See [architecture](docs/architecture.md), [source inventory](docs/sources.md), and [release checklist](docs/release-checklist.md).
