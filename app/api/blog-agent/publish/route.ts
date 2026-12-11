import { createHash } from "crypto";
import { requireAdmin } from "@/lib/admin-auth";
import {
  assertTranslations,
  BLOG_LOCALES,
} from "@/lib/blog/article-validation";
import {
  renderContentFile,
  contentComponentName,
} from "@/lib/blog-render/renderer";
import { renderPageFile, renderLayoutFile } from "@/lib/blog-render/templates";
import { blogIndexEntries, updateBlogIndex } from "@/lib/blog-render/updaters";
import {
  getBranchHead,
  getFileContent,
  commitFiles,
  includesCommit,
  GitHubError,
} from "@/lib/github/commit";
import { validateAndCleanArticle } from "@/lib/blog/validate-article";
import { readBlogJson } from "@/lib/blog/request";
import { getPublicOrigin } from "@/lib/public-origin";
import logger from "@/lib/logger";

export const maxDuration = 120;
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const validSlug = (s: unknown): s is string =>
  typeof s === "string" &&
  /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(s) &&
  s.length <= 100;
const validId = (s: unknown): s is string =>
  typeof s === "string" && /^[a-f0-9-]{36}$/.test(s);
const revision = (entry?: { text: string }) =>
  entry ? hash(entry.text) : null;
const entryField = (entry: { text: string } | undefined, key: string) =>
  entry?.text.match(new RegExp('"' + key + '"\\s*:\\s*"([a-f0-9-]+)"'))?.[1];
function origin(request: Request) {
  const u = new URL(request.url);
  return getPublicOrigin({
    nextUrl: { origin: u.origin, hostname: u.hostname },
  });
}
function configured() {
  return (
    !!process.env.GITHUB_TOKEN &&
    process.env.GITHUB_REPO === "Dianov063/LedgerHound" &&
    (process.env.GITHUB_BRANCH || "main") === "main"
  );
}
function receipt(sha: string, slug: string, operationId: string, url?: string) {
  return {
    sha,
    slug,
    operationId,
    url: url || `https://github.com/Dianov063/LedgerHound/commit/${sha}`,
    status: "queued" as const,
  };
}

export async function POST(request: Request) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  if (!configured())
    return Response.json(
      {
        error: "LedgerHound GitHub publishing is not configured for main",
        notSaved: true,
      },
      { status: 503 },
    );
  let body: Record<string, unknown>;
  try {
    body = (await readBlogJson(request)) as Record<string, unknown>;
    assertTranslations(body.translations);
  } catch (err) {
    return Response.json(
      {
        error: err instanceof Error ? err.message : "Invalid payload",
        notSaved: true,
      },
      { status: 400 },
    );
  }
  if (
    !validId(body.operationId) ||
    !["create", "update"].includes(body.mode as string) ||
    body.reviewed !== true
  )
    return Response.json(
      {
        error: "Operation ID, mode and reviewed approval required",
        notSaved: true,
      },
      { status: 400 },
    );
  const translations = body.translations;
  // Revalidate links at the publication boundary; show corrections for explicit review.
  for (const loc of BLOG_LOCALES) {
    const checked = validateAndCleanArticle(translations[loc]);
    if (checked.stripped.length)
      return Response.json(
        {
          error: `${loc}: correct invalid internal links before publishing`,
          warnings: checked.warnings,
          notSaved: true,
        },
        { status: 400 },
      );
  }
  const slug = translations.en.slug,
    operationId = body.operationId;
  const contentHash = hash(JSON.stringify(translations));
  try {
    const baseSha = await getBranchHead();
    const index = await getFileContent("lib/blog/posts.ts", baseSha);
    if (!index) throw new Error("Blog index missing");
    const entry = blogIndexEntries(index).find((e) => e.slug === slug);
    if (entryField(entry, "publicationId") === operationId) {
      if (entryField(entry, "contentHash") !== contentHash)
        return Response.json(
          {
            error: "Operation ID already belongs to different content",
            notSaved: true,
          },
          { status: 409 },
        );
      return Response.json({
        ok: true,
        reused: true,
        receipt: receipt(baseSha, slug, operationId),
      });
    }
    if (body.mode === "create" && entry)
      return Response.json(
        {
          error: "Slug already exists. Review and explicitly choose update.",
          notSaved: true,
        },
        { status: 409 },
      );
    if (
      body.mode === "update" &&
      (!entry || body.expectedRevision !== revision(entry))
    )
      return Response.json(
        {
          error:
            "Article changed or is missing. Refresh the existing revision and review again.",
          notSaved: true,
        },
        { status: 409 },
      );
    const files = BLOG_LOCALES.map((loc) => ({
      path: `app/[locale]/blog/${slug}/content/${loc}.tsx`,
      content: renderContentFile(translations[loc], contentComponentName(loc)),
    }));
    files.push(
      {
        path: `app/[locale]/blog/${slug}/page.tsx`,
        content: renderPageFile(translations, "BlogArticlePage", operationId),
      },
      {
        path: `app/[locale]/blog/${slug}/layout.tsx`,
        content: renderLayoutFile(translations),
      },
      {
        path: "lib/blog/posts.ts",
        content: updateBlogIndex(index, translations, operationId, contentHash),
      },
    );
    const result = await commitFiles({
      files,
      baseSha,
      message: `Blog ${body.mode}: ${translations.en.title}\n\nBlog-Publish-ID: ${operationId}\nSlug: ${slug}`,
    });
    return Response.json({
      ok: true,
      receipt: receipt(result.sha, slug, operationId, result.url),
    });
  } catch (err) {
    if (err instanceof GitHubError && [409, 422].includes(err.status))
      return Response.json(
        {
          error:
            "GitHub changed during publishing. Reconcile the result before retrying.",
          notSaved: true,
        },
        { status: 409 },
      );
    logger.error(
      { error: err instanceof Error ? err.name : "unknown" },
      "[blog-publish] result not confirmed",
    );
    return Response.json(
      {
        error:
          "Publication result is unknown. Check the saved operation before retrying.",
        unknown: true,
      },
      { status: 502 },
    );
  }
}

