# LedgerHound Telegram bot, first version

Owner bot: @LedgerHoundBot. Private chats only, scripted, no LLM. Recipient lookup is a guided chat; the complaint button opens the existing payment form as a Telegram Web App. A second website link remains available for clients that cannot open Web Apps. The bot does not accept complaint evidence or pretend that pressing its button submits a report.

The form retains its actual client session, CAPTCHA, uploads, email verification, moderation and same S3 intake. No Telegram user is assigned a fabricated IP or automatically counted as an independent victim. Complaints therefore flow into the package77 combined daily digest without another migration. Recipient checking reads only public index/current public summaries and preserves separate countries/methods/counts and phone namespace rules. Read/limit failure is an unavailable check, never a safe/no-match result.

## Runtime

The existing VPS web process receives HTTPS POSTs at /api/telegram/webhook. No new domain, public port, container, Caddy rule or database service is needed. The feature is off by default. Enable only after the image is reviewed/prepared and secrets installed through the existing VPS release procedure.

Required secrets/configuration: TELEGRAM_BOT_ENABLED=true; TELEGRAM_BOT_ID=9201131167; TELEGRAM_BOT_TOKEN; separate random TELEGRAM_WEBHOOK_SECRET and TELEGRAM_STATE_SECRET of at least32characters; existing Upstash credentials and LEDGERHOUND_PUBLIC_ORIGIN. Never put tokens in source, report output, argv or URLs shown in logs. The initially pasted token is not used or stored; owner rotation via BotFather is pending.

The webhook secret is compared before parsing the update. Bodies are capped even when Content-Length is absent. Validate private chat ownership, numeric IDs and callback size. Only message/callback_query updates are registered, with max_connections=1 and pending updates retained. No group membership, broadcasts or user contacts are requested.

## State and replay

Per-actor keys use HMAC with the independent state secret; raw Telegram IDs and recipient queries are not persisted. The state contains language, filters, question revision/nonce and a small frozen reply. Conversation questions expire after20minutes; replay/delivery state expires after24hours. Recipient queries exist only while executing the read; result replies contain public masks/counts only. Messages sent to the bot still exist in Telegram; no claim is made to delete Telegram history.

Redis CAS atomically commits each update's state and frozen outgoing reply. Delivery has its own owner and CAS fence, preventing parallel sends and stale completion overwrites. Explicit Telegram throttling can retry the same frozen reply, bounded to four attempts. Lost/ambiguous send responses and expired delivery ownership become uncertain, never automatically resent. The user can recover with /start or /check. Telegram does not offer a general idempotency key for sendMessage: this conservative policy can leave an informational reply unconfirmed instead of risking duplicate sends. No report POST is retried or submitted by the webhook.

Shared state/limiting has no local-memory fallback. Redis failures and unknown CAS outcomes return503 for Telegram retry. A fresh handler/process reloads durable state. Per-actor recipient searches are limited60/hour, global6000/hour, with no analytics. Timeout-based fail-open limiter results are rejected. S3 request/body cancellation is passed through the existing public-search library for bot requests only; normal website callers retain their existing behavior.

## Setup after release approval

`node scripts/telegram/configure.mjs --plan` makes no network calls. --verify/--apply receive a small JSON object via stdin (token, botId, username, and webhookSecret for apply), never command-line arguments. The helper verifies getMe against the exact owner bot, refuses a foreign existing webhook, probes the enabled endpoint, localizes private-chat commands/descriptions, registers the webhook without dropping queued updates and reads its status back. Never run --apply before the VPS feature/configuration is ready.

Profile image: reuse the existing LedgerHound logo in public/logo-mark-transparent.png through BotFather; it is not uploaded automatically by setup. No generated or unrelated profile asset is required.

## Acceptance

Local100 bot conversations across six languages/payment methods, privacy gates and retries; webhook authentication, malformed/large updates, stale/cross-chat callbacks, concurrent delivery, lost results, storage refusal and actual cancellation of a stalled S3 body. Setup is tested with a fake Telegram API. Actual registration, Telegram Web App file/CAPTCHA behavior on mobile and a real owner pilot remain required after a rotated token is securely supplied. If the embedded client cannot complete the challenge, the website button provides the same protected form in the browser. No actual complaint/CAPTCHA is submitted during automated production smoke tests.

Before activation: preserve old image/rollback, site/digest/cron/blog checks, read-only/non-root/cache policy and other projects. Follow the VPS-only runbook and Actions budget. No Vercel or Claude dependency. Do not call this bot live based only on local tests or BotFather creation.

Official references: https://core.telegram.org/bots/api#setwebhook ; https://core.telegram.org/bots/api#inlinekeyboardbutton ; https://core.telegram.org/bots/features#botfather
