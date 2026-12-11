# Blog editor: sources, review and VPS publication

Panel: `/ru/blog-agent` (the same editor is available under the other locale paths).
Authentication remains the existing `ADMIN_PASSWORD` / `x-admin-key` gate. Every request
uses it, including research, suggestions, generation, copy-editing and translation.
The browser remembers the key in sessionStorage for the current tab session; a legacy
localStorage key is removed after successful login. The key is never part of a draft.

## Workflow

1. Choose a topic and category. Select 1–6 research results or enter a source title,
   URL and verified excerpt manually. Research uses the entered query/language;
   it does not automatically turn payment complaints into cryptocurrency searches.
   Empty successful results can broaden the date filter; provider failures are not retried.
2. Generate the English draft. The model may cite only supplied source URLs.
   It must not invent clients, case histories, credentials, numbers or docket IDs.
   This is a prompting/URL constraint, **not automatic verification of each claim**.
3. Read the entire article, nested blocks, sources and SEO metadata. Edit individual
   fields or use the validated JSON editor to add/remove blocks. Optional copy-editing
   replaces the old anti-AI/hot-takes pass; its output also requires a new review.
4. Explicitly approve English. Generate missing translations or retry one language.
   Completed languages survive a later failure. Translation must retain structure,
   metadata and URLs; it must not invent jurisdiction-specific examples.
5. Read and approve every translation. Editing English removes translations and all
   approvals; editing another language removes that language's approval.
6. Check whether the slug exists. Creating an existing slug refuses. Updating requires
   an explicit checkbox and the exact existing entry revision. A concurrent change
   requires a fresh review/preflight.
7. Save to GitHub, then manually check the publication on the site. A GitHub commit
   means **queued**, never live. Confirmation requires the serving SHA to include
   the commit and all six article pages to carry this operation's publication marker.
   Failed reads, changed content or an old/rolled-back release cannot report success.
   This checks public acceptance; it does not expose protected VPS build logs.

## Draft and recovery

- Draft v1 is saved locally under `ledgerhound-blog-draft-v1`, including completed
  stages and any pending publication identity. Export/import transfers it explicitly.
  No new S3 storage or server filesystem writes are introduced.
- A new generation, translation or edit is a manual paid request. There are no automatic
  retries. The authenticated API has a shared hourly call bound and vendor timeouts.
- The publication operation ID is persisted **before** POST. While its result is
  uncertain, the submitted article snapshot is locked. Check the saved operation or
  manually repeat the **same operation/content**, not a newly generated operation.
- The server reuses the current index's matching operation/content hash, and refuses
  reuse with different content. GitHub reads and the commit parent use one exact SHA;
  the ref update is non-forced. An intervening main commit cannot be overwritten.
- This is not an eternal operation ledger: after a later update replaces the marker,
  an old operation may require operator reconciliation. Create/update and revision
  checks still refuse an unintended duplicate or stale overwrite.
- A timeout, lost response or generic error does not unlock the snapshot. Only an
  explicit `notSaved:true` response from a known rejection allows correcting the draft.
  Authentication failure preserves the draft and requires re-entry of the key.
- If local storage is unavailable/full, export the draft. A publication POST is not
  sent unless the operation identity was successfully persisted.

## Publication safety and deployment boundary

Blog data is validated recursively before rendering/publication. Prose and URLs are
JSON string data, not raw JavaScript/JSX interpolations. Generated content wrappers use
the shared React `ArticleContent` component; sources and all nested blocks use the same
safe renderer in the preview. Page/metadata templates serialize strings, await Next16
params and select localized title, keywords, contents and sources. Index updates replace
metadata for an existing slug and preserve other entries; cards/related posts can use
localized title/excerpt, with historical English fallback.

Publishing still changes the same nine repository paths: six locale content components,
page, layout and `lib/blog/posts.ts`. The existing VPS blog deployer remains responsible
for its whitelist, immutable build, lock/pause, acceptance and rollback. This application
change itself requires a normal manual VPS release first, because it also changes shared
code. No Vercel build, IAM/S3/Backup, Stripe, mail, Caddy, monitoring or digest change.

Tests use fake model/search/GitHub responses and virtual generated files. They must not
create real articles, submit complaints, send email or consume paid API quota. See the
local package evidence in `review/71-blog-panel-refresh-20261210/REPORT.md` (outside Git).
