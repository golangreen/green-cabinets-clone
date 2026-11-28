// Price my plans: the private link token of /price-my-plans/p/<id> and /review/<id>.
//
// Links carry the token in the fragment (#k=...). Browsers never send a fragment to a
// server, in a Referer header or to Google Analytics' page path. Old links used ?k=, so
// that still works. The page reads the token once, takes it out of the address bar
// (history.replaceState, so it is not in the history, a screenshot or a copied link)
// and keeps it in sessionStorage, which belongs to this tab only, so a reload still opens.

export type LinkKind = "view" | "admin";

const storeKey = (kind: LinkKind, id: string) => `gc-plans:${kind}:${id}`;

/** The token in a URL's fragment (#k=) or, for old links, its query (?k=). */
export function tokenFromUrl(search: string, hash: string): string {
  const fromHash = new URLSearchParams(hash.replace(/^#/, "")).get("k");
  const fromQuery = new URLSearchParams(search.replace(/^\?/, "")).get("k");
  return (fromHash || fromQuery || "").trim();
}

function readStored(kind: LinkKind, id: string): string {
  try {
    return sessionStorage.getItem(storeKey(kind, id)) || "";
  } catch {
    return "";
  }
}

function writeStored(kind: LinkKind, id: string, token: string): void {
  try {
    sessionStorage.setItem(storeKey(kind, id), token);
  } catch {
    /* private mode: the link still works until the page is reloaded */
  }
}

/** Forget a token the server turned down, so a reload does not try it again. */
export function forgetLinkToken(kind: LinkKind, id: string): void {
  try {
    sessionStorage.removeItem(storeKey(kind, id));
  } catch {
    /* nothing stored */
  }
}

/** Take k out of the address bar (fragment and query), keeping everything else. */
export function scrubLinkToken(): void {
  if (typeof window === "undefined") return;
  let url: URL;
  try {
    url = new URL(window.location.href);
  } catch {
    return;
  }
  const hash = new URLSearchParams(url.hash.replace(/^#/, ""));
  const inHash = hash.has("k");
  const inQuery = url.searchParams.has("k");
  if (!inHash && !inQuery) return;
  url.searchParams.delete("k");
  let nextHash = url.hash;
  if (inHash) {
    hash.delete("k");
    const rest = hash.toString();
    nextHash = rest ? `#${rest}` : "";
  }
  try {
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${nextHash}`);
  } catch {
    /* a sandboxed frame: leave the address as it is */
  }
}

/**
 * The token for this page: from the link when it has one (then stored for reloads and
 * scrubbed from the address bar), else the one this tab stored before. "" when none.
 */
export function takeLinkToken(kind: LinkKind, id: string, loc: { search: string; hash: string }): string {
  const fromUrl = tokenFromUrl(loc.search, loc.hash);
  if (fromUrl) {
    if (id) writeStored(kind, id, fromUrl);
    scrubLinkToken();
    return fromUrl;
  }
  scrubLinkToken();
  return id ? readStored(kind, id) : "";
}

/** True when the server said the link is too old (admin links last 90 days). */
export function isExpiredLink(e: unknown): boolean {
  const err = (e || {}) as { status?: number; code?: string; message?: string };
  return err.code === "expired" || err.status === 410 || /\bexpired\b/i.test(err.message || "");
}
