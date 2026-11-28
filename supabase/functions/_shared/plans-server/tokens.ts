// Price my plans (server only): link tokens.
// 32 random bytes, base64url (43 chars). Only a sha256 hash is kept for lookup;
// comparisons are constant time.

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

export function newToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return base64url(bytes);
}

export function base64url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Constant-time string comparison (length is not secret: both are sha256 hex). */
export function safeEqual(a: string, b: string): boolean {
  const n = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < n; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

export function looksLikeToken(t: unknown): t is string {
  return typeof t === "string" && TOKEN_RE.test(t);
}

/** True when `token` hashes to `hash`. Always does the full hash and compare. */
export async function tokenMatches(token: unknown, hash: string | null | undefined): Promise<boolean> {
  const t = looksLikeToken(token) ? token : "x".repeat(43);
  const h = await sha256Hex(t);
  const ok = safeEqual(h, String(hash || ""));
  return ok && looksLikeToken(token);
}
