"use client";
import { useEffect, useRef, useState } from "react";
import ArticleContent from "@/components/blog/ArticleContent";
import ArticleEditor from "@/components/blog/ArticleEditor";
import PublicationStatus from "@/components/blog/PublicationStatus";
import type { BlogArticle, BlogLocale } from "@/lib/blog-render/schema";
import type { TavilyResult } from "@/lib/research/tavily";
import {
  assertArticle,
  assertTranslations,
  assertTranslationShape,
  BLOG_CATEGORIES,
  BLOG_LOCALES,
  safeBlogUrl,
} from "@/lib/blog/article-validation";
import { blogRequest, BlogApiError } from "@/lib/blog/editor-client";
import {
  BLOG_DRAFT_KEY,
  newBlogDraft,
  parseBlogDraft,
  changeArticle,
  type BlogDraft,
  type PublicationReceipt,
} from "@/lib/blog/editor-draft";

const AUTH_KEY = "ledgerhound-blog-session";
const button =
  "rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-40";
const input =
  "w-full rounded-lg border border-slate-300 bg-white p-2 text-slate-900";
type ArticleResult = { article: BlogArticle; linkWarnings?: string[] };
type Preflight = {
  exists: boolean;
  revision: string | null;
  receipt?: PublicationReceipt;
};
const LABELS: Record<BlogLocale, string> = {
  en: "English",
  ru: "Русский",
  es: "Español",
  zh: "中文",
  fr: "Français",
  ar: "العربية",
};

