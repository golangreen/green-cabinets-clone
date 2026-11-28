import { afterEach, describe, expect, it, vi } from "vitest";
import worker, { SWATCH_HOSTS, SWATCH_MAX_BYTES, handleSwatch, swatchHostAllowed, swatchTarget } from "../../worker/index";
import { ALL_PANELS } from "@/data/finishes";
import { EGGER_COLORS } from "@/lib/eggerColors";

const ORIGIN = "https://greencabinetsny.com";
const TAFISA = "https://tafisa.ca/sites/default/files/960x960_L175%28C%29_hires.jpg";
const req = (u: string, init?: RequestInit) => new Request(`${ORIGIN}/swatch?w=1024&u=${encodeURIComponent(u)}`, init);

function image(bytes = 16, type = "image/jpeg", extra: Record<string, string> = {}) {
  return new Response(new Uint8Array(bytes), { status: 200, headers: { "content-type": type, ...extra } });
}

afterEach(() => vi.restoreAllMocks());

describe("swatch allow-list", () => {
  it("covers every supplier image host the site uses", () => {
    const urls = [...ALL_PANELS.flatMap((p) => [p.hiRes, p.thumb]), ...EGGER_COLORS.map((c) => c.imageUrl)].filter((u): u is string => !!u && u.startsWith("http"));
    expect(urls.length).toBeGreaterThan(100);
    const hosts = new Set(urls.map((u) => new URL(u).hostname));
    for (const h of hosts) expect(SWATCH_HOSTS).toContain(h);
    for (const u of urls.slice(0, 50)) expect(swatchHostAllowed(new URL(u))).toBe(true);
  });

  it("rejects other hosts, http, credentials and odd ports", () => {
    expect(swatchHostAllowed(new URL("https://evil.example/x.jpg"))).toBe(false);
    expect(swatchHostAllowed(new URL("https://tafisa.ca.evil.example/x.jpg"))).toBe(false);
    expect(swatchHostAllowed(new URL("http://tafisa.ca/x.jpg"))).toBe(false);
    expect(swatchHostAllowed(new URL("https://user:pw@tafisa.ca/x.jpg"))).toBe(false);
    expect(swatchHostAllowed(new URL("https://tafisa.ca:8443/x.jpg"))).toBe(false);
    expect(swatchHostAllowed(new URL("https://TAFISA.CA/x.jpg"))).toBe(true);
  });

  it("validates u and w", () => {
    const t = (q: string) => swatchTarget(new URL(`${ORIGIN}/swatch${q}`));
    expect(t("")).toMatchObject({ ok: false, status: 400 });
    expect(t("?u=not%20a%20url")).toMatchObject({ ok: false, status: 400 });
    expect(t(`?u=${encodeURIComponent("https://evil.example/a.jpg")}`)).toMatchObject({ ok: false, status: 403 });
    expect(t(`?w=abc&u=${encodeURIComponent(TAFISA)}`)).toMatchObject({ ok: false, status: 400 });
    expect(t(`?w=8&u=${encodeURIComponent(TAFISA)}`)).toMatchObject({ ok: false, status: 400 });
    expect(t(`?w=99999&u=${encodeURIComponent(TAFISA)}`)).toMatchObject({ ok: false, status: 400 });
    expect(t(`?u=${encodeURIComponent(TAFISA)}`)).toMatchObject({ ok: true, width: 1024 });
    expect(t(`?w=512&u=${encodeURIComponent(TAFISA)}`)).toMatchObject({ ok: true, width: 512 });
  });
});

