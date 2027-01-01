// The Send form's gentle checks: a mistyped email, an address we can not find,
// a place outside our four boroughs. Suggestions, never walls.
import type { AreaKind } from "@plans/types.ts";
import { inOurBoroughs } from "@plans/area.ts";

const EMAIL_DOMAINS = ["gmail.com", "yahoo.com", "hotmail.com", "outlook.com", "icloud.com", "aol.com", "verizon.net", "optonline.net", "comcast.net", "protonmail.com"];
/** Real domains that only look like a typo of a bigger one. */
const ALSO_REAL = new Set([
  "mail.com",
  "ymail.com",
  "email.com",
  "gmx.com",
  "me.com",
  "mac.com",
  "live.com",
  "msn.com",
  "aim.com",
  "cloud.com",
  "proton.me",
  "hotmail.co",
  "rocketmail.com",
]);
/** ".con" and friends: endings nobody has. */
const TLD_TYPOS: Record<string, string> = { con: "com", cmo: "com", ocm: "com", comm: "com", vom: "com", xom: "com", cpm: "com", nte: "net", ent: "net", ogr: "org" };

/** Letters to change, add, drop or swap to get from a to b. */
function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  return d[a.length][b.length];
}

/** "bob@gmial.com" -> "bob@gmail.com". Null when the address looks fine. */
export function emailSuggestion(email: string): string | null {
  const m = /^([^\s@]+)@([^\s@]+\.[^\s@]{2,})$/.exec(email.trim());
  if (!m) return null;
  const domain = m[2].toLowerCase();
  if (EMAIL_DOMAINS.includes(domain) || ALSO_REAL.has(domain)) return null;
  const close = EMAIL_DOMAINS.find((d) => distance(domain, d) <= (d.length > 9 ? 2 : 1) && domain[0] === d[0]);
  if (close) return `${m[1]}@${close}`;
  const dot = domain.lastIndexOf(".");
  const tld = TLD_TYPOS[domain.slice(dot + 1)];
  return tld ? `${m[1]}@${domain.slice(0, dot)}.${tld}` : null;
}

/** The ZIP at the end of an address ("123 Main St, Brooklyn, NY 11222"), or the ZIP alone. */
export function zipOf(text: string): string | null {
  return /(?:^|[\s,])(\d{5})(?:-\d{4})?(?:,?\s*usa?)?$/i.exec(text.trim())?.[1] ?? null;
}

/** What is missing from the address, or null when we can work with it. */
export function addressProblem(text: string): string | null {
  const t = text.trim();
  if (!t) return "Please add the address or the ZIP code.";
  if (zipOf(t) || (t.match(/\p{L}/gu) || []).length >= 3) return null;
  return "Please add the street and borough, or the 5 number ZIP code.";
}

/** What is missing from a ZIP code, or null. */
export function zipProblem(zip: string): string | null {
  return /^\d{5}$/.test(zip.trim()) ? null : "Please add the 5 number ZIP code.";
}

/** A ZIP where we measure and install ourselves. */
export const isOurZip = (zip: string): boolean => /^\d{5}$/.test(zip.trim()) && inOurBoroughs(zip.trim());

/** It goes outside our boroughs: "somewhere else" without one of our ZIPs, or an address with another ZIP. */
export function goesFar(c: { place?: string; zip: string; address: string }): boolean {
  if (c.place === "away") return !isOurZip(c.zip);
  const zip = zipOf(c.address);
  return zip !== null && !isOurZip(zip);
}

/** Delivery outside the city: said before anything is paid, wherever that choice shows. */
export function awayWords(kinds: AreaKind[]): string {
  return `${!kinds.length || kinds.includes("kitchen") ? "Kitchens" : "Cabinets"} outside New York City need a check with Green Cabinets first. We look at the distance and tell you the delivery price before you pay anything.`;
}

/** "In New York City" is picked, and the place is not one we install in. */
export const OUTSIDE_WORDS = "We measure and install in Brooklyn, Manhattan, Queens and Staten Island. We can still build your cabinets and deliver them to you.";

/** True when the place is clearly outside the four boroughs we work in. Never stops a send. */
export function outsideArea(text: string): boolean {
  const zip = zipOf(text);
  if (zip) return !inOurBoroughs(zip);
  return /\bbronx\b|\bnew jersey\b|\bconnecticut\b|,\s*(nj|ct|pa)\b/i.test(text);
}
