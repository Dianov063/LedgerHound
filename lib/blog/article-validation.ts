import type {
  BlogArticle,
  BlogArticleTranslations,
} from "@/lib/blog-render/schema";
export const BLOG_LOCALES = ["en", "ru", "es", "zh", "fr", "ar"] as const;
export const BLOG_CATEGORIES = [
  "Guide",
  "Case Study",
  "Legal",
  "Education",
] as const;
export class ArticleValidationError extends Error {}
const fail = (p: string, why: string): never => {
  throw new ArticleValidationError(`${p}: ${why}`);
};
const obj = (v: unknown, p: string): Record<string, unknown> => {
  if (!v || typeof v !== "object" || Array.isArray(v))
    return fail(p, "expected object");
  return v as Record<string, unknown>;
};
const text = (v: unknown, p: string, max = 10000): string => {
  if (
    typeof v !== "string" ||
    !v.trim() ||
    v.length > max ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v)
  )
    return fail(p, `expected text, max ${max}`);
  return v;
};
const list = (v: unknown, p: string, min = 1, max = 60): unknown[] => {
  if (!Array.isArray(v) || v.length < min || v.length > max)
    return fail(p, `expected ${min}–${max} items`);
  return v;
};
const strings = (v: unknown, p: string, min = 1, max = 60) =>
  list(v, p, min, max).forEach((s, i) => text(s, `${p}[${i}]`));
export function safeBlogUrl(v: string): boolean {
  if (!v || v.length > 2000 || /[\s\\\u0000-\u001f\u007f]/.test(v))
    return false;
  if (v.startsWith("/") && !v.startsWith("//")) return true;
  if (v.startsWith("#")) return /^#[\w-]+$/.test(v);
  try {
    const u = new URL(v);
    return (
      ["https:", "http:"].includes(u.protocol) && !u.username && !u.password
    );
  } catch {
    return false;
  }
}
export function assertArticle(
  value: unknown,
  p = "article",
): asserts value is BlogArticle {
  if (JSON.stringify(value)?.length > 180000) fail(p, "too large");
  const a = obj(value, p);
  if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(text(a.slug, `${p}.slug`, 100)))
    fail(p, "invalid slug");
  if (!(BLOG_CATEGORIES as readonly unknown[]).includes(a.category))
    fail(p, "invalid category");
  const date = text(a.date, `${p}.date`, 10);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(Date.parse(date)) ||
    new Date(date).toISOString().slice(0, 10) !== date
  )
    fail(p, "invalid date");
  if (
    !Number.isInteger(a.readMinutes) ||
    (a.readMinutes as number) < 1 ||
    (a.readMinutes as number) > 120
  )
    fail(p, "invalid readMinutes");
  for (const [k, max] of [
    ["title", 200],
    ["excerpt", 600],
    ["metaTitle", 200],
    ["metaDescription", 600],
    ["sources", 15000],
  ] as const)
    text(a[k], `${p}.${k}`, max);
  strings(a.keywords, `${p}.keywords`, 1, 20);
  strings(a.intro, `${p}.intro`, 1, 10);
  const ids = new Set<string>();
  list(a.sections, `${p}.sections`, 1, 30).forEach((v, i) => {
    const s = obj(v, `${p}.sections[${i}]`),
      q = `${p}.sections[${i}]`;
    const id = text(s.id, `${q}.id`, 100);
    if (!/^[a-z][a-z0-9-]*$/.test(id) || ids.has(id))
      fail(q, "invalid or duplicate id");
    ids.add(id);
    text(s.heading, `${q}.heading`, 300);
    list(s.blocks, `${q}.blocks`, 1, 60).forEach((v, j) => {
      const b = obj(v, q),
        r = `${q}.blocks[${j}]`;
      switch (b.type) {
        case "paragraph":
        case "h3":
          text(b.text, `${r}.text`);
          break;
        case "list":
          strings(b.items, `${r}.items`);
          if (b.ordered !== undefined && typeof b.ordered !== "boolean")
            fail(r, "invalid ordered");
          break;
        case "pullQuote":
          text(b.stat, `${r}.stat`, 300);
          text(b.text, `${r}.text`);
          if (
            b.color !== undefined &&
            !["brand", "amber", "red", "indigo", "emerald"].includes(
              b.color as string,
            )
          )
            fail(r, "invalid color");
          break;
        case "warningBox":
          text(b.title, `${r}.title`, 300);
          list(b.subsections, `${r}.subsections`, 1, 20).forEach((v) => {
            const n = obj(v, r);
            text(n.title, r, 300);
            strings(n.items, r);
          });
          break;
        case "actionSteps":
          text(b.title, `${r}.title`, 300);
          list(b.steps, `${r}.steps`, 1, 30).forEach((v) => {
            const n = obj(v, r);
            text(n.title, r, 300);
            text(n.text, r);
            if (n.note !== undefined) {
              const note = obj(n.note, r);
              text(note.title, r, 300);
              text(note.text, r);
            }
          });
          break;
        case "comparison":
          for (const side of ["left", "right"]) {
            text(b[`${side}Title`], r, 300);
            strings(b[`${side}Items`], r);
          }
          break;
        case "midCta":
          for (const k of ["title", "desc", "cta"])
            text(b[k], `${r}.${k}`, 1000);
          if (!safeBlogUrl(text(b.href, `${r}.href`, 2000)))
            fail(r, "unsafe URL");
          break;
        default:
          fail(r, "unknown block type");
      }
    });
  });
  if (a.relatedSlugs !== undefined)
    list(a.relatedSlugs, `${p}.relatedSlugs`, 0, 3).forEach((s) => {
      if (!/^[a-z][a-z0-9-]*$/.test(text(s, p, 100)))
        fail(p, "invalid related slug");
    });
  const visit = (v: unknown) => {
    if (typeof v === "string")
      for (const m of v.matchAll(/\[[^\]]+\]\(([^)]+)\)/g))
        if (!safeBlogUrl(m[1])) fail(p, "unsafe inline URL");
    if (Array.isArray(v)) v.forEach(visit);
    else if (v && typeof v === "object") Object.values(v).forEach(visit);
  };
  visit(a);
}
export function assertTranslationShape(
  source: BlogArticle,
  target: BlogArticle,
  locale: string,
) {
  const shape = (v: unknown, k = ""): unknown => {
    if (typeof v === "string")
      return [
        "id",
        "type",
        "slug",
        "category",
        "date",
        "color",
        "href",
      ].includes(k)
        ? v
        : Array.from(v.matchAll(/\[[^\]]+\]\(([^)]+)\)/g), (m) => m[1]);
    if (Array.isArray(v)) return v.map((x) => shape(x, k));
    if (v && typeof v === "object")
      return Object.fromEntries(
        Object.entries(v)
          .filter(([k]) => k !== "keywords")
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, x]) => [k, shape(x, k)]),
      );
    return v;
  };
  if (JSON.stringify(shape(source)) !== JSON.stringify(shape(target)))
    fail(locale, "translation changed structure, URLs or metadata");
}
export function assertTranslations(
  value: unknown,
): asserts value is BlogArticleTranslations {
  const all = obj(value, "translations");
  for (const loc of BLOG_LOCALES) assertArticle(all[loc], loc);
  for (const loc of BLOG_LOCALES.filter((l) => l !== "en"))
    assertTranslationShape(all.en as BlogArticle, all[loc] as BlogArticle, loc);
}
