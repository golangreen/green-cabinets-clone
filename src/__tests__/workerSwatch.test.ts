import { afterEach, describe, expect, it, vi } from "vitest";
import worker, { SWATCH_HOSTS, SWATCH_MAX_BYTES, handleSwatch, imageSize, swatchHostAllowed, swatchTarget } from "../../worker/index";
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

// the first bytes of real files of each kind, enough to read the size from
const be = (n: number, bytes: number) => Array.from({ length: bytes }, (_, i) => (n >>> (8 * (bytes - 1 - i))) & 255);
const le = (n: number, bytes: number) => be(n, bytes).reverse();
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
const file = {
  jpeg: (w: number, h: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, ...ascii("JFIF"), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xff, 0xc2, 0, 17, 8, ...be(h, 2), ...be(w, 2), 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]),
  png: (w: number, h: number) => new Uint8Array([0x89, ...ascii("PNG"), 13, 10, 26, 10, 0, 0, 0, 13, ...ascii("IHDR"), ...be(w, 4), ...be(h, 4), 8, 2, 0, 0, 0]),
  webpLossy: (w: number, h: number) => new Uint8Array([...ascii("RIFF"), 0, 0, 0, 0, ...ascii("WEBPVP8 "), 0, 0, 0, 0, 0, 0, 0, 0x9d, 0x01, 0x2a, ...le(w, 2), ...le(h, 2)]),
  webpLossless: (w: number, h: number) => new Uint8Array([...ascii("RIFF"), 0, 0, 0, 0, ...ascii("WEBPVP8L"), 0, 0, 0, 0, 0x2f, ...le(((h - 1) << 14) | (w - 1), 4)]),
  webpExtended: (w: number, h: number) => new Uint8Array([...ascii("RIFF"), 0, 0, 0, 0, ...ascii("WEBPVP8X"), 0, 0, 0, 0, 0, 0, 0, 0, ...le(w - 1, 3), ...le(h - 1, 3)]),
  avif: (w: number, h: number) => new Uint8Array([0, 0, 0, 20, ...ascii("ftypavif"), 0, 0, 0, 0, ...ascii("mif1"), 0, 0, 0, 20, ...ascii("ispe"), 0, 0, 0, 0, ...be(w, 4), ...be(h, 4)]),
};
const photo = (bytes: Uint8Array<ArrayBuffer>, type = "image/jpeg") => new Response(bytes, { headers: { "content-type": type } });

describe("swatch size", () => {
  it("reads the size of every kind of photo the suppliers use, without decoding it", () => {
    for (const [kind, make] of Object.entries(file)) expect([kind, imageSize(make(7200, 4800))]).toEqual([kind, { w: 7200, h: 4800 }]);
    expect(imageSize(new Uint8Array(16))).toBeNull();
    expect(imageSize(new Uint8Array([0xff, 0xd8, 0xff]))).toBeNull();
  });

  it("asks Cloudflare for a smaller copy when the photo is bigger than the page needs", async () => {
    const fetcher = vi.fn(async (_u: string, init: RequestInit & { cf?: { image?: unknown } }) => photo(init.cf?.image ? file.jpeg(1024, 1024) : file.jpeg(7200, 7200)));
    const res = await handleSwatch(req(TAFISA), fetcher as unknown as typeof fetch);
    expect(res.status).toBe(200);
    expect(imageSize(new Uint8Array(await res.arrayBuffer()))).toEqual({ w: 1024, h: 1024 });
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(fetcher).toHaveBeenCalledTimes(2);
    const [url, init] = fetcher.mock.calls[1] as unknown as [string, RequestInit & { cf: { image: { width: number; fit: string } } }];
    expect(url).toBe(TAFISA);
    expect(init.redirect).toBe("manual");
    expect(init.cf.image).toMatchObject({ width: 1024, fit: "scale-down" });
  });

  it("a photo that is already small enough is fetched once", async () => {
    const fetcher = vi.fn(async () => photo(file.png(1080, 720), "image/png"));
    expect((await handleSwatch(req(TAFISA), fetcher as unknown as typeof fetch)).status).toBe(200);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("sends the photo as it is when the smaller copy fails, unless the page set a limit", async () => {
    const limit = (max: string) => new Request(`${ORIGIN}/swatch?w=1024${max}&u=${encodeURIComponent(TAFISA)}`);
    const bad: Array<() => Response> = [
      () => photo(file.jpeg(7200, 7200)), // resizing is off for the zone: the same photo comes back
      () => new Response("error", { status: 415 }),
      () => photo(new Uint8Array(10), "text/html"),
      () => new Response(null, { status: 302, headers: { location: "https://evil.example/x.jpg" } }),
    ];
    for (const again of bad) {
      const fetcher = vi.fn(async (_u: string, init: RequestInit & { cf?: { image?: unknown } }) => (init.cf?.image ? again() : photo(file.jpeg(7200, 7200))));
      const res = await handleSwatch(limit(""), fetcher as unknown as typeof fetch);
      expect(res.status).toBe(200);
      expect(imageSize(new Uint8Array(await res.arrayBuffer()))).toEqual({ w: 7200, h: 7200 });
      // a phone gets no photo rather than one that fills its memory (it then asks for the small one)
      const phone = await handleSwatch(limit("&max=4096"), fetcher as unknown as typeof fetch);
      expect(phone.status).toBe(502);
      expect(phone.headers.get("cache-control")).toBe("no-store");
      expect(fetcher.mock.calls.every(([u]) => u === TAFISA)).toBe(true);
    }
  });

  it("validates max", () => {
    const t = (q: string) => swatchTarget(new URL(`${ORIGIN}/swatch${q}&u=${encodeURIComponent(TAFISA)}`));
    expect(t("?w=1024")).toMatchObject({ ok: true, max: Infinity });
    expect(t("?max=4096")).toMatchObject({ ok: true, max: 4096 });
    expect(t("?max=abc")).toMatchObject({ ok: false, status: 400 });
    expect(t("?max=12")).toMatchObject({ ok: false, status: 400 });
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
