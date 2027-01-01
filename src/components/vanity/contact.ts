// Who the quote goes to. Kept while this browser tab is open, so a step back never empties the form.
import { create } from "zustand";

export const BOROUGHS = ["Brooklyn", "Manhattan", "Queens", "Staten Island"] as const;
export const WANTS = [
  { id: "stone", name: "Stone top" },
  { id: "install", name: "Installation" },
  { id: "sink", name: "Sink and faucet" },
  { id: "splash", name: "Stone on the wall" },
] as const;
export type WantId = (typeof WANTS)[number]["id"];

export interface Contact {
  name: string;
  email: string;
  phone: string;
  borough: string;
  wants: WantId[];
  notes: string;
}
export type ContactErrors = Partial<Record<"name" | "email" | "phone" | "borough", string>>;

const KEY = "gc.vanity.contact";
const EMPTY: Contact = { name: "", email: "", phone: "", borough: "", wants: ["stone", "install"], notes: "" };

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
  if (!c.email.trim()) e.email = "Please type your email. Your price comes there.";
  else if (!EMAIL.test(c.email.trim())) e.email = "Check your email. It should look like name@mail.com";
  if (c.phone.trim() && digits(c.phone).length !== 10) e.phone = "Check your phone number. It needs 10 digits. You can also leave it empty.";
  if (!c.borough) e.borough = "Please tap your borough.";
  return e;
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