/** Authenticated read-only preflight/reconciliation and live VPS acceptance. */
export async function GET(request: Request) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  if (!configured())
    return Response.json(
      { error: "GitHub publishing not configured" },
      { status: 503 },
    );
  const q = new URL(request.url).searchParams,
    slug = q.get("slug"),
    sha = q.get("sha"),
    id = q.get("operationId");
  if (
    !validSlug(slug) ||
    (sha && !/^[a-f0-9]{40}$/.test(sha)) ||
    (id && !validId(id))
  )
    return Response.json(
      { error: "Invalid publication reference" },
      { status: 400 },
    );
  try {
    const head = await getBranchHead(),
      index = await getFileContent("lib/blog/posts.ts", head);
    if (!index) throw new Error("Missing index");
    const entry = blogIndexEntries(index).find((e) => e.slug === slug);
    if (!sha) {
      const found = id && entryField(entry, "publicationId") === id;
      return Response.json({
        exists: !!entry,
        revision: revision(entry),
        ...(found ? { receipt: receipt(head, slug, id) } : {}),
      });
    }
    if (!id)
      return Response.json({ error: "Operation ID required" }, { status: 400 });
    const publicOrigin = origin(request);
    const response = await fetch(publicOrigin + "/api/health", {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error("Health unavailable");
    const health = await response.json();
    if (health.status !== "ok" || !/^[a-f0-9]{40}$/.test(health.version))
      throw new Error("Invalid health");
    if (!(await includesCommit(sha, health.version)))
      return Response.json({ status: "queued", liveSha: health.version });
    const pages = await Promise.all(
      BLOG_LOCALES.map(async (loc) => {
        const path = (loc === "en" ? "" : "/" + loc) + "/blog/" + slug;
        const r = await fetch(publicOrigin + path, {
          cache: "no-store",
          redirect: "error",
          signal: AbortSignal.timeout(10000),
        });
        return (
          r.ok && (await r.text()).includes(`data-blog-publication="${id}"`)
        );
      }),
    );
    return Response.json({
      status: pages.every(Boolean) ? "live" : "not-confirmed",
      liveSha: health.version,
      url: publicOrigin + "/blog/" + slug,
    });
  } catch {
    return Response.json(
      {
        status: "unknown",
        error:
          "Could not confirm GitHub/VPS state. Nothing was published by this check.",
      },
      { status: 502 },
    );
  }
}
