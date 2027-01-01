// Who the quote goes to. Kept while this browser tab is open, so a step back never empties the form.
import { create } from "zustand";
import { OWN_TOP } from "@/lib/vanity/catalog";
import { deliveryTo, placeOf, type Place } from "@/lib/vanity/delivery";
import { dollars } from "@/lib/vanity/price";
import type { VanityDesign } from "@/lib/vanity/types";

export const BOROUGHS = ["Brooklyn", "Manhattan", "Queens", "Staten Island"] as const;
/** Everywhere else we deliver, and their own installer puts it in. */
export const AWAY = "Anywhere else in the USA";
export const WANTS = [
  { id: "stone", name: "Stone top" },
  { id: "install", name: "Installation" },
  { id: "sink", name: "Sink and faucet" },
  { id: "splash", name: "Stone on the wall" },
  { id: "remove", name: "Take out the old one" },
] as const;
export type WantId = (typeof WANTS)[number]["id"];
/** What can be priced with this design. A mirror cabinet has no stone, sink or faucet, and some people bring their own top. */
export const wantsFor = (d: Pick<VanityDesign, "piece" | "counter">, away = false) =>
  WANTS.filter((w) => !(away && (w.id === "install" || w.id === "remove"))).filter((w) => (d.piece === "cabinet" ? w.id === "install" || w.id === "remove" : w.id !== "stone" || d.counter !== OWN_TOP));

/** The same words the office reads in the email. */
export const WHEN = ["As soon as we can", "In 1 to 3 months", "Just looking"] as const;

export interface Contact {
  name: string;
  email: string;
  phone: string;
  /** One of BOROUGHS, or AWAY with a ZIP. */
  borough: string;
  zip: string;
  wants: WantId[];
  when: (typeof WHEN)[number] | "";
  notes: string;
}
export type ContactErrors = Partial<Record<"name" | "email" | "phone" | "borough" | "zip", string>>;

const KEY = "gc.vanity.contact";
const EMPTY: Contact = { name: "", email: "", phone: "", borough: "", zip: "", wants: ["stone", "install"], when: "", notes: "" };

function saved(): Contact {
  try {
    return { ...EMPTY, ...JSON.parse(sessionStorage.getItem(KEY) ?? "{}") };
  } catch {
    return EMPTY;
  }
}

export const useContact = create<{ contact: Contact; setContact: (p: Partial<Contact>) => void }>((put, get) => ({
  contact: typeof window === "undefined" ? EMPTY : saved(),
  setContact: (p) => {
    const contact = { ...get().contact, ...p };
    put({ contact });
    try {
      sessionStorage.setItem(KEY, JSON.stringify(contact));
    } catch {
      /* private mode */
    }
  },
}));

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const digits = (phone: string) => phone.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");

export function check(c: Contact): ContactErrors {
  const e: ContactErrors = {};
  if (!c.name.trim()) e.name = "Please type your name.";
  if (!c.email.trim()) e.email = "Please type your email. Your quote comes there.";
  else if (!EMAIL.test(c.email.trim())) e.email = "Check your email. It should look like name@mail.com";
  if (c.phone.trim() && digits(c.phone).length !== 10) e.phone = "Check your phone number. It needs 10 digits. You can also leave it empty.";
  if (!c.borough) e.borough = "Please tap where the bathroom is.";
  if (c.borough === AWAY && !placeOf(c.zip.trim())) e.zip = /^\d{5}$/.test(c.zip.trim()) ? "We do not know this ZIP code. Check it, or write to orders@greencabinetsny.com." : "Please type your ZIP code. It has 5 numbers.";
  return e;
}

/** Where we deliver. null: in our boroughs, or the ZIP is not there yet. */
export const awayPlace = (c: Pick<Contact, "borough" | "zip">): Place | null => (c.borough === AWAY ? placeOf(c.zip.trim()) : null);

/** "about $200", or "priced in your quote" for far places and bigger orders. */
export function deliveryWords(d: Pick<VanityDesign, "piece" | "qty" | "cabinet">, place: Place): { price: number | null; words: string } {
  const pieces = d.piece === "cabinet" ? d.cabinet.qty : d.qty;
  const price = deliveryTo(place, pieces);
  return { price, words: price === null ? "priced in your quote" : `about ${dollars(price)}` };
}

/** What the office reads next to "Where". */
export function whereWords(c: Pick<Contact, "borough" | "zip">): string {
  const p = awayPlace(c);
  return p ? `${p.zip} ${p.name}, delivery only` : c.borough;
}

const KNOWN = ["gmail.com", "yahoo.com", "hotmail.com", "outlook.com", "icloud.com", "aol.com", "comcast.net", "verizon.net", "optonline.net"];
/** Real providers whose names look like a slip of a bigger one. */
const REAL = ["mail.com", "ymail.com", "email.com", "gmx.com", "aim.com", "att.net", "me.com", "mac.com", "live.com", "msn.com"];

function steps(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let last = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const was = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, last + (a[i - 1] === b[j - 1] ? 0 : 1));
      last = was;
    }
  }
  return row[b.length];
}

/** "bob@gmial.com" -> "bob@gmail.com". null when the address looks fine. */
export function didYouMean(email: string): string | null {
  const m = email.trim().toLowerCase().match(/^([^\s@]+)@([^\s@]+)$/);
  if (!m || KNOWN.includes(m[2]) || REAL.includes(m[2])) return null;
  const near = KNOWN.find((k) => steps(m[2], k) <= (k.length > 8 ? 2 : 1) && m[2][0] === k[0]);
  return near ? `${m[1]}@${near}` : null;
}
