# Payment-report retry: local candidate, 9 December 2026

Package70 is based on `e01d8f3` and the preserved Claude commit `ff71ab7`.
The owner transferred remaining work to Codex; no Claude CLI or subscription
is needed for continuation. This candidate has not been pushed or deployed.

The original daily email/recipient guard ran before storage. A failed write
therefore blocked the reporter for24hours, and a summary read failure could
hide a successfully stored report from its author. The candidate preserves
the guard on saved/unknown outcomes and isolates the post-save summary read.

Two additional correctness boundaries matter:

- A GET404 after a PUT timeout/5xx does not fence a still-pending write.
  Only a closed list of explicit service rejections, with matching status
  and SDK metadata proving exactly one attempt, plus an absent read-back,
  permits release. Missing metadata, an earlier retry or an unknown failure
  keeps the guard. A report actually found at its own key can still complete.
- Releasable guards carry a random owner receipt. Release atomically compares
  that value before deletion. Delayed/retried release cannot delete a newly
  acquired guard. Existing Redis value1 guards remain respected until their
  original TTL. Unrelated permanent `claimOnce` users keep their old contract.

When Upstash is configured, ambiguous/unavailable acquisition fails closed
with503 `duplicate_guard_unavailable`; it cannot grant a separate memory
guard. Memory mode is used only when Upstash is not configured. Release
failure returns `canRetry:false`. Session/hour/day quotas remain consumed;
the next legitimate submit needs another challenge.

This is a conservative failure correction, not full submit idempotency.
Ambiguous writes can still leave an uncertain result and a retained daily
guard. Guaranteed recovery of those cases needs a separately designed stable
submission identity; do not promise safe automatic POST retries to the bot.

Validation:919 repository tests, types and self-host build; targeted real-route
fault tests, real Redis7.0.15 on a private WSL Unix socket, actual Upstash1.37.0
SDK over loopback, and mutations reopening late-PUT/stale-owner defects.
No production objects/Redis keys/emails were created. Production Upstash is
configured, so a release must still verify its needed EVAL/GET/DEL permissions
using an isolated approved probe, prepare the exact image and preserve rollback.

Evidence: `review/70-report-retry-20261128/CODEX-TAKEOVER-20261209.md` outside Git.

Release preparation stopped the first image because the floating node:22-alpine
tag moved from production22.23.5 to22.24.0. Both build/runtime stages now pin
the official22.23.5-alpine3.24 multi-architecture digest1314fb30…88481a.
Preparation/activation retain their exact environment comparison; no exception
for an unreviewed Node upgrade is added. The same Node version is retained,
and the actual built image must pass the full private QA again.