describe("handleSwatch", () => {
  it("proxies an allowed image with CORS and a long public cache", async () => {
    const fetcher = vi.fn(async () => image(32));
    const res = await handleSwatch(req(TAFISA), fetcher as unknown as typeof fetch);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(res.headers.get("cache-control")).toMatch(/public, max-age=\d{6,}/);
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect((await res.arrayBuffer()).byteLength).toBe(32);
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit & { cf?: { cacheEverything?: boolean } }];
    expect(url).toBe(TAFISA);
    expect(init.redirect).toBe("manual");
    expect(init.cf?.cacheEverything).toBe(true);
  });

  it("GET only", async () => {
    const fetcher = vi.fn();
    const res = await handleSwatch(req(TAFISA, { method: "POST" }), fetcher as unknown as typeof fetch);
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("GET");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("400 / 403 on bad input without calling upstream", async () => {
    const fetcher = vi.fn();
    expect((await handleSwatch(new Request(`${ORIGIN}/swatch`), fetcher as unknown as typeof fetch)).status).toBe(400);
    expect((await handleSwatch(req("https://evil.example/x.jpg"), fetcher as unknown as typeof fetch)).status).toBe(403);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("refuses non-images, SVG and upstream errors", async () => {
    const html = vi.fn(async () => new Response("<html>", { headers: { "content-type": "text/html" } }));
    expect((await handleSwatch(req(TAFISA), html as unknown as typeof fetch)).status).toBe(502);
    const svg = vi.fn(async () => image(10, "image/svg+xml"));
    expect((await handleSwatch(req(TAFISA), svg as unknown as typeof fetch)).status).toBe(502);
    const missing = vi.fn(async () => new Response("no", { status: 404 }));
    expect((await handleSwatch(req(TAFISA), missing as unknown as typeof fetch)).status).toBe(502);
    const down = vi.fn(async () => {
      throw new Error("network");
    });
    expect((await handleSwatch(req(TAFISA), down as unknown as typeof fetch)).status).toBe(502);
  });

  it("caps the size at 8 MB, declared or streamed", async () => {
    const declared = vi.fn(async () => image(10, "image/jpeg", { "content-length": String(SWATCH_MAX_BYTES + 1) }));
    expect((await handleSwatch(req(TAFISA), declared as unknown as typeof fetch)).status).toBe(502);
    const streamed = vi.fn(async () => {
      const chunk = new Uint8Array(1024 * 1024);
      let sent = 0;
      const body = new ReadableStream<Uint8Array>({
        pull(c) {
          if (sent++ > 9) c.close();
          else c.enqueue(chunk);
        },
      });
      return new Response(body, { headers: { "content-type": "image/png" } });
    });
    expect((await handleSwatch(req(TAFISA), streamed as unknown as typeof fetch)).status).toBe(502);
  });

  it("follows redirects only to allowed hosts", async () => {
    const ok = vi.fn(async (u: string) => (u === TAFISA ? new Response(null, { status: 302, headers: { location: "/sites/default/files/other.jpg" } }) : image(8)));
    const res = await handleSwatch(req(TAFISA), ok as unknown as typeof fetch);
    expect(res.status).toBe(200);
    expect(ok.mock.calls[1][0]).toBe("https://tafisa.ca/sites/default/files/other.jpg");
    const bad = vi.fn(async () => new Response(null, { status: 301, headers: { location: "https://evil.example/x.jpg" } }));
    expect((await handleSwatch(req(TAFISA), bad as unknown as typeof fetch)).status).toBe(403);
    const loop = vi.fn(async () => new Response(null, { status: 302, headers: { location: TAFISA } }));
    expect((await handleSwatch(req(TAFISA), loop as unknown as typeof fetch)).status).toBe(502);
  });
});

describe("worker fetch", () => {
  const env = { ASSETS: { fetch: vi.fn(async () => new Response("asset")) } };

  it("routes /swatch to the proxy and leaves pages and redirects alone", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => image(4));
    const sw = await worker.fetch(req(TAFISA), env);
    expect(sw.status).toBe(200);
    expect(sw.headers.get("access-control-allow-origin")).toBe("*");
    expect(env.ASSETS.fetch).not.toHaveBeenCalled();

    const page = await worker.fetch(new Request(`${ORIGIN}/about`), env);
    expect(await page.text()).toBe("asset");
    const legacy = await worker.fetch(new Request(`${ORIGIN}/shop`), env);
    expect(legacy.status).toBe(301);
    const www = await worker.fetch(new Request(`https://www.greencabinetsny.com/swatch?u=${encodeURIComponent(TAFISA)}`), env);
    expect(www.status).toBe(301);
  });
});
