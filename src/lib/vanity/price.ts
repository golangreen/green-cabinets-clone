// The cabinet price, the same numbers the old designer used. Golan sets these: never change them here
// without asking. The stone, sink, faucet and installation are quoted apart.
import { isFlatMirror } from "./cabinet";
import { finishOf } from "./catalog";
import type { VanityDesign } from "./types";

/** Dollars for each inch of width, by panel maker. */
export const RATES: Record<string, number> = { Tafisa: 18, AGT: 20, Egger: 22, Wilsonart: 22, Shinnoki: 25 };
const OTHER = 22;
export const SHELF = 150;
export const LED = 150;

export interface PriceLine {
  label: string;
  note?: string;
  /** Whole dollars. All lines together are the total. */
  amount: number;
}
export interface Price {
  rate: number;
  lines: PriceLine[];
  total: number;
}

export const rateFor = (finish: string) => RATES[finishOf(finish)?.brand ?? ""] ?? OTHER;

/** 48 -> "48", 35.5 -> "35 1/2", 41.0625 -> "41 1/16" */
export function inches(v: number): string {
  const n = Math.round(v * 16);
  const whole = Math.floor(n / 16);
  let top = n % 16;
  if (!top) return String(whole);
  let bottom = 16;
  while (top % 2 === 0) {
    top /= 2;
    bottom /= 2;
  }
  return whole ? `${whole} ${top}/${bottom}` : `${top}/${bottom}`;
}

export const dollars = (v: number) => `$${Math.round(v).toLocaleString("en-US")}`;

const WHERE = { left: "on the left", right: "on the right", middle: "in the middle", both: "on both sides", none: "" } as const;

export function priceOf(d: VanityDesign): Price {
  const rate = rateFor(d.finish);
  const lines: PriceLine[] = [];
  const times = (w: number, qty: number) => `${inches(w)} in x ${dollars(rate)} an inch${qty > 1 ? ` x ${qty}` : ""}`;
  if (d.piece !== "cabinet") {
    lines.push({ label: d.qty > 1 ? `${d.qty} vanity cabinets` : "Vanity cabinet", note: times(d.width, d.qty), amount: d.width * rate * d.qty });
    if (d.shelf !== "none") lines.push({ label: `Open shelves ${WHERE[d.shelf]}`, amount: d.shelf === "both" ? 2 * SHELF : SHELF });
    if (d.openBase) lines.push({ label: "Open shelf at the bottom", amount: SHELF });
  }
  if (d.piece !== "vanity") {
    const c = d.cabinet;
    const flat = isFlatMirror(c);
    lines.push({ label: c.qty > 1 ? `${c.qty} ${flat ? "lighted mirrors" : "mirror cabinets"}` : flat ? "Lighted mirror" : "Mirror cabinet", note: times(c.width, c.qty), amount: c.width * rate * c.qty });
    if (c.style === "framed-shelf") lines.push({ label: `Open shelves ${WHERE[c.shelf]}`, amount: c.shelf === "both" ? 2 * SHELF : SHELF });
    if (c.style !== "led" && c.openBase) lines.push({ label: "Open shelf at the bottom of the mirror cabinet", amount: SHELF });
    if (c.style === "led") lines.push({ label: "Light around the mirror", amount: LED });
  }
  const total = Math.round(lines.reduce((s, l) => s + l.amount, 0));
  return { rate, lines: wholeDollars(lines, total), total };
}

/** Lines in whole dollars that add up to the total. The dollars left over go to the lines that lost the most cents. */
function wholeDollars(lines: PriceLine[], total: number): PriceLine[] {
  const down = lines.map((l) => Math.floor(l.amount));
  const cents = (i: number) => lines[i].amount - down[i];
  const first = lines.map((_, i) => i).sort((a, b) => cents(b) - cents(a) || a - b);
  const more = new Set(first.slice(0, total - down.reduce((s, v) => s + v, 0)));
  return lines.map((l, i) => ({ ...l, amount: down[i] + (more.has(i) ? 1 : 0) }));
}
