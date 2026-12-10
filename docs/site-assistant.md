# Guided site assistant (package 69)

Public launcher and `/assistant` in en/ru/es/fr/ar/zh. No LLM, assistant analytics,
new API routes, storage prefixes, credentials, moderation rules or rate-limit changes.
Question steps deliberately use an accessible group rather than an HTML form, so
the existing site's GA enhanced form measurement does not instrument assistant answers.
No custom assistant events/counters are emitted. Existing page analytics remains configured as before.
The pure script (`lib/assistant/script.ts`) is independent of React, browser storage and HTTP.
The browser controller is shared by the panel and page; it never shares state on the server.

Recipient search defaults to all countries/methods and preserves separate public matches.
Local phone/account searches require a country. Existing phone/Chime boundaries remain.
Crypto risk and incomplete coverage are independent; unavailable/malformed responses never mean safe.

Reports use the existing challenge → optional sequential uploads → report endpoint.
Turnstile is rendered only on final review. Its raw token is one use/5 minutes; the
signed app session is 10 minutes/5 uploads/1 report. Neither token is persisted.
Successful upload keys survive partial failure; selected File objects stay in memory.
Close does not cancel submission. Double send/edit/reset is blocked while sending.
Reload during the final POST, a lost response, 5xx, malformed receipt or used session
has an unknown outcome. No automatic resend is made. Package70's explicit
`report_not_saved` permits a fresh challenge/retry only with `canRetry:true`.
Other rate limits continue to apply. `duplicate_report` is an attempt, not proof of storage.

A successful report clears the conversation except its receipt, email and payment method.
If email failed, only `/verify-email` is retried for that report ID. A successful retry
updates the stored receipt; a delayed answer cannot overwrite a reset/new conversation.
Versioned tab storage expires after 24h; blocked storage is reported, not fatal.

Full-form handoff uses the existing `ledgerhound:payment-report-draft:v2` local draft,
never a URL fragment or query containing answers. The user confirms replacing a draft
and is told to reselect files. Amount/date/5000-character descriptions are retained.

Verification: real report handler with fake S3/email, model/concurrency/decoder tests,
full-form roundtrip, native-input regressions, locales/import-graph checks, local
browser stand with every API replaced, immutable no-network container QA, live read-only
acceptance. Production QA never submits a real report or sends a test email.
VPS-only deployment, pinned Node base, read-only/non-root/limits and package68 cache policy.
Rollback is the previous exact image; no data migration is needed.
