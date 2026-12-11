// @vitest-environment node
import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import { POST } from "@/app/api/blog-agent/route";
import { blogArticle } from "../fixtures/blog-article";
vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: vi.fn(async () => ({ success: true })),
}));
vi.mock("@/lib/research/tavily", () => ({
  researchTopics: vi.fn(async () => []),
}));
const source = {
  title: "Source",
  url: "https://example.org/source",
  content: "Verified example",
  score: 1,
};
const fetcher = vi.fn();
const req = (body: unknown, key = "test-key") =>
  new Request("http://localhost/api/blog-agent", {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-key": key },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-10T12:00:00Z"));
  vi.stubEnv("ADMIN_PASSWORD", "test-key");
  vi.stubEnv("DEEPSEEK_API_KEY", "model-test");
  vi.stubEnv("TAVILY_API_KEY", "search-test");
  vi.stubGlobal("fetch", fetcher);
  fetcher.mockReset();
  fetcher.mockResolvedValue(
    Response.json({
      choices: [
        {
          finish_reason: "stop",
          message: { content: JSON.stringify(blogArticle()) },
        },
      ],
    }),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
describe("blog generation API", () => {
  it("denies missing credentials before any paid request", async () => {
    expect((await POST(req({ mode: "generate" }, ""))).status).toBe(401);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it.each(["not JSON", "null", "[]"])(
    "rejects malformed request %s",
    async (body) => expect((await POST(req(body))).status).toBe(400),
  );
  it.each([
    { mode: "generate", topic: "x", category: "Guide", sources: [] },
    { mode: "legacy", prompt: "unbounded" },
    { mode: "translate", locale: "invalid", article: blogArticle() },
    {
      mode: "generate",
      topic: "x".repeat(401),
      category: "Guide",
      sources: [source],
    },
  ])("refuses invalid input before model call", async (body) => {
    expect((await POST(req(body))).status).toBe(400);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("returns a schema-checked draft and uses grounded editorial instructions", async () => {
    const r = await POST(
      req({
        mode: "generate",
        topic: "Recipient check",
        category: "Guide",
        sources: [source],
      }),
    );
    expect(r.status).toBe(200);
    const payload = JSON.parse(fetcher.mock.calls[0][1].body);
    expect(payload.messages[0].content).toContain("Never invent clients");
    expect(payload.messages[0].content).toContain("/payment-safety");
    expect(payload.messages[0].content).not.toContain("ANTI-AI");
    expect(payload.messages[1].content).toContain(source.content);
  });
  it("does not require a model key for research", async () => {
    vi.stubEnv("DEEPSEEK_API_KEY", "");
    expect(
      (await POST(req({ mode: "research", query: "Recipient fraud" }))).status,
    ).toBe(200);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it.each([
    Response.json(
      { error: { message: "PRIVATE VENDOR DETAIL" } },
      { status: 429 },
    ),
    Response.json({
      choices: [{ finish_reason: "length", message: { content: "{}" } }],
    }),
    Response.json({
      choices: [{ finish_reason: "stop", message: { content: "not JSON" } }],
    }),
  ])(
    "fails without exposing upstream content or auto-retrying",
    async (answer) => {
      fetcher.mockResolvedValue(answer);
      const r = await POST(
        req({
          mode: "generate",
          topic: "x",
          category: "Guide",
          sources: [source],
        }),
      );
      expect(r.status).toBe(502);
      expect(await r.text()).not.toContain("PRIVATE");
      expect(fetcher).toHaveBeenCalledTimes(1);
    },
  );
  it("rejects incomplete model structure", async () => {
    fetcher.mockResolvedValue(
      Response.json({
        choices: [
          {
            finish_reason: "stop",
            message: {
              content: JSON.stringify(
                blogArticle({
                  sections: [{ id: "x", heading: "Bad" } as never],
                }),
              ),
            },
          },
        ],
      }),
    );
    expect(
      (
        await POST(
          req({
            mode: "generate",
            topic: "x",
            category: "Guide",
            sources: [source],
          }),
        )
      ).status,
    ).toBe(400);
  });
  it("rejects translated structural drift", async () => {
    const a = blogArticle();
    a.sections[0].blocks.pop();
    fetcher.mockResolvedValue(
      Response.json({
        choices: [
          { finish_reason: "stop", message: { content: JSON.stringify(a) } },
        ],
      }),
    );
    expect(
      (
        await POST(
          req({ mode: "translate", article: blogArticle(), locale: "ru" }),
        )
      ).status,
    ).toBe(400);
  });
});
