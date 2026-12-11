// @vitest-environment node
import { describe, it, expect } from "vitest";
import ts from "typescript";
import vm from "node:vm";
import { renderToStaticMarkup } from "react-dom/server";
import ArticleContent from "@/components/blog/ArticleContent";
import {
  assertArticle,
  assertTranslations,
  assertTranslationShape,
  safeBlogUrl,
} from "@/lib/blog/article-validation";
import { renderContentFile } from "@/lib/blog-render/renderer";
import { renderPageFile, renderLayoutFile } from "@/lib/blog-render/templates";
import { blogIndexEntries, updateBlogIndex } from "@/lib/blog-render/updaters";
import { blogArticle, blogTranslations } from "../fixtures/blog-article";

describe("blog publishing boundary", () => {
  it.each([
    { sections: [{ id: "x", heading: "Bad" }] },
    { sections: [{ id: "x", heading: "Bad", blocks: [{ type: "unknown" }] }] },
    { date: "2026-02-31" },
    { readMinutes: NaN },
    { readMinutes: Infinity },
    { category: "Unapproved" },
    { slug: "../escape" },
    { slug: "7-invalid" },
    { keywords: [] },
    { intro: [] },
    { sections: [] },
    {
      sections: [
        { id: "x", heading: "Bad", blocks: [{ type: "list", items: "wrong" }] },
      ],
    },
    { intro: ["[bad](javascript:alert)"] },
    { intro: ["[bad](//evil.example)"] },
  ])("rejects malformed model output %j", (change) => {
    expect(() => assertArticle({ ...blogArticle(), ...change })).toThrow();
  });
  it("accepts every supported nested block", () =>
    expect(() => assertTranslations(blogTranslations())).not.toThrow());
  it.each([
    "javascript:alert(1)",
    "data:text/html,x",
    "//evil.test",
    "/\\evil.test",
    "https://user:pw@example.org",
    "/path\nheader",
  ])("rejects unsafe URL %s", (url) => expect(safeBlogUrl(url)).toBe(false));
  it("keeps data out of generated code, including template literals and JSX", () => {
    const attack = "` ${globalThis.unexpected = true} </script> &quot; {1+1}";
    const article = blogArticle({
      title: attack,
      sources: attack,
      intro: ["[tool](/report?x=${1+1})", attack],
    });
    const source = renderContentFile(article, "ContentEn");
    const js = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
      },
    }).outputText;
    const context = {
      exports: {} as Record<string, Function>,
      require: (s: string) =>
        s === "react/jsx-runtime"
          ? { jsx: (_: unknown, props: unknown) => props }
          : () => null,
      unexpected: false,
    };
    vm.runInNewContext(js, context);
    const props = context.exports.default({ base: "/ru" });
    expect(context.unexpected).toBe(false);
    expect(props.article.title).toBe(attack);
    expect(props.article.intro[0]).toContain("${1+1}");
    const translations = blogTranslations();
    for (const a of Object.values(translations)) {
      a.title = attack;
      a.sources = attack;
    }
    for (const file of [
      renderPageFile(translations, "BlogArticlePage"),
      renderLayoutFile(translations),
    ]) {
      const result = ts.transpileModule(file, {
        fileName: "generated.tsx",
        reportDiagnostics: true,
        compilerOptions: { jsx: ts.JsxEmit.ReactJSX },
      });
      expect(result.diagnostics).toEqual([]);
      expect(result.outputText).not.toMatch(/unexpected\s*=\s*true[^"}]/);
    }
    expect(() => renderContentFile(article, "Bad;run()")).toThrow();
  });
  it("renders the full body, nested links and sources as text, without raw HTML", () => {
    const a = blogArticle({
      title: "x",
      intro: ['<script>not executable</script> & " ${1+1}'],
    });
    const html = renderToStaticMarkup(
      <ArticleContent article={a} base="/ru" />,
    );
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>");
    expect(html).toContain("/ru/payment-safety");
    expect(html).toContain("complete article body");
    expect(html).toContain("Primary source");
    expect(html).toContain("Some data can be unavailable");
  });
  it.each(["slug", "category", "date", "readMinutes"])(
    "translation preserves %s",
    (key) => {
      const en = blogArticle(),
        other = structuredClone(en);
      (other as unknown as Record<string, unknown>)[key] =
        key === "readMinutes" ? 9 : "changed";
      expect(() => assertTranslationShape(en, other, "ru")).toThrow();
    },
  );
  it("translation cannot add a block, change a URL or lose a source", () => {
    const en = blogArticle();
    for (const mutate of [
      (a: typeof en) => a.sections[0].blocks.pop(),
      (a: typeof en) => (a.intro[0] = "[Changed](/report)"),
      (a: typeof en) => (a.sources = "No citation"),
    ]) {
      const next = structuredClone(en);
      mutate(next);
      expect(() => assertTranslationShape(en, next, "ru")).toThrow();
    }
  });
  it("allows translated text and keywords without changing structure", () => {
    const en = blogArticle(),
      ru = structuredClone(en);
    ru.title = "Проверка";
    ru.keywords = ["Получатель"];
    expect(() => assertTranslationShape(en, ru, "ru")).not.toThrow();
  });
  it("updates duplicate slug metadata while preserving other entries and TS types", () => {
    const start =
      "export interface BlogPostMeta {slug:string}\nexport const BLOG_POSTS: BlogPostMeta[] = [\n{slug:'other',title:'Old'},\n];";
    const first = updateBlogIndex(start, blogTranslations(), "a", "b"),
      next = blogTranslations();
    next.en.title = "New title";
    next.ru.title = "Новый";
    const updated = updateBlogIndex(first, next, "c", "d"),
      entries = blogIndexEntries(updated);
    expect(entries).toHaveLength(2);
    expect(entries.find((e) => e.slug === "other")?.text).toContain(
      "title:'Old'",
    );
    expect(entries.find((e) => e.slug === next.en.slug)?.text).toContain(
      "New title",
    );
    expect(updated).toContain("Новый");
    expect(updated).toContain("export interface");
  });
  it("does not treat braces inside prose/comments as entry boundaries", () => {
    const all = blogTranslations();
    all.en.title = "Quote ' } ] // comment ${x}";
    const index = updateBlogIndex(
      "export const BLOG_POSTS: BlogPostMeta[] = [/* } ] */\n];",
      all,
      "a",
      "b",
    );
    expect(blogIndexEntries(index)).toHaveLength(1);
  });
});
