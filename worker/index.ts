/**
 * Cloudflare Worker in front of the static site (see wrangler.jsonc).
 *
 * Runs for page requests only (not /assets/*), and does four things:
 *   0. /swatch?u=: same-origin proxy for allow-listed supplier swatch photos
 *      (WebGL needs CORS; see handleSwatch below)
 *   1. 301 www.greencabinetsny.com → greencabinetsny.com (one canonical host)
 *   2. 301 legacy URL shapes to their current pages (these used to be
 *      client-side <Navigate> redirects, which crawlers saw as 200 pages)
 *   3. everything else is served from the built files in dist/; unknown
 *      URLs get dist/404.html with a real 404 status.
 */
import { MERGED_BLOG_POSTS } from "../src/data/blogSeo";

interface Env {
  ASSETS: { fetch: (request: Request) => Promise<Response> };
}

const APEX = "greencabinetsny.com";

const EXACT_REDIRECTS: Record<string, string> = {
  "/shop": "/",
  "/contact": "/#contact",
  "/quote": "/#contact",
  // Mistyped in blog posts in December 2026; Google may have seen them.
  "/blog/shoe-entry-storage-brooklyn-townhouses": "/blog/custom-shoe-entry-storage-millwork-brooklyn-townhouses",
  "/blog/radiator-window-bench-queens-prewar": "/blog/radiator-cover-window-bench-built-ins-queens-prewar",
  "/blog/pull-out-trash-recycling-nyc": "/blog/pull-out-trash-recycling-cabinets-nyc",
  "/vanity-configurator": "/designer",
  "/vanity-designer": "/designer",
  "/staten-island-kitchen-cabinets": "/kitchen-cabinets-staten-island",
  // Linked from old posts but never built; the service area for these is
  // not decided, so they go to the closest existing page.
  "/bathroom-vanities": "/blog/custom-bathroom-vanity-nyc",
  "/custom-kitchen-cabinets-upper-west-side": "/custom-kitchen-cabinets-manhattan",
  "/custom-kitchen-cabinets-chelsea": "/custom-kitchen-cabinets-manhattan",
  // Near-duplicate neighborhood posts merged on 2026-10-19 (src/data/blogSeo.ts).
  ...Object.fromEntries(Object.entries(MERGED_BLOG_POSTS).map(([from, to]) => [`/blog/${from}`, `/blog/${to}`])),
};

const PATTERN_REDIRECTS: Array<[RegExp, (m: RegExpMatchArray) => string]> = [
  [/^\/product\/[^/]+\/?$/, () => "/"],
  [/^\/(?:neighborhoods?|boroughs?|custom-kitchen-cabinets)\/([a-z0-9-]+)\/?$/, (m) => `/custom-kitchen-cabinets-${m[1]}`],
];

export function redirectFor(url: URL): string | null {
  if (url.hostname === `www.${APEX}`) {
    return `https://${APEX}${url.pathname}${url.search}`;
  }
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : url.pathname;
  const exact = EXACT_REDIRECTS[path];
  if (exact) {
    // The query goes before the "#", or the browser reads it as part of the section name
    const [page, section] = exact.split("#");
    return `${url.origin}${page}${url.search}${section ? `#${section}` : ""}`;
  }
  for (const [re, to] of PATTERN_REDIRECTS) {
    const m = url.pathname.match(re);
    if (m) return `${url.origin}${to(m)}${url.search}`;
  }
  return null;
}

// ---------------------------------------------------------------- /swatch
//
// Same-origin proxy for supplier swatch photos, so WebGL can use them as
// textures (supplier servers send no CORS headers). Allow-listed hosts only
// (the image hosts in src/data/finishes/*.ts and src/lib/eggerColors.ts),
// GET only, images only (no SVG), at most 8 MB, cached at the edge and in the
// browser. Redirects are followed by hand and re-checked against the list.
//
// Some supplier photos are 7200 px wide. A photo clearly bigger than `w` is asked
// for again through Cloudflare's image resizing (the zone needs "Transformations"
// turned on; when it is off the same photo comes back and is sent as it is).
// `max` is a phone's limit: no photo at all rather than one with a longer side.

export const SWATCH_HOSTS = ["tafisa.ca", "ods.decospan.com", "www.raphaelstoneusa.com", "cdn.egger.com"];
export const SWATCH_MAX_BYTES = 8 * 1024 * 1024;
const SWATCH_CACHE = "public, max-age=2592000, immutable";

export type SwatchTarget = { ok: true; upstream: URL; width: number; max: number } | { ok: false; status: 400 | 403; error: string };

