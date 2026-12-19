# MailHub-only application email

LedgerHound owns message rendering and sends transactional messages through
MailHub `/api/v1/emails`. There is no secondary provider SDK or fallback sender.
`lib/email-message.ts` defines the application payload; `lib/mailhub-client.ts`
implements the shared HTTP boundary used by the website and the prepared MCP host.

## Runtime configuration

- `EMAIL_TRANSPORT=mailhub` (also the default).
- `MAILHUB_API_URL=https://api.hubmail.vip`.
- `MAILHUB_API_KEY`: backend secret; never expose it in a client bundle.
- `EMAIL_FROM=LedgerHound <noreply@ledgerhound.vip>`.
- `MAILHUB_TIMEOUT_MS=10000`: deadline covers headers and the response body.
- `OWNER_DIGEST_FROM` remains an optional override for the owner summary.

`log` is accepted only outside production. Unknown transport names stop delivery;
an old environment value never silently selects another service. The application
does not choose MailHub's downstream provider or modify its routing policy.
Reply parsing is bounded; errors omit the provider's message. Requests have no
automatic retry or cross-provider fallback. Attachments retain their bytes; an
oversized message may omit them only when its exact required download URL is
already in the frozen body.

## Existing delivery records

Report and pack retries keep their original content, recipients and idempotency
key. Only an explicit frozen `mailhub` transport can be retried. Missing or retired
transport markers need manual reconciliation against the original provider's
delivery evidence. Such paid jobs are parked in `webhook-jobs/manual-review/`.
Do not relabel or delete old records to force another send.

New owner-summary records include `transport: mailhub`. A pending record without
that marker is not sent or overwritten. A delivered record remains delivered,
including legacy records without a transport marker. The summary continues to
include payment and crypto complaints and keeps the configured recipient and
09:00 America/New_York schedule.

## Deployment boundary

Removing the old SDK locally does not switch the running VPS. Preparation must:

1. Read the current image, runtime selector, MailHub key presence, sender and
   pending delivery metadata without exposing secrets or complaint content.
2. Confirm the MailHub Application/domain and use a dedicated Sandbox/Test Sink
   for validation. Review one separately approved real test email before rollout.
3. Prepare a reviewed environment replacement and image as one transaction:
   MailHub selector/key and neutral sender, then readiness and delivery checks.
   Do not remove a still-active secret from the old running container early.
4. Preserve the old environment for audit and the old image for rollback. Prepare
   a MailHub-compatible rollback environment for that image: new frozen MailHub
   records must keep their transport. Roll back code and its reviewed environment
   together. Do not resend a completed summary or recreate completed jobs.
5. After acceptance, remove retired credentials from the active environment and
   document separately approved treatment of protected rollback copies.

No DNS, MailHub routing, paid plan or shared infrastructure change is implied.
