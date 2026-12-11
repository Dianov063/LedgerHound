import type { BlogArticleTranslations } from "./schema";
import { sourceJson } from "./renderer";
import { BLOG_LOCALES } from "@/lib/blog/article-validation";

/** Locate top-level index entries without evaluating repository TypeScript. */
export function blogIndexEntries(
  source: string,
): { start: number; end: number; slug: string; text: string }[] {
  const opening =
    /export\s+const\s+BLOG_POSTS\s*:\s*BlogPostMeta\[\]\s*=\s*\[/.exec(source);
  if (!opening) throw new Error("Blog index format not recognized");
  const out = [];
  let start = -1,
    depth = 0,
    quote = "",
    escape = false,
    lineComment = false,
    comment = false;
  for (let i = opening.index + opening[0].length; i < source.length; i++) {
    const c = source[i],
      next = source[i + 1];
    if (lineComment) {
      if (c === "\n") lineComment = false;
      continue;
    }
    if (comment) {
      if (c === "*" && next === "/") {
        comment = false;
        i++;
      }
      continue;
    }
    if (quote) {
      if (escape) escape = false;
      else if (c === "\\") escape = true;
      else if (c === quote) quote = "";
      continue;
    }
    if (c === "/" && next === "/") {
      lineComment = true;
      i++;
      continue;
    }
    if (c === "/" && next === "*") {
      comment = true;
      i++;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      quote = c;
      continue;
    }
    if (c === "{") {
      if (depth++ === 0) start = i;
    } else if (c === "}") {
      if (--depth < 0) throw new Error("Malformed blog index");
      if (depth === 0) {
        const text = source.slice(start, i + 1);
        const m = /["']?slug["']?\s*:\s*['"]([a-z0-9-]+)['"]/.exec(text);
        if (!m) throw new Error("Index entry has no valid slug");
        out.push({ start, end: i + 1, slug: m[1], text });
      }
    } else if (c === "]" && depth === 0) return out;
  }
  throw new Error("Incomplete blog index");
}
export function updateBlogIndex(
  source: string,
  translations: BlogArticleTranslations,
  publicationId: string,
  contentHash: string,
): string {
  const a = translations.en;
  const entry = {
    slug: a.slug,
    category: a.category,
    title: a.title,
    excerpt: a.excerpt,
    date: a.date,
    readMinutes: a.readMinutes,
    featured: true,
    publicationId,
    contentHash,
    locales: Object.fromEntries(
      BLOG_LOCALES.map((loc) => [
        loc,
        { title: translations[loc].title, excerpt: translations[loc].excerpt },
      ]),
    ),
  };
  const rendered = sourceJson(entry);
  const entries = blogIndexEntries(source),
    existing = entries.find((e) => e.slug === a.slug);
  if (existing)
    return (
      source.slice(0, existing.start) + rendered + source.slice(existing.end)
    );
  const re = /(export\s+const\s+BLOG_POSTS\s*:\s*BlogPostMeta\[\]\s*=\s*\[)/;
  return source.replace(re, (match) => match + "\n  " + rendered + ",");
}
export function updateSitemap(source: string): string {
  return source;
}
