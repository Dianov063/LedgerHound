# Daily owner digest

One combined, counts-only email covers reports received during the preceding calendar day in `America/New_York`. It includes both `scam-database/reports/` (crypto) and `non-crypto-scam-database/reports/` (payments). Pending and rejected reports are included as intake with their current status; the public warning threshold does not determine inclusion in this private operational summary.

The email shows the combined total and separate crypto/payment totals, statuses and categories. Crypto uses `pending/verified/rejected`; payments uses `pending/accepted/rejected`. Unknown statuses/categories are counted explicitly, without copying their potentially private values. Reporter email, recipient identifiers, descriptions, attachments and individual report IDs are excluded.

The existing settings remain `OWNER_DIGEST_ENABLED=true`, `OWNER_DIGEST_TO=dianovnyc@gmail.com` and `OWNER_DIGEST_SCHEDULE=on`; the cron job is due at 09:00 New York, including DST. `?dryRun=1` on the authenticated admin endpoint reads both intakes and returns counts without sending or freezing a message. If either listing, object read, JSON body or report timestamp fails, no partial or zero summary is sent.

The record stays at `scam-database/digests/owner-YYYY-MM-DD.json`. The frozen sender, recipients, content and provider idempotency key remain authoritative for retries. Previously frozen crypto-only pending records are retried unchanged; delivered records are not resent. Upgrading the application does not send a replacement email for an already delivered day. Newly created daily records include both sources, without a migration or new S3 write prefix.

For compatibility, the JSON digest's old top-level `byStatus`/`byCategory` fields continue to describe crypto reports. `total` and `reportsScanned` cover both intakes; `sources.crypto` and `sources.payments` contain the complete source-specific counters. Old frozen records have no `sources` and remain valid.