/** Validate a /swatch request URL: `u` must be an https URL on an allowed host; `w` an optional width 16..4096; `max` an optional limit 256..9999. */
export function swatchTarget(url: URL): SwatchTarget {
  const raw = url.searchParams.get("u");
  if (!raw) return { ok: false, status: 400, error: "missing u" };
  if (raw.length > 2048) return { ok: false, status: 400, error: "u too long" };
  let upstream: URL;
  try {
    upstream = new URL(raw);
  } catch {
    return { ok: false, status: 400, error: "bad u" };
  }
  const wRaw = url.searchParams.get("w");
  let width = 1024;
  if (wRaw !== null) {
    if (!/^\d{1,4}$/.test(wRaw)) return { ok: false, status: 400, error: "bad w" };
    width = Number(wRaw);
    if (width < 16 || width > 4096) return { ok: false, status: 400, error: "bad w" };
  }
  const mRaw = url.searchParams.get("max");
  if (mRaw !== null && (!/^\d{3,4}$/.test(mRaw) || Number(mRaw) < 256)) return { ok: false, status: 400, error: "bad max" };
  const max = mRaw === null ? Infinity : Number(mRaw);
  if (!swatchHostAllowed(upstream)) return { ok: false, status: 403, error: "host not allowed" };
  return { ok: true, upstream, width, max };
}

export function swatchHostAllowed(u: URL): boolean {
  return u.protocol === "https:" && !u.username && !u.password && (u.port === "" || u.port === "443") && SWATCH_HOSTS.includes(u.hostname.toLowerCase());
}

function swatchError(status: number, error: string): Response {
  return new Response(error, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "access-control-allow-origin": "*", "x-content-type-options": "nosniff" },
  });
}

/** Width and height from the first bytes of a JPEG, PNG, WebP or AVIF, without decoding it. */
export function imageSize(b: Uint8Array): { w: number; h: number } | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const text = (at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));
  const size = (w: number, h: number) => (w > 0 && h > 0 ? { w, h } : null);
  try {
    if (b[0] === 0xff && b[1] === 0xd8) {
      for (let p = 2; p + 9 < b.length; ) {
        if (b[p] !== 0xff) return null;
        const m = b[p + 1];
        if (m === 0xff) p += 1; // padding
        else if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return size(v.getUint16(p + 7), v.getUint16(p + 5));
        else p += 2 + v.getUint16(p + 2);
      }
      return null;
    }
    if (text(1, 3) === "PNG") return size(v.getUint32(16), v.getUint32(20));
    if (text(0, 4) === "RIFF" && text(8, 4) === "WEBP") {
      const kind = text(12, 4);
      if (kind === "VP8 ") return size(v.getUint16(26, true) & 0x3fff, v.getUint16(28, true) & 0x3fff);
      if (kind === "VP8L") return size((v.getUint32(21, true) & 0x3fff) + 1, ((v.getUint32(21, true) >>> 14) & 0x3fff) + 1);
      if (kind === "VP8X") return size((v.getUint32(23, true) >>> 8) + 1, (v.getUint32(26, true) >>> 8) + 1);
      return null;
    }
    if (text(4, 4) === "ftyp") {
      for (let p = 8; p + 16 <= Math.min(b.length, 4096); p++) if (text(p, 4) === "ispe") return size(v.getUint32(p + 8), v.getUint32(p + 12));
    }
  } catch {
    // cut short: no size
  }
  return null;
}

type SwatchImage = { ok: true; type: string; body: Uint8Array<ArrayBuffer> } | { ok: false; error: string };

/** The picture in an upstream answer: images only (no SVG), at most 8 MB. */
async function readSwatch(res: Response): Promise<SwatchImage> {
  if (!res.ok) return { ok: false, error: `upstream ${res.status}` };
  const type = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (!type.startsWith("image/") || type.includes("svg")) return { ok: false, error: "not an image" };
  const declared = Number(res.headers.get("content-length") || "0");
  if (declared > SWATCH_MAX_BYTES) return { ok: false, error: "image too large" };
  // read with a hard cap (content-length can be missing or wrong)
  const reader = res.body?.getReader();
  if (!reader) return { ok: false, error: "empty body" };
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > SWATCH_MAX_BYTES) {
      await reader.cancel();
      return { ok: false, error: "image too large" };
    }
    chunks.push(value);
  }
  const body = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    body.set(c, at);
    at += c.byteLength;
  }
  return { ok: true, type, body };
}

