// @vitest-environment node
import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import { createHash } from "node:crypto";
import { GET, POST } from "@/app/api/blog-agent/publish/route";
import { blogTranslations } from "../fixtures/blog-article";
vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: async () => ({ success: true }),
}));
vi.mock("@/lib/logger", () => ({ default: { error: vi.fn(), info: vi.fn() } }));
const A = "a".repeat(40),
  B = "b".repeat(40),
  C = "c".repeat(40),
  id = "12345678-1234-1234-1234-123456789abc";
const initial =
  "export const BLOG_POSTS: BlogPostMeta[] = [\n{slug:'previous',title:'Previous'},\n];";
let head: string,
  index: string,
  live: string,
  marker: string,
  breakHealth: boolean,
  interleave: boolean,
  lostPatch: boolean;
let blobs: Map<string, string>,
  tree: { path: string; sha: string }[],
  commitParent: string,
  writes: unknown[],
  reads: string[];
const fetcher = vi.fn(
  async (
    input: string | URL | Request,
    options?: RequestInit,
  ): Promise<Response> => {
    const u = new URL(String(input)),
      method = options?.method || "GET",
      body = options?.body ? JSON.parse(options.body as string) : {};
    if (u.hostname === "www.ledgerhound.vip") {
      if (u.pathname === "/api/health")
        return Response.json(
          { status: "ok", version: live },
          { status: breakHealth ? 503 : 200 },
        );
      return new Response(
        `<main data-blog-publication="${marker}">Example article</main>`,
      );
    }
    expect(u.hostname).toBe("api.github.com");
    if (method === "GET" && u.pathname.includes("/git/refs/heads/"))
      return Response.json({ object: { sha: head } });
    if (method === "GET" && u.pathname.includes("/contents/")) {
      reads.push(u.searchParams.get("ref")!);
      const readIndex = index;
      if (interleave) {
        head = B;
        index = initial.replace(
          "title:'Previous'",
          "title:'Concurrent change'",
        );
      }
      return Response.json({
        encoding: "base64",
        content: Buffer.from(readIndex).toString("base64"),
      });
    }
    if (method === "GET" && u.pathname.includes("/git/commits/")) {
      return Response.json({ tree: { sha: "tree-base" } });
    }
    if (method === "POST" && u.pathname.endsWith("/git/blobs")) {
      const content = Buffer.from(body.content, "base64").toString(),
        sha = createHash("sha1").update(content).digest("hex");
      blobs.set(sha, content);
      return Response.json({ sha });
    }
    if (method === "POST" && u.pathname.endsWith("/git/trees")) {
      tree = body.tree;
      return Response.json({ sha: "tree-new" });
    }
    if (method === "POST" && u.pathname.endsWith("/git/commits")) {
      commitParent = body.parents[0];
      writes.push(body);
      return Response.json({
        sha: C,
        html_url: `https://github.com/Dianov063/LedgerHound/commit/${C}`,
      });
    }
    if (method === "PATCH") {
      expect(body.force).toBe(false);
      if (head !== commitParent)
        return Response.json(
          { message: "Not a fast-forward" },
          { status: 422 },
        );
      head = body.sha;
      index = blobs.get(tree.find((f) => f.path === "lib/blog/posts.ts")!.sha)!;
      if (lostPatch) throw new Error("Response lost after commit");
      return Response.json({ object: { sha: head } });
    }
    if (u.pathname.includes("/compare/"))
      return Response.json({ status: live === C ? "identical" : "behind" });
    throw new Error("Unexpected request " + method + " " + u.pathname);
  },
);
const req = (body?: unknown, query = "", key = "test-key") =>
  new Request("https://0.0.0.0:3000/api/blog-agent/publish" + query, {
    method: body === undefined ? "GET" : "POST",
    headers: { "x-admin-key": key, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const payload = () => ({
  translations: blogTranslations(),
  operationId: id,
  mode: "create",
  reviewed: true,
});
beforeEach(() => {
  head = A;
  index = initial;
  live = A;
  marker = id;
  breakHealth = false;
  interleave = false;
  lostPatch = false;
  blobs = new Map();
  tree = [];
  commitParent = "";
  writes = [];
  reads = [];
  fetcher.mockClear();
  vi.stubGlobal("fetch", fetcher);
  vi.stubEnv("ADMIN_PASSWORD", "test-key");
  vi.stubEnv("GITHUB_TOKEN", "test-token");
  vi.stubEnv("GITHUB_REPO", "Dianov063/LedgerHound");
  vi.stubEnv("GITHUB_BRANCH", "main");
  vi.stubEnv("LEDGERHOUND_SELF_HOST", "1");
  vi.stubEnv("LEDGERHOUND_PUBLIC_ORIGIN", "https://www.ledgerhound.vip");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
describe("blog publication using the real GitHub adapter", () => {
  it("checks auth before repository access", async () => {
    expect((await POST(req(payload(), "", ""))).status).toBe(401);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("creates nine safe files from one exact snapshot, but does not claim live", async () => {
    const r = await POST(req(payload()));
    expect(r.status).toBe(200);
    const d = await r.json();
    expect(d.receipt.status).toBe("queued");
    expect(tree).toHaveLength(9);
    expect(reads).toEqual([A]);
    expect(commitParent).toBe(A);
    expect(index).toContain(id);
    expect(index).toContain("locales");
  });
  it("never overwrites an existing slug in create mode", async () => {
    await POST(req(payload()));
    const next = {
      ...payload(),
      operationId: "22345678-1234-1234-1234-123456789abc",
    };
    expect((await POST(req(next))).status).toBe(409);
    expect(writes).toHaveLength(1);
  });
  it("updates metadata only after explicit revision approval", async () => {
    await POST(req(payload()));
    const pre = await (
      await GET(req(undefined, "?slug=recipient-check-guide"))
    ).json();
    const update = {
      ...payload(),
      mode: "update",
      operationId: "22345678-1234-1234-1234-123456789abc",
      expectedRevision: pre.revision,
    };
    update.translations.en.title = "Updated title";
    expect(
      (await POST(req({ ...update, expectedRevision: "wrong" }))).status,
    ).toBe(409);
    expect((await POST(req(update))).status).toBe(200);
    expect(index).toContain("Updated title");
    expect(index).toContain("slug:'previous'");
  });
  it("reuses an operation after a lost response; no second publication", async () => {
    lostPatch = true;
    expect((await POST(req(payload()))).status).toBe(502);
    const recovered = await (
      await GET(req(undefined, "?slug=recipient-check-guide&operationId=" + id))
    ).json();
    expect(recovered.receipt.sha).toBe(C);
    expect((await POST(req(payload()))).status).toBe(200);
    expect(writes).toHaveLength(1);
  });
  it("refuses same operation with different article data", async () => {
    await POST(req(payload()));
    const changed = payload();
    changed.translations.en.title = "Different";
    expect((await POST(req(changed))).status).toBe(409);
    expect(writes).toHaveLength(1);
  });
  it("does not rebase a stale index onto a newer main", async () => {
    interleave = true;
    expect((await POST(req(payload()))).status).toBe(409);
    expect(commitParent).toBe(A);
    expect(index).toContain("Concurrent change");
    expect(index).not.toContain(id);
    expect(head).toBe(B);
  });
  it("rejects nested invalid content and missing review before writes", async () => {
    const bad = payload();
    bad.translations.en.sections[0].blocks = [
      { type: "list", items: "wrong" } as never,
    ];
    expect((await POST(req(bad))).status).toBe(400);
    expect((await POST(req({ ...payload(), reviewed: false }))).status).toBe(
      400,
    );
    expect(writes).toHaveLength(0);
  });
  it("rejects invalid internal links for explicit correction", async () => {
    const body = payload();
    for (const a of Object.values(body.translations))
      a.intro = ["[Missing](/made-up-route)"];
    expect((await POST(req(body))).status).toBe(400);
    expect(writes).toHaveLength(0);
  });
  it("queued SHA is not a live publication", async () => {
    const r = await GET(
      req(undefined, `?slug=recipient-check-guide&sha=${C}&operationId=${id}`),
    );
    expect((await r.json()).status).toBe("queued");
  });
  it("requires all six pages with the operation marker on the accepted SHA", async () => {
    live = C;
    const query = `?slug=recipient-check-guide&sha=${C}&operationId=${id}`;
    expect((await (await GET(req(undefined, query))).json()).status).toBe(
      "live",
    );
    marker = "other";
    expect((await (await GET(req(undefined, query))).json()).status).toBe(
      "not-confirmed",
    );
  });
  it("unreadable VPS state stays unknown", async () => {
    breakHealth = true;
    const r = await GET(
      req(undefined, `?slug=recipient-check-guide&sha=${C}&operationId=${id}`),
    );
    expect(r.status).toBe(502);
    expect((await r.json()).status).toBe("unknown");
  });
  it("rejects route traversal before network calls", async () => {
    expect((await GET(req(undefined, "?slug=..%2Fadmin"))).status).toBe(400);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