export default function BlogAgentPage() {
  const [draft, setDraft] = useState<BlogDraft | null>(null),
    [key, setKey] = useState(""),
    [password, setPassword] = useState("");
  const [busy, setBusy] = useState(""),
    [error, setError] = useState(""),
    [storageError, setStorageError] = useState(""),
    [notice, setNotice] = useState("");
  const [query, setQuery] = useState(""),
    [results, setResults] = useState<TavilyResult[]>([]),
    [suggestions, setSuggestions] = useState<
      { title: string; category: string; rationale: string }[]
    >([]);
  const [manual, setManual] = useState({ title: "", url: "", content: "" });
  const [active, setActive] = useState<BlogLocale>("en"),
    [editing, setEditing] = useState(false),
    [preflight, setPreflight] = useState<Preflight | null>(null),
    [overwrite, setOverwrite] = useState(false);
  const [live, setLive] = useState("");
  const [publicationCheckedAt, setPublicationCheckedAt] = useState<Date | null>(
    null,
  );
  const [publicationError, setPublicationError] = useState("");
  const inFlight = useRef(false),
    mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    try {
      const saved = localStorage.getItem(BLOG_DRAFT_KEY);
      setDraft(saved ? parseBlogDraft(saved) : newBlogDraft());
    } catch {
      setStorageError(
        "Не удалось прочитать черновик. Исходный файл не перезаписан; экспортируйте или очистите его вручную.",
      );
    }
    try {
      setPassword(
        sessionStorage.getItem(AUTH_KEY) ||
          localStorage.getItem("blog-agent-pw") ||
          "",
      );
    } catch {
      /* Login remains available when storage is blocked. */
    }
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!draft) return;
    try {
      localStorage.setItem(BLOG_DRAFT_KEY, JSON.stringify(draft));
      setStorageError("");
    } catch {
      setStorageError(
        "Браузер не сохранил черновик. Экспортируйте JSON перед закрытием страницы.",
      );
    }
  }, [draft]);
  async function request<T>(path: string, body?: unknown) {
    try {
      return await blogRequest<T>(key, path, body);
    } catch (e) {
      if (e instanceof BlogApiError && e.status === 401) {
        setKey("");
        try {
          sessionStorage.removeItem(AUTH_KEY);
        } catch {}
      }
      throw e;
    }
  }
  async function run(label: string, task: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(label);
    setError("");
    setNotice("");
    try {
      await task();
    } catch (e) {
      if (mounted.current)
        setError(e instanceof Error ? e.message : "Этап не завершён");
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy("");
    }
  }
  const editable = !!draft && !draft.attempt && !draft.receipt && !busy;
  function revise(locale: BlogLocale, a: BlogArticle) {
    setDraft((d) => (d ? changeArticle(d, locale, a) : d));
    setPreflight(null);
    setOverwrite(false);
    setNotice("Изменения сохранены. Проверка текста требуется заново.");
  }
  function check(locale: BlogLocale, approved: boolean) {
    if (!draft?.articles[locale]) return;
    try {
      assertArticle(draft.articles[locale]);
      if (locale !== "en")
        assertTranslationShape(
          draft.articles.en!,
          draft.articles[locale]!,
          locale,
        );
      setDraft({
        ...draft,
        approved: { ...draft.approved, [locale]: approved },
      });
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function accept(result: ArticleResult, locale: BlogLocale) {
    assertArticle(result.article);
    setDraft((d) => (d ? changeArticle(d, locale, result.article) : d));
    setNotice(
      result.linkWarnings?.length
        ? "Некоторые внутренние ссылки удалены. Прочитайте текст и исправьте их перед одобрением."
        : "Этап завершён. Прочитайте полный текст и источники.",
    );
  }
  async function translate(locale: BlogLocale) {
    if (!draft?.articles.en || !draft.approved.en)
      throw new Error("Сначала проверьте английский оригинал");
    const result = await request<ArticleResult>("/api/blog-agent", {
      mode: "translate",
      locale,
      article: draft.articles.en,
    });
    assertArticle(result.article);
    assertTranslationShape(draft.articles.en, result.article, locale);
    accept(result, locale);
  }
  async function savePublication() {
    if (!draft) return;
    assertTranslations(draft.articles);
    if (!BLOG_LOCALES.every((l) => draft.approved[l]))
      throw new Error("Прочитайте и одобрите все шесть версий");
    const attempt = draft.attempt || {
      operationId: crypto.randomUUID(),
      mode: preflight?.exists ? ("update" as const) : ("create" as const),
      ...(preflight?.revision ? { expectedRevision: preflight.revision } : {}),
    };
    if (!draft.attempt && (!preflight || (preflight.exists && !overwrite)))
      throw new Error("Проверьте адрес публикации и подтвердите обновление");
    const next = { ...draft, attempt };
    // Persist operation identity BEFORE sending. A manual retry must use exactly this operation/content.
    localStorage.setItem(BLOG_DRAFT_KEY, JSON.stringify(next));
    setDraft(next);
    let result: { receipt: PublicationReceipt };
    try {
      result = await request<{ receipt: PublicationReceipt }>(
        "/api/blog-agent/publish",
        { translations: next.articles, ...attempt, reviewed: true },
      );
    } catch (err) {
      // An HTTP error or timeout alone never proves that a commit was not saved.
      if (err instanceof BlogApiError && err.notSaved && !err.unknown) {
        setDraft({ ...next, attempt: undefined });
        setPreflight(null);
        setOverwrite(false);
      }
      throw err;
    }
    if (
      !result.receipt ||
      !/^[a-f0-9]{40}$/.test(result.receipt.sha) ||
      result.receipt.operationId !== attempt.operationId
    )
      throw new Error(
        "Квитанция не подтверждена; проверьте результат операции",
      );
    setDraft({ ...next, receipt: result.receipt });
    setLive("queued");
    setPublicationCheckedAt(null);
    setPublicationError("");
  }
  if (!key)
    return (
      <main className="mx-auto max-w-md px-4 py-24">
        <h1 className="mb-4 text-2xl font-bold">
          LedgerHound · Редактор блога
        </h1>
        <p className="mb-4 text-sm">
          Пароль администратора. Черновики сохраняются только в этом браузере;
          пароль не включается в черновик.
        </p>
        <label>
          Пароль
          <input
            type="password"
            className={input}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.form?.requestSubmit();
            }}
            form="blog-login"
          />
        </label>
        <form
          id="blog-login"
          onSubmit={(e) => {
            e.preventDefault();
            void run("Проверка входа", async () => {
              await blogRequest(password, "/api/check-env");
              setKey(password);
              try {
                sessionStorage.setItem(AUTH_KEY, password);
                localStorage.removeItem("blog-agent-pw");
              } catch {}
            });
          }}
        >
          <button className={button + " mt-4"} disabled={!password || !!busy}>
            Войти
          </button>
        </form>
        {error && (
          <p role="alert" className="mt-4 text-red-700">
            {error}
          </p>
        )}
      </main>
    );
  if (!draft)
    return (
      <main className="mx-auto max-w-xl p-10">
        <h1>Черновик недоступен</h1>
        <p role="alert">{storageError || "Загрузка…"}</p>
        <button
          className={button}
          onClick={() => {
            if (confirm("Создать новый черновик вместо нечитаемого?"))
              setDraft(newBlogDraft());
          }}
        >
          Создать новый черновик
        </button>
      </main>
    );
  const article = draft.articles[active],
    locked = !!draft.attempt || !!draft.receipt;
  return (
    <main className="min-h-screen bg-slate-50 text-slate-900">
      <div className="mx-auto max-w-6xl space-y-6 px-4 py-10">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold">Редактор блога LedgerHound</h1>
            <p className="mt-2 text-sm text-slate-600">
              Источники → оригинал → проверка → переводы → сохранение →
              подтверждение на VPS
            </p>
          </div>
          <button
            type="button"
            className={button}
            disabled={!!busy}
            onClick={() => {
              setKey("");
              setPassword("");
              try {
                sessionStorage.removeItem(AUTH_KEY);
              } catch {}
            }}
          >
            Выйти
          </button>
        </header>
        {busy && (
          <p role="status" className="rounded-xl bg-blue-50 p-4">
            {busy}… Платные запросы автоматически не повторяются.
          </p>
        )}
        {error && (
          <p role="alert" className="rounded-xl bg-red-50 p-4 text-red-800">
            {error}
          </p>
        )}
        {storageError && <p role="alert">{storageError}</p>}
        {notice && (
          <p role="status" className="rounded-xl bg-emerald-50 p-4">
            {notice}
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          <button
            className={button}
            onClick={() => {
              const blob = new Blob([JSON.stringify(draft, null, 2)], {
                  type: "application/json",
                }),
                url = URL.createObjectURL(blob),
                a = document.createElement("a");
              a.href = url;
              a.download = "ledgerhound-blog-draft.json";
              a.click();
              URL.revokeObjectURL(url);
            }}
          >
            Экспорт черновика
          </button>
          <label className={button}>
            Импорт черновика
            <input
              type="file"
              accept="application/json,.json"
              className="sr-only"
              disabled={!!busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                if (file.size > 4000000) {
                  setError("Файл слишком большой");
                  return;
                }
                void file
                  .text()
                  .then((raw) => {
                    const next = parseBlogDraft(raw);
                    if (confirm("Заменить текущий черновик импортированным?")) {
                      setDraft(next);
                      setPreflight(null);
                      setLive("");
                      setPublicationCheckedAt(null);
                      setPublicationError("");
                    }
                  })
                  .catch(() => setError("Не удалось импортировать черновик"));
                e.target.value = "";
              }}
            />
          </label>
          <button
            className={button}
            disabled={!!busy}
            onClick={() => {
              if (
                confirm(
                  "Начать новую статью? Экспортируйте нужный черновик перед заменой.",
                )
              ) {
                setDraft(newBlogDraft());
                setPreflight(null);
                setLive("");
                setPublicationCheckedAt(null);
                setPublicationError("");
                setResults([]);
              }
            }}
          >
            Новая статья
          </button>
        </div>
        <fieldset
          disabled={!editable}
          className="space-y-4 rounded-2xl border bg-white p-6"
        >
          <legend className="px-2 text-lg font-bold">
            1. Тема и источники
          </legend>
          <label className="block">
            Тема
            <input
              className={input}
              value={draft.topic}
              maxLength={400}
              placeholder="Как проверить получателя перед оплатой через Zelle"
              onChange={(e) => setDraft({ ...draft, topic: e.target.value })}
            />
          </label>
          <label className="block">
            Категория
            <select
              className={input}
              value={draft.category}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  category: e.target.value as BlogDraft["category"],
                })
              }
            >
              {BLOG_CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <div className="flex flex-wrap gap-2">
            {[
              "Проверка получателя перед оплатой",
              "Как подать жалобу в базу LedgerHound",
              "Мошенничество при покупке на маркетплейсе",
              "Как проверить крипто-адрес",
            ].map((topic) => (
              <button
                type="button"
                className={button}
                key={topic}
                onClick={() => setDraft({ ...draft, topic })}
              >
                {topic}
              </button>
            ))}
          </div>
          <label className="block">
            Поисковый запрос
            <input
              className={input}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              maxLength={300}
            />
          </label>
          <button
            type="button"
            className={button}
            onClick={() =>
              void run("Поиск источников", async () => {
                const data = await request<{ results: TavilyResult[] }>(
                  "/api/blog-agent",
                  { mode: "research", query },
                );
                setResults(data.results);
              })
            }
          >
            Найти источники
          </button>
          <p className="text-sm text-slate-600">
            Выберите до 6 источников. Проверяйте первичные документы и даты:
            результат поиска не является проверкой фактов.
          </p>
          {results.map((s) => (
            <label key={s.url} className="block rounded-lg border p-3">
              <input
                type="checkbox"
                checked={draft.sources.some((x) => x.url === s.url)}
                disabled={
                  !draft.sources.some((x) => x.url === s.url) &&
                  draft.sources.length >= 6
                }
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    sources: e.target.checked
                      ? [...draft.sources, s]
                      : draft.sources.filter((x) => x.url !== s.url),
                  })
                }
              />
              <strong className="ms-2">{s.title}</strong>
              <span className="block text-xs">{s.url}</span>
              <span className="block text-sm">{s.content}</span>
            </label>
          ))}
          <details>
            <summary>Добавить источник вручную</summary>
            <div className="space-y-2 py-3">
              <label className="block">
                Название источника
                <input
                  className={input}
                  value={manual.title}
                  onChange={(e) =>
                    setManual({ ...manual, title: e.target.value })
                  }
                />
              </label>
              <label className="block">
                URL источника
                <input
                  className={input}
                  value={manual.url}
                  onChange={(e) =>
                    setManual({ ...manual, url: e.target.value })
                  }
                />
              </label>
              <label className="block">
                Проверенная выдержка
                <textarea
                  className={input}
                  rows={4}
                  maxLength={12000}
                  value={manual.content}
                  onChange={(e) =>
                    setManual({ ...manual, content: e.target.value })
                  }
                />
              </label>
              <button
                type="button"
                className={button}
                onClick={() => {
                  if (
                    !manual.title.trim() ||
                    !manual.content.trim() ||
                    !/^https?:\/\//.test(manual.url) ||
                    !safeBlogUrl(manual.url) ||
                    draft.sources.length >= 6
                  ) {
                    setError(
                      "Нужны название, URL и выдержка; максимум 6 источников",
                    );
                    return;
                  }
                  setDraft({
                    ...draft,
                    sources: [...draft.sources, { ...manual, score: 1 }],
                  });
                  setManual({ title: "", url: "", content: "" });
                }}
              >
                Добавить источник
              </button>
            </div>
          </details>
          <ul className="space-y-2">
            {draft.sources.map((s) => (
              <li key={s.url} className="rounded-lg bg-slate-50 p-3">
                <a
                  href={safeBlogUrl(s.url) ? s.url : undefined}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline"
                >
                  {s.title}
                </a>
                <p className="text-xs">{s.content.slice(0, 500)}</p>
                <button
                  type="button"
                  className="text-sm underline"
                  onClick={() =>
                    setDraft({
                      ...draft,
                      sources: draft.sources.filter((x) => x.url !== s.url),
                    })
                  }
                >
                  Убрать источник
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className={button}
            disabled={!draft.sources.length}
            onClick={() =>
              void run("Предложения тем", async () => {
                const d = await request<{ suggestions: typeof suggestions }>(
                  "/api/blog-agent",
                  { mode: "suggest-topics", sources: draft.sources },
                );
                setSuggestions(d.suggestions);
              })
            }
          >
            Предложить темы по источникам
          </button>
          {suggestions.map((s) => (
            <button
              type="button"
              key={s.title}
              className="block text-start underline"
              onClick={() =>
                setDraft({
                  ...draft,
                  topic: s.title,
                  category: s.category as BlogDraft["category"],
                })
              }
            >
              {s.title} — {s.rationale}
            </button>
          ))}
          <button
            type="button"
            className={button + " bg-slate-900 text-white"}
            disabled={!draft.topic.trim() || !draft.sources.length}
            onClick={() => {
              if (
                draft.articles.en &&
                !confirm(
                  "Заменить оригинал? Переводы и одобрения будут сброшены.",
                )
              )
                return;
              void run("Английский черновик", async () => {
                accept(
                  await request<ArticleResult>("/api/blog-agent", {
                    mode: "generate",
                    topic: draft.topic,
                    category: draft.category,
                    sources: draft.sources,
                  }),
                  "en",
                );
                setActive("en");
              });
            }}
          >
            Создать английский черновик
          </button>
        </fieldset>
        {draft.articles.en && (
          <section className="space-y-5 rounded-2xl border bg-white p-6">
            <h2 className="text-xl font-bold">2. Полный текст и проверка</h2>
            <div className="flex flex-wrap gap-2">
              {BLOG_LOCALES.map((loc) => (
                <button
                  type="button"
                  aria-pressed={active === loc}
                  className={
                    button + (active === loc ? " bg-slate-900 text-white" : "")
                  }
                  key={loc}
                  disabled={!draft.articles[loc]}
                  onClick={() => {
                    setActive(loc);
                    setEditing(false);
                  }}
                >
                  {LABELS[loc]} {draft.approved[loc] ? "✓" : ""}
                </button>
              ))}
            </div>
            {article && (
              <>
                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    className={button}
                    onClick={() => setEditing(!editing)}
                  >
                    {editing
                      ? "Полный предпросмотр"
                      : "Редактировать текст и метаданные"}
                  </button>
                  {active === "en" && (
                    <button
                      type="button"
                      className={button}
                      disabled={!editable}
                      onClick={() =>
                        void run("Редактура оригинала", async () =>
                          accept(
                            await request<ArticleResult>("/api/blog-agent", {
                              mode: "edit",
                              article,
                            }),
                            "en",
                          ),
                        )
                      }
                    >
                      Редактура ясности без новых фактов
                    </button>
                  )}
                </div>
                {editing ? (
                  <fieldset disabled={!editable}>
                    <ArticleEditor
                      article={article}
                      onChange={(a) => revise(active, a)}
                    />
                  </fieldset>
                ) : (
                  <article
                    dir={active === "ar" ? "rtl" : "ltr"}
                    className="space-y-4"
                  >
                    <h1 className="text-3xl font-bold">{article.title}</h1>
                    <p>{article.excerpt}</p>
                    <dl className="rounded-xl bg-slate-50 p-4 text-sm">
                      <dt>Slug</dt>
                      <dd>{article.slug}</dd>
                      <dt>SEO title</dt>
                      <dd>{article.metaTitle}</dd>
                      <dt>SEO description</dt>
                      <dd>{article.metaDescription}</dd>
                      <dt>Keywords</dt>
                      <dd>{article.keywords.join(", ")}</dd>
                    </dl>
                    <ArticleContent article={article} base="" />
                  </article>
                )}
                <label className="block rounded-lg bg-amber-50 p-4 text-sm">
                  <input
                    type="checkbox"
                    checked={draft.approved[active] === true}
                    disabled={!editable}
                    onChange={(e) => check(active, e.target.checked)}
                  />
                  <span className="ms-2">
                    Я прочитал полный текст, проверил факты, источники и ссылки{" "}
                    {active === "en" ? "оригинала" : "этого перевода"}.
                  </span>
                </label>
              </>
            )}
          </section>
        )}
        {draft.articles.en && (
          <fieldset
            disabled={!editable || !draft.approved.en}
            className="space-y-4 rounded-2xl border bg-white p-6"
          >
            <legend className="px-2 text-lg font-bold">
              3. Переводы после проверки оригинала
            </legend>
            <p className="text-sm">
              Сначала одобрите английский текст. Правка оригинала сбрасывает
              переводы. Готовые версии сохраняются при сбое.
            </p>
            <div className="flex flex-wrap gap-2">
              {BLOG_LOCALES.filter((l) => l !== "en").map((loc) => (
                <button
                  type="button"
                  key={loc}
                  className={button}
                  onClick={() => {
                    if (
                      draft.articles[loc] &&
                      !confirm("Заменить перевод " + LABELS[loc] + "?")
                    )
                      return;
                    void run("Перевод: " + LABELS[loc], async () => {
                      await translate(loc);
                      setActive(loc);
                      setEditing(false);
                    });
                  }}
                >
                  {draft.articles[loc] ? "Повторить: " : "Перевести: "}
                  {LABELS[loc]}
                </button>
              ))}
            </div>
            <button
              type="button"
              className={button}
              onClick={() =>
                void run("Недостающие переводы", async () => {
                  for (const loc of BLOG_LOCALES.filter(
                    (l) => l !== "en" && !draft.articles[l],
                  ))
                    await translate(loc);
                })
              }
            >
              Перевести только недостающие
            </button>
          </fieldset>
        )}
        {draft.articles.en && (
          <section className="space-y-4 rounded-2xl border bg-white p-6">
            <h2 className="text-xl font-bold">4. Публикация на VPS</h2>
            <p>
              В GitHub сохраняются 6 версий статьи и индекс. VPS отдельно
              собирает и проверяет выпуск. Коммит ещё не означает, что статья
              опубликована.
            </p>
            {!locked && (
              <>
                <button
                  type="button"
                  className={button}
                  disabled={
                    !!busy || !BLOG_LOCALES.every((l) => draft.approved[l])
                  }
                  onClick={() =>
                    void run("Проверка адреса", async () => {
                      assertTranslations(draft.articles);
                      const d = await request<Preflight>(
                        "/api/blog-agent/publish?slug=" +
                          encodeURIComponent(draft.articles.en!.slug),
                      );
                      setPreflight(d);
                      setOverwrite(false);
                    })
                  }
                >
                  Проверить адрес публикации
                </button>
                {preflight && (
                  <p>
                    {preflight.exists
                      ? "Статья уже существует. Её обновление заменит текст и метаданные."
                      : "Адрес свободен: будет создана новая статья."}
                  </p>
                )}
                {preflight?.exists && (
                  <label className="block">
                    <input
                      type="checkbox"
                      checked={overwrite}
                      onChange={(e) => setOverwrite(e.target.checked)}
                    />{" "}
                    Я подтверждаю обновление существующей статьи
                  </label>
                )}
                <button
                  type="button"
                  className={button + " bg-slate-900 text-white"}
                  disabled={
                    !!busy ||
                    !preflight ||
                    (preflight.exists && !overwrite) ||
                    !BLOG_LOCALES.every((l) => draft.approved[l])
                  }
                  onClick={() => {
                    if (
                      confirm(
                        "Сохранить проверенную статью в GitHub и передать на сборку VPS?",
                      )
                    )
                      void run("Сохранение в GitHub", savePublication);
                  }}
                >
                  Сохранить и передать на VPS
                </button>
              </>
            )}
            {draft.attempt && !draft.receipt && (
              <>
                <p role="status">
                  Результат сохранения ещё не подтверждён. Редактирование
                  зафиксировано; повтор использует ту же операцию.
                </p>
                <button
                  type="button"
                  className={button}
                  disabled={!!busy}
                  onClick={() =>
                    void run("Проверка сохранённой операции", async () => {
                      const d = await request<Preflight>(
                        "/api/blog-agent/publish?slug=" +
                          encodeURIComponent(draft.articles.en!.slug) +
                          "&operationId=" +
                          draft.attempt!.operationId,
                      );
                      if (d.receipt) setDraft({ ...draft, receipt: d.receipt });
                      else
                        setNotice(
                          "Операция пока не найдена. Это не доказательство отказа: предыдущий запрос мог ещё выполняться.",
                        );
                    })
                  }
                >
                  Проверить результат сохранения
                </button>
                <button
                  type="button"
                  className={button}
                  disabled={!!busy}
                  onClick={() =>
                    void run("Повтор той же операции", savePublication)
                  }
                >
                  Повторить сохранение той же операции
                </button>
              </>
            )}
            {draft.receipt && (
              <>
                <a
                  className="block underline"
                  href={draft.receipt.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Коммит {draft.receipt.sha.slice(0, 7)}
                </a>
                <button
                  type="button"
                  className={button}
                  disabled={!!busy}
                  onClick={() =>
                    void run("Проверка публикации на сайте", async () => {
                      const r = draft.receipt!;
                      setPublicationError("");
                      try {
                        const d = await request<{
                          status: string;
                          url?: string;
                        }>(
                          "/api/blog-agent/publish?sha=" +
                            r.sha +
                            "&slug=" +
                            encodeURIComponent(r.slug) +
                            "&operationId=" +
                            r.operationId,
                        );
                        setLive(
                          [
                            "live",
                            "queued",
                            "not-confirmed",
                            "unknown",
                          ].includes(d.status)
                            ? d.status
                            : "unknown",
                        );
                      } catch (e) {
                        setLive("unknown");
                        setPublicationError(
                          e instanceof Error ? e.message : "Ответ не получен",
                        );
                      } finally {
                        setPublicationCheckedAt(new Date());
                      }
                    })
                  }
                >
                  {busy === "Проверка публикации на сайте"
                    ? "Проверяю…"
                    : "Проверить публикацию на сайте"}
                </button>
                <PublicationStatus
                  status={live}
                  checking={busy === "Проверка публикации на сайте"}
                  checkedAt={publicationCheckedAt}
                  error={publicationError}
                  articleHref={"/blog/" + draft.receipt.slug}
                />
              </>
            )}
          </section>
        )}
      </div>
    </main>
  );
}
