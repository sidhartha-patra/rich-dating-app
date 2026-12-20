# Release checklist

- [ ] Set a production API URL and Google web client ID in Android Gradle properties.
- [ ] Configure Google Play account and app category; enable required minor blocking.
- [ ] Set a monitored support/child-safety contact and confirm the public deletion form.
- [ ] Configure FCM project and sender; test real mid-range OEM devices and battery settings.
- [ ] Configure Play product ID `rich_shortcut` and a server-side purchase verifier if enabling paid convenience.
- [ ] Run `npm ci`, `npm test`, `npm run typecheck`, `npm run build`.
- [ ] Run `./gradlew lintDebug assembleDebug testDebugUnitTest connectedDebugAndroidTest`.
- [ ] Run `python scripts/check_16kb.py android/app/build/outputs/apk/debug/app-debug.apk`.
- [ ] For covered personal accounts, keep at least 12 testers opted in continuously for 14 days; recruit 16-20 real adult testers.
- [ ] Review Google Play Data safety, child-safety standards, and India DPDP applicability with counsel.
- [ ] Provision PostgreSQL/Redis in an approved region with backups, secrets and spending controls; do not deploy automatically.
