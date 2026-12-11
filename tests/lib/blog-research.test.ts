// @vitest-environment node
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { researchTopics } from "@/lib/research/tavily";
const fetcher = vi.fn();
beforeEach(() => {
  vi.stubEnv("TAVILY_API_KEY", "test");
  vi.stubGlobal("fetch", fetcher);
  fetcher.mockReset();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
describe("blog source research", () => {
  it("does not force non-crypto queries into crypto or repeat them in other languages", async () => {
    fetcher.mockResolvedValue(
      Response.json({
        results: [
          {
            title: "Agency",
            url: "https://example.org/source",
            content: "Example",
            score: 1,
            published_date: "2026-12-01",
          },
        ],
      }),
    );
    const result = await researchTopics("Zelle recipient fraud");
    expect(fetcher).toHaveBeenCalledTimes(1);
    const payload = JSON.parse(fetcher.mock.calls[0][1].body);
    expect(payload.query).toBe("Zelle recipient fraud");
    expect(result[0].publishedDate).toBe("2026-12-01");
    expect(fetcher.mock.calls[0][1].signal).toBeDefined();
  });
  it("relaxes date filters only after a successful empty result, up to three requests", async () => {
    fetcher.mockImplementation(async () => Response.json({ results: [] }));
    expect(await researchTopics("Recipient scam")).toEqual([]);
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(fetcher.mock.calls.map(([, r]) => JSON.parse(r.body).topic)).toEqual(
      ["news", "news", "general"],
    );
  });
  it.each([401, 403, 429, 500])(
    "does not amplify provider failure %s",
    async (status) => {
      fetcher.mockResolvedValue(
        Response.json({ error: "Private provider message" }, { status }),
      );
      await expect(researchTopics("fraud")).rejects.toThrow(
        "Research unavailable",
      );
      expect(fetcher).toHaveBeenCalledTimes(1);
    },
  );
});
