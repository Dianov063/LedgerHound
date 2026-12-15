import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from "@testing-library/react";
import BlogPage from "@/app/[locale]/blog-agent/page";
import { blogArticle, blogTranslations } from "../fixtures/blog-article";
import {
  BLOG_DRAFT_KEY,
  newBlogDraft,
  parseBlogDraft,
  changeArticle,
} from "@/lib/blog/editor-draft";
const id = "12345678-1234-1234-1234-123456789abc";
let failLocale: string | null,
  authFail: boolean,
  saveError: "known" | "unknown" | null;
const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
  expect((init?.headers as Record<string, string>)["x-admin-key"]).toBe(
    "admin-test",
  );
  if (authFail)
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (url === "/api/check-env") return Response.json({ ok: true });
  const body = init?.body ? JSON.parse(init.body as string) : undefined;
  if (url === "/api/blog-agent") {
    if (body.mode === "translate" && body.locale === failLocale)
      return Response.json(
        { error: "Temporary translation failure" },
        { status: 502 },
      );
    if (body.mode === "research")
      return Response.json({
        results: [
          {
            title: "Primary source",
            url: "https://example.org/source",
            content: "Verified excerpt",
            score: 1,
          },
        ],
      });
    return Response.json({ article: blogArticle(), linkWarnings: [] });
  }
  if (url.includes("publish?sha=")) return Response.json({ status: "live" });
  if (url.includes("publish?"))
    return Response.json({ exists: false, revision: null });
  if (saveError)
    return Response.json(
      {
        error: "Save refused",
        ...(saveError === "known" ? { notSaved: true } : { unknown: true }),
      },
      { status: saveError === "known" ? 400 : 502 },
    );
  return Response.json({
    receipt: {
      sha: "c".repeat(40),
      slug: "recipient-check-guide",
      operationId: body.operationId,
      url: "https://github.com/Dianov063/LedgerHound/commit/" + "c".repeat(40),
      status: "queued",
    },
  });
});
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  failLocale = null;
  authFail = false;
  saveError = null;
  fetcher.mockClear();
  vi.stubGlobal("fetch", fetcher);
  vi.stubGlobal(
    "confirm",
    vi.fn(() => true),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
async function login() {
  fireEvent.change(screen.getByLabelText("Пароль"), {
    target: { value: "admin-test" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Войти" }));
  await screen.findByText("1. Тема и источники");
}
function seed(approved = false) {
  const d = newBlogDraft();
  d.articles = approved ? blogTranslations() : { en: blogArticle() };
  if (approved)
    d.approved = { en: true, ru: true, es: true, zh: true, fr: true, ar: true };
  localStorage.setItem(BLOG_DRAFT_KEY, JSON.stringify(d));
  return d;
}
function seedPublication() {
  const d = seed(true);
  d.attempt = { operationId: id, mode: "create" };
  d.receipt = {
    sha: "c".repeat(40),
    slug: "recipient-check-guide",
    operationId: id,
    url: "https://github.com/Dianov063/LedgerHound/commit/" + "c".repeat(40),
    status: "queued",
  };
  localStorage.setItem(BLOG_DRAFT_KEY, JSON.stringify(d));
  return d;
}
describe("blog editor user flow", () => {
  it.each(["known", "unknown"] as const)(
    "only a positive notSaved response unlocks editing: %s",
    async (outcome) => {
      seed(true);
      render(<BlogPage />);
      await login();
      fireEvent.click(
        screen.getByRole("button", { name: "Проверить адрес публикации" }),
      );
      await screen.findByText(/Адрес свободен/);
      saveError = outcome;
      fireEvent.click(
        screen.getByRole("button", { name: "Сохранить и передать на VPS" }),
      );
      await screen.findByText("Save refused");
      await waitFor(() =>
        expect(
          !!parseBlogDraft(localStorage.getItem(BLOG_DRAFT_KEY)!).attempt,
        ).toBe(outcome === "unknown"),
      );
      if (outcome === "known")
        expect(
          screen.getByRole("button", { name: "Проверить адрес публикации" }),
        ).toBeEnabled();
      else
        expect(
          screen.getByRole("button", {
            name: "Проверить результат сохранения",
          }),
        ).toBeEnabled();
    },
  );
  it("sends the admin credential for actual research and generation; shows full text", async () => {
    render(<BlogPage />);
    await login();
    fireEvent.change(screen.getByLabelText("Тема"), {
      target: { value: "Recipient check" },
    });
    fireEvent.change(screen.getByLabelText("Поисковый запрос"), {
      target: { value: "Recipient fraud" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Найти источники" }));
    const source = await screen.findByRole("checkbox", {
      name: /Primary source/,
    });
    fireEvent.click(source);
    fireEvent.click(
      screen.getByRole("button", { name: "Создать английский черновик" }),
    );
    await screen.findByText(/The complete article body is visible here/);
    expect(screen.getByText("Some data can be unavailable.")).toBeVisible();
    expect(
      fetcher.mock.calls.some(
        ([, r]) => JSON.parse((r?.body as string) || "{}").mode === "generate",
      ),
    ).toBe(true);
  });
  it("requires English review and resumes only missing translations after a failure", async () => {
    seed();
    render(<BlogPage />);
    await login();
    const bulk = screen.getByRole("button", {
      name: "Перевести только недостающие",
    });
    expect(bulk).toBeDisabled();
    fireEvent.click(
      screen.getByRole("checkbox", { name: /Я прочитал полный текст/ }),
    );
    failLocale = "es";
    fireEvent.click(bulk);
    await screen.findByText("Temporary translation failure");
    expect(
      parseBlogDraft(localStorage.getItem(BLOG_DRAFT_KEY)!).articles.ru,
    ).toBeDefined();
    expect(
      parseBlogDraft(localStorage.getItem(BLOG_DRAFT_KEY)!).articles.es,
    ).toBeUndefined();
    failLocale = null;
    fetcher.mockClear();
    fireEvent.click(bulk);
    await waitFor(() =>
      expect(
        parseBlogDraft(localStorage.getItem(BLOG_DRAFT_KEY)!).articles.ar,
      ).toBeDefined(),
    );
    const locales = fetcher.mock.calls
      .map(([, r]) => (r?.body ? JSON.parse(r.body as string).locale : null))
      .filter(Boolean);
    expect(locales).toEqual(["es", "zh", "fr", "ar"]);
  });
  it("preserves article data after reload and invalidates translations when English changes", async () => {
    seed(true);
    const first = render(<BlogPage />);
    await login();
    first.unmount();
    render(<BlogPage />);
    await login();
    expect(screen.getByRole("button", { name: "Русский ✓" })).toBeEnabled();
    fireEvent.click(
      screen.getByRole("button", { name: "Редактировать текст и метаданные" }),
    );
    fireEvent.change(screen.getByLabelText("title", { exact: true }), {
      target: { value: "Changed original" },
    });
    await waitFor(() => {
      const d = parseBlogDraft(localStorage.getItem(BLOG_DRAFT_KEY)!);
      expect(d.articles.en?.title).toBe("Changed original");
      expect(d.articles.ru).toBeUndefined();
      expect(d.approved.en).toBeUndefined();
    });
  });
  it("401 returns to login without losing the draft", async () => {
    seed();
    render(<BlogPage />);
    await login();
    authFail = true;
    fireEvent.change(screen.getByLabelText("Поисковый запрос"), {
      target: { value: "query" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Найти источники" }));
    await screen.findByRole("button", { name: "Войти" });
    expect(
      parseBlogDraft(localStorage.getItem(BLOG_DRAFT_KEY)!).articles.en,
    ).toBeDefined();
  });
  it("distinguishes a saved commit from confirmed VPS publication", async () => {
    seed(true);
    render(<BlogPage />);
    await login();
    fireEvent.click(
      screen.getByRole("button", { name: "Проверить адрес публикации" }),
    );
    await screen.findByText(/Адрес свободен/);
    fireEvent.click(
      screen.getByRole("button", { name: "Сохранить и передать на VPS" }),
    );
    await screen.findByText(/Ожидает сборки и проверки на VPS/);
    expect(
      screen.queryByRole("link", { name: "Открыть опубликованную статью" }),
    ).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Проверить публикацию на сайте" }),
    );
    await screen.findByText(/Публикация подтверждена на VPS/);
    expect(
      screen.getByRole("link", { name: "Открыть опубликованную статью" }),
    ).toHaveAttribute("href", "/blog/recipient-check-guide");
    const saved = JSON.parse(localStorage.getItem(BLOG_DRAFT_KEY)!);
    expect(saved.receipt.operationId).toBe(saved.attempt.operationId);
    expect(JSON.stringify(saved)).not.toContain("admin-test");
  });
  it("blocks invalid or oversized imported drafts and locks an unknown publication snapshot", () => {
    expect(() => parseBlogDraft("null")).toThrow();
    expect(() => parseBlogDraft("x".repeat(4000001))).toThrow();
    const d = seed();
    d.attempt = { operationId: id, mode: "create" };
    expect(() => changeArticle(d, "en", blogArticle())).toThrow();
  });
  it("immediately shows progress beside the button, then scrolls and focuses an unchanged queued result on every check", async () => {
    const original = seedPublication();
    render(<BlogPage />);
    await login();
    const result = screen.getByTestId("blog-publication-result");
    const scroll = vi.fn();
    Object.defineProperty(result, "scrollIntoView", { value: scroll });
    let finish!: (response: Response) => void;
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string, init?: RequestInit) => {
        if (url.includes("publish?sha="))
          return new Promise<Response>((resolve) => {
            finish = resolve;
          });
        return fetcher(url, init);
      }),
    );
    for (let attempt = 0; attempt < 2; attempt++) {
      scroll.mockClear();
      fireEvent.click(
        screen.getByRole("button", { name: "Проверить публикацию на сайте" }),
      );
      expect(screen.getByRole("button", { name: "Проверяю…" })).toBeDisabled();
      expect(result).toHaveTextContent("Проверяю публикацию…");
      expect(result).toHaveAttribute("aria-busy", "true");
      expect(scroll).toHaveBeenCalledWith(
        expect.objectContaining({ block: "center" }),
      );
      finish(Response.json({ status: "queued" }));
      await waitFor(() => expect(result).toHaveAttribute("aria-busy", "false"));
      expect(result).toHaveTextContent("Статья сохранена. Ожидает публикации");
      expect(result).toHaveTextContent("Последняя проверка:");
      await waitFor(() => expect(result).toHaveFocus());
      expect(scroll.mock.calls.length).toBeGreaterThanOrEqual(2);
    }
    expect(
      parseBlogDraft(localStorage.getItem(BLOG_DRAFT_KEY)!).receipt,
    ).toEqual(original.receipt);
    expect(
      screen.queryByRole("link", { name: "Открыть опубликованную статью" }),
    ).not.toBeInTheDocument();
  });
  it("shows a failed recheck locally and clears an earlier success without changing publication identity", async () => {
    const original = seedPublication();
    render(<BlogPage />);
    await login();
    fireEvent.click(
      screen.getByRole("button", { name: "Проверить публикацию на сайте" }),
    );
    await screen.findByText("Статья опубликована");
    expect(
      screen.getByRole("link", { name: "Открыть опубликованную статью" }),
    ).toBeVisible();
    const result = screen.getByTestId("blog-publication-result");
    const scroll = vi.fn();
    Object.defineProperty(result, "scrollIntoView", { value: scroll });
    const failedRead = vi.fn(async () =>
      Response.json({ error: "Site temporarily unavailable" }, { status: 502 }),
    );
    vi.stubGlobal("fetch", failedRead);
    fireEvent.click(
      screen.getByRole("button", { name: "Проверить публикацию на сайте" }),
    );
    await screen.findByText("Не удалось проверить публикацию");
    expect(result).toHaveTextContent("Site temporarily unavailable");
    expect(result).toHaveFocus();
    expect(
      screen.queryByRole("link", { name: "Открыть опубликованную статью" }),
    ).not.toBeInTheDocument();
    expect(
      parseBlogDraft(localStorage.getItem(BLOG_DRAFT_KEY)!).receipt,
    ).toEqual(original.receipt);
    expect(failedRead).toHaveBeenCalledTimes(1);
  });
  it.each([
    ["not-confirmed", "Страницы статьи ещё не подтверждены"],
    ["unrecognised", "Не удалось проверить публикацию"],
  ])("does not present %s as published", async (status, heading) => {
    seedPublication();
    render(<BlogPage />);
    await login();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ status })),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Проверить публикацию на сайте" }),
    );
    await screen.findByText(heading);
    expect(
      screen.queryByRole("link", { name: "Открыть опубликованную статью" }),
    ).not.toBeInTheDocument();
  });
});
