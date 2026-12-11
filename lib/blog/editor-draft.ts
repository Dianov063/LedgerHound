import type { BlogArticle, BlogLocale } from "@/lib/blog-render/schema";
import type { TavilyResult } from "@/lib/research/tavily";
import {
  assertArticle,
  BLOG_CATEGORIES,
  BLOG_LOCALES,
  safeBlogUrl,
} from "./article-validation";
export const BLOG_DRAFT_KEY = "ledgerhound-blog-draft-v1";
export type PublicationReceipt = {
  sha: string;
  slug: string;
  operationId: string;
  url: string;
  status: "queued";
};
export type BlogDraft = {
  version: 1;
  id: string;
  topic: string;
  category: (typeof BLOG_CATEGORIES)[number];
  sources: TavilyResult[];
  articles: Partial<Record<BlogLocale, BlogArticle>>;
  approved: Partial<Record<BlogLocale, boolean>>;
  attempt?: {
    operationId: string;
    mode: "create" | "update";
    expectedRevision?: string;
  };
  receipt?: PublicationReceipt;
};
export function newBlogDraft(): BlogDraft {
  return {
    version: 1,
    id: crypto.randomUUID(),
    topic: "",
    category: "Guide",
    sources: [],
    articles: {},
    approved: {},
  };
}
export function parseBlogDraft(raw: string): BlogDraft {
  if (raw.length > 4000000) throw new Error("Черновик слишком большой");
  const d = JSON.parse(raw);
  if (
    d?.version !== 1 ||
    typeof d.id !== "string" ||
    !/^[a-f0-9-]{36}$/.test(d.id) ||
    typeof d.topic !== "string" ||
    d.topic.length > 400 ||
    !BLOG_CATEGORIES.includes(d.category) ||
    !Array.isArray(d.sources) ||
    d.sources.length > 6 ||
    !d.articles ||
    !d.approved
  )
    throw new Error("Формат черновика не поддерживается");
  for (const s of d.sources)
    if (
      !s ||
      typeof s.title !== "string" ||
      s.title.length > 500 ||
      typeof s.url !== "string" ||
      !/^https?:\/\//.test(s.url) ||
      !safeBlogUrl(s.url) ||
      typeof s.content !== "string" ||
      s.content.length > 12000
    )
      throw new Error("Неверные источники в черновике");
  for (const loc of BLOG_LOCALES)
    if (d.articles[loc]) assertArticle(d.articles[loc], loc);
  if (
    d.attempt &&
    (!/^[a-f0-9-]{36}$/.test(d.attempt.operationId) ||
      !["create", "update"].includes(d.attempt.mode))
  )
    throw new Error("Неверная операция");
  if (
    d.receipt &&
    (!/^[a-f0-9]{40}$/.test(d.receipt.sha) ||
      !/^[a-f0-9-]{36}$/.test(d.receipt.operationId) ||
      typeof d.receipt.slug !== "string" ||
      !/^[a-z][a-z0-9-]*$/.test(d.receipt.slug) ||
      d.receipt.url !==
        "https://github.com/Dianov063/LedgerHound/commit/" + d.receipt.sha ||
      d.receipt.operationId !== d.attempt?.operationId)
  )
    throw new Error("Неверная квитанция");
  return d as BlogDraft;
}
export function changeArticle(
  draft: BlogDraft,
  locale: BlogLocale,
  article: BlogArticle,
): BlogDraft {
  if (draft.attempt || draft.receipt)
    throw new Error("Сначала завершите проверку публикации");
  return {
    ...draft,
    articles:
      locale === "en"
        ? { en: article }
        : { ...draft.articles, [locale]: article },
    approved: locale === "en" ? {} : { ...draft.approved, [locale]: false },
  };
}
