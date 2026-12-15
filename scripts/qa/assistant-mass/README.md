# Assistant report journeys

This tests the floating **Check or report** launcher, the actual conversation/controller and existing payment complaint routes. It does not insert synthetic accusations into the production bucket or deliver real email.

From a clean LedgerHound checkout with dependencies installed:

```powershell
npx vitest run tests/api/assistant-mass-journey.test.tsx
```

The first test performs 100 complete dialog submissions in a DOM test environment and 100 searches through that same dialog, across six locales, all 15 rails, eight categories, 11 sale channels and 20 recipient groups. It compares the persisted reports field by field, including 25 uploads, blank/zero amounts and long Unicode descriptions. Real server session signing, one-use checks, rate limits, duplicate protection, email verification, moderation, public thresholds, privacy and statistics run normally. Only the external CAPTCHA, email and S3 boundaries are replaced. Four additional tests exercise reused sessions, duplicates, CAPTCHA failure, verification-mail resend, lost POST response, storage failure and incomplete search.

Artifacts are written under `qa-output/assistant-100/<run>/reconciliation.json`, even if a check fails. A passing primary run has exactly 100 rows with both `stored` and `searchPassed`; additional failure probes are reported separately. The isolated in-memory store is emptied on completion.

For an additional HTTP/SDK proof, use an already-built self-host `.next` from the same application source and pass the successful reconciliation file:

```powershell
node scripts/qa/assistant-mass/run-http.mjs qa-output/assistant-100/<run>/reconciliation.json
```

This launches the actual production build on loopback with an allowlisted environment and fictional credentials. It replays the 100 exact UI-generated payloads, uploads 25 files over HTTP, verifies the stored JSON through the real AWS SDK, restarts the application, verifies the whole dataset survived, confirms email tokens and moderates/searches all 100 records. A local MailHub-shaped receiver captures all verification emails; a test-only preload supplies CAPTCHA responses. A socket/DNS guard refuses external access. The existing S3-compatible test server is shared with the earlier crypto database harness.

Expected reconciliation: **50 accepted, 30 rejected, 20 pending**; 15 identities with accepted reports, 10 public warnings and five warnings eligible for indexing. Reports in groups with fewer than three independent accepted and verified reporters remain private. The HTTP runner removes all objects from its own randomly named local bucket, verifies emptiness and stops its server processes.

Limitations: these are simulated people and storage/service boundaries, not 100 human browsers, a load benchmark, a live CAPTCHA challenge or a production S3/SMTP test. The HTTP proof complements the DOM UI journeys; it does not claim the component-to-route tests alone cover HTTP serialization. Production/browser smoke checks must not submit fictional allegations.
