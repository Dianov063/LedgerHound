import Link from "next/link";
import type { ReactNode } from "react";
import type { BlogArticle, BlogBlock } from "@/lib/blog-render/schema";
import { safeBlogUrl } from "@/lib/blog/article-validation";
const href = (url: string, base: string) =>
  url.startsWith("/") ? base + url : url;
export function BlogInline({ text, base }: { text: string; base: string }) {
  const nodes: ReactNode[] = [];
  let end = 0;
  for (const m of text.matchAll(/\[([^\]]+)\]\(([^)]+)\)/g)) {
    nodes.push(text.slice(end, m.index));
    nodes.push(
      safeBlogUrl(m[2]) ? (
        <Link
          key={m.index}
          href={href(m[2], base)}
          className="text-brand-600 underline"
          {...(/^https?:/.test(m[2])
            ? { target: "_blank", rel: "noopener noreferrer" }
            : {})}
        >
          {m[1]}
        </Link>
      ) : (
        m[1]
      ),
    );
    end = m.index! + m[0].length;
  }
  nodes.push(text.slice(end));
  return <>{nodes}</>;
}
function Block({ block: b, base }: { block: BlogBlock; base: string }) {
  const inline = (s: string) => <BlogInline text={s} base={base} />;
  switch (b.type) {
    case "paragraph":
      return <p>{inline(b.text)}</p>;
    case "h3":
      return <h3>{b.text}</h3>;
    case "list": {
      const Tag = b.ordered ? "ol" : "ul";
      return (
        <Tag>
          {b.items.map((s, i) => (
            <li key={i}>{inline(s)}</li>
          ))}
        </Tag>
      );
    }
    case "pullQuote":
      return (
        <blockquote>
          <strong>{b.stat}</strong>
          <p>{inline(b.text)}</p>
        </blockquote>
      );
    case "warningBox":
      return (
        <aside className="not-prose my-6 rounded-xl border border-amber-200 bg-amber-50 p-5">
          <h3 className="font-bold">{b.title}</h3>
          {b.subsections.map((s, i) => (
            <div key={i}>
              <h4>{s.title}</h4>
              <ul>
                {s.items.map((v, j) => (
                  <li key={j}>{inline(v)}</li>
                ))}
              </ul>
            </div>
          ))}
        </aside>
      );
    case "actionSteps":
      return (
        <section className="not-prose my-6 rounded-xl border border-emerald-200 bg-emerald-50 p-5">
          <h3 className="font-bold">{b.title}</h3>
          <ol className="list-decimal ps-5">
            {b.steps.map((s, i) => (
              <li key={i} className="my-3">
                <strong>{s.title}</strong>
                <p>{inline(s.text)}</p>
                {s.note && (
                  <aside>
                    <strong>{s.note.title}</strong>
                    <p>{inline(s.note.text)}</p>
                  </aside>
                )}
              </li>
            ))}
          </ol>
        </section>
      );
    case "comparison":
      return (
        <div className="not-prose my-6 grid gap-4 sm:grid-cols-2">
          {[
            { title: b.leftTitle, items: b.leftItems },
            { title: b.rightTitle, items: b.rightItems },
          ].map((s, i) => (
            <section key={i} className="rounded-xl border p-5">
              <h3 className="font-bold">{s.title}</h3>
              <ul>
                {s.items.map((v, j) => (
                  <li key={j}>{inline(v)}</li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      );
    case "midCta":
      return (
        <aside className="not-prose my-8 rounded-xl bg-slate-900 p-6 text-white">
          <h3 className="font-bold">{b.title}</h3>
          <p>{b.desc}</p>
          {safeBlogUrl(b.href) && (
            <Link
              href={href(b.href, base)}
              className="mt-3 inline-block rounded-lg bg-white px-4 py-2 text-slate-900"
            >
              {b.cta}
            </Link>
          )}
        </aside>
      );
  }
}
export default function ArticleContent({
  article,
  base,
}: {
  article: BlogArticle;
  base: string;
}) {
  const locale = base.split("/")[1] || "en";
  const sourcesTitle: Record<string, string> = {
    en: "Sources",
    ru: "Источники",
    es: "Fuentes",
    zh: "来源",
    fr: "Sources",
    ar: "المصادر",
  };
  return (
    <div className="prose prose-slate max-w-none">
      {article.intro.map((s, i) => (
        <p key={i}>
          <BlogInline text={s} base={base} />
        </p>
      ))}
      {article.sections.map((s) => (
        <section key={s.id} aria-labelledby={s.id}>
          <h2 id={s.id}>{s.heading}</h2>
          {s.blocks.map((b, i) => (
            <Block key={i} block={b} base={base} />
          ))}
        </section>
      ))}
      <footer className="mt-10 border-t pt-5">
        <h2>{sourcesTitle[locale] || sourcesTitle.en}</h2>
        <p>
          <BlogInline text={article.sources} base={base} />
        </p>
      </footer>
    </div>
  );
}