/** Serve GET /swatch?u=<url>&w=<px>. `fetcher` is injectable for tests and the Vite dev server. */
export async function handleSwatch(request: Request, fetcher: typeof fetch = fetch): Promise<Response> {
  if (request.method !== "GET") {
    const r = swatchError(405, "GET only");
    r.headers.set("allow", "GET");
    return r;
  }
  const t = swatchTarget(new URL(request.url));
  if (t.ok === false) {
    const bad = t as Extract<SwatchTarget, { ok: false }>;
    return swatchError(bad.status, bad.error);
  }
  const { width, max, ...target } = t as Extract<SwatchTarget, { ok: true }>;
  let upstream = target.upstream;
  const get = (u: URL, resize?: number) =>
    fetcher(u.toString(), {
      method: "GET",
      redirect: "manual",
      headers: { accept: "image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8", "user-agent": "Mozilla/5.0 (compatible; GreenCabinetsSwatch/1.0)" },
      // Cloudflare edge cache for the upstream image
      cf: {
        cacheEverything: true,
        cacheTtl: 2592000,
        cacheTtlByStatus: { "200-299": 2592000, "404": 300, "500-599": 0 },
        ...(resize ? { image: { width: resize, height: resize, fit: "scale-down", quality: 90 } } : {}),
      },
    } as RequestInit);
  let res: Response | null = null;
  try {
    for (let hop = 0; hop < 4; hop++) {
      res = await get(upstream);
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        if (!loc) return swatchError(502, "bad redirect");
        const next = new URL(loc, upstream);
        if (!swatchHostAllowed(next)) return swatchError(403, "redirect host not allowed");
        upstream = next;
        res = null;
        continue;
      }
      break;
    }
  } catch {
    return swatchError(502, "upstream failed");
  }
  if (!res) return swatchError(502, "too many redirects");
  let got = await readSwatch(res);
  if (got.ok === false) return swatchError(502, (got as Extract<SwatchImage, { ok: false }>).error);
  const longSide = (i: Extract<SwatchImage, { ok: true }>) => {
    const s = imageSize(i.body);
    return s ? Math.max(s.w, s.h) : 0;
  };
  let side = longSide(got as Extract<SwatchImage, { ok: true }>);
  if (side > width * 1.25) {
    try {
      const small = await readSwatch(await get(upstream, width));
      const s = small.ok ? longSide(small as Extract<SwatchImage, { ok: true }>) : 0;
      if (s > 0 && s < side) [got, side] = [small, s];
    } catch {
      // the full photo it is
    }
  }
  if (side > max) return swatchError(502, "image too large");
  const { body, type } = got as Extract<SwatchImage, { ok: true }>;
  return new Response(body, {
    status: 200,
    headers: {
      "content-type": type,
      "content-length": String(body.byteLength),
      "cache-control": SWATCH_CACHE,
      "access-control-allow-origin": "*",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
      "cross-origin-resource-policy": "cross-origin",
    },
  });
}

// ---------------------------------------------------------------- private app pages
//
// /price-my-plans/p/<id> (a customer's design) and /price-my-plans/review/<id>
// (the owner's review) are rendered in the browser from a secret link. Serve the
// bare app shell (dist/private-shell.html, written by scripts/prerender.mjs) with
// a 200, never indexed, never cached, and no referrer leaking the ?k= token.

export const PRIVATE_APP = /^\/price-my-plans\/(p|review)\/[A-Za-z0-9-]{8,64}\/?$/;

export async function privateAppPage(request: Request, env: Env): Promise<Response> {
  const shell = await env.ASSETS.fetch(new Request(new URL("/private-shell", request.url).toString(), { method: "GET", headers: request.headers }));
  if (!shell.ok) return env.ASSETS.fetch(request);
  const res = new Response(shell.body, { status: 200, headers: shell.headers });
  res.headers.set("content-type", "text/html; charset=utf-8");
  res.headers.set("x-robots-tag", "noindex, nofollow");
  res.headers.set("referrer-policy", "no-referrer");
  res.headers.set("cache-control", "no-store");
  return res;
}

// ---------------------------------------------------------------- the 3D vanity designer
//
// /designer shows the tool in a frame that loads /vanity-designer.html. The assets
// server answers any .html address with a redirect to the address without ".html",
// and /vanity-designer redirects to /designer, so the frame would load its own page.
// Serve the file itself here.

const VANITY_TOOL = "/vanity-designer.html";

async function vanityTool(request: Request, env: Env): Promise<Response> {
  const file = await env.ASSETS.fetch(new Request(new URL("/vanity-designer", request.url).toString(), { method: request.method, headers: request.headers }));
  const res = new Response(file.body, file);
  res.headers.set("x-robots-tag", "noindex"); // /designer is the page for search engines
  return res;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/swatch" && url.hostname !== `www.${APEX}`) return handleSwatch(request);
    if (url.hostname !== `www.${APEX}` && PRIVATE_APP.test(url.pathname)) return privateAppPage(request, env);
    if (url.hostname !== `www.${APEX}` && url.pathname === VANITY_TOOL) return vanityTool(request, env);
    const target = redirectFor(url);
    if (target) return Response.redirect(target, 301);
    return env.ASSETS.fetch(request);
  },
};
