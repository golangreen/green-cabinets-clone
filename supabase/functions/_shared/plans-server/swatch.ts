// Price my plans (server only): fetch a supplier swatch photo, only from the
// supplier hosts our finish catalogs use (src/data/finishes/*.ts, src/lib/eggerColors.ts).

export const SWATCH_HOSTS = new Set([
  "tafisa.ca",
  "www.tafisa.ca",
  "cdn.egger.com",
  "www.egger.com",
  "ods.decospan.com",
  "www.decospan.com",
  "www.agtwood.com",
  "agtwood.com",
  "www.raphaelstoneusa.com",
  "raphaelstoneusa.com",
  "www.wilsonart.com",
]);

/** Our own copies of a maker's photo (Egger's woods) are on the website itself. */
const OWN = /^\/finishes\/[\w-]+\/[\w.-]+\.webp$/;

const MAX_BYTES = 8 * 1024 * 1024;
const TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

/** Accept the supplier URL itself or our own /swatch?u=<url> proxy link. */
export function unwrapSwatchUrl(raw: string): string {
  const s = String(raw || "").trim();
  try {
    const u = new URL(s, "https://greencabinetsny.com");
    if ((u.hostname === "greencabinetsny.com" || u.hostname === "www.greencabinetsny.com") && u.pathname === "/swatch") {
      return u.searchParams.get("u") || "";
    }
    return u.toString();
  } catch {
    return "";
  }
}

export function allowedSwatch(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" || u.username || u.password || (u.port !== "" && u.port !== "443")) return false;
    const host = u.hostname.toLowerCase();
    return SWATCH_HOSTS.has(host) || (host === "greencabinetsny.com" && OWN.test(u.pathname));
  } catch {
    return false;
  }
}

export interface FetchedImage {
  bytes: Uint8Array;
  mime: string;
}

/** Returns null when the URL is not allowed, missing, too big or not an image. Follows at most 3 redirects, each checked. */
export async function fetchSwatch(raw: string | undefined): Promise<FetchedImage | null> {
  if (!raw) return null;
  let url = unwrapSwatchUrl(raw);
  for (let hop = 0; hop < 4; hop++) {
    if (!allowedSwatch(url)) return null;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15_000);
    try {
      const res = await fetch(url, {
        redirect: "manual",
        signal: ctrl.signal,
        headers: { "User-Agent": "Mozilla/5.0 (compatible; GreenCabinetsRender/1.0)", Accept: "image/avif,image/webp,image/png,image/jpeg,*/*" },
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        await res.body?.cancel();
        if (!loc) return null;
        url = new URL(loc, url).toString();
        continue;
      }
      if (!res.ok || !res.body) {
        await res.body?.cancel();
        return null;
      }
      const mime = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      if (!TYPES.has(mime)) {
        await res.body.cancel();
        return null;
      }
      if (Number(res.headers.get("content-length") || 0) > MAX_BYTES) {
        await res.body.cancel();
        return null;
      }
      const chunks: Uint8Array[] = [];
      let total = 0;
      const reader = res.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_BYTES) {
          await reader.cancel();
          return null;
        }
        chunks.push(value);
      }
      const bytes = new Uint8Array(total);
      let off = 0;
      for (const c of chunks) {
        bytes.set(c, off);
        off += c.byteLength;
      }
      return { bytes, mime };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}
