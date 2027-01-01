// Price my plans: customer prices from the sell table (browser-safe, no costs).
//
// The server (engine.ts) turns its private rates into a SellTable: one sell
// price per unit for every (line, finish tier, door style, option) that can
// occur. The browser multiplies the takeoff quantities by those unit prices, so
// the price on screen is exactly the price the server computes. Nothing in
// here knows hours, labor rates, overhead or profit.

import type { AreaLayout, CustomerPrice, Line, LineKey, PriceGroupId, ProjectSpec } from "./types.ts";
import { areaCount, takeoffDetail } from "./takeoff.ts";
import { layoutArea } from "./layout.ts";

export interface SellTable {
  version: string;
  /** Sell price per unit, keyed by unitKey(). */
  units: Record<string, number>;
  /** Customer range around the computed price, e.g. 0.9 and 1.1. */
  rangeLow: number;
  rangeHigh: number;
  /** Smallest job we take, in dollars. */
  minimum: number;
  /** Smallest install, in dollars (sell). Missing in tables made before installation was its own line. */
  installMinimum?: number;
}

/** Lines whose price depends on the finish tier and the door style. */
export const TIER_DOOR_KEYS: LineKey[] = [
  "base-lf",
  "wall-lf",
  "tall-lf",
  "island-back-sf",
  "end-panel-ea",
  "vanity-lf",
  "closet-lf",
  "closet-door-sf",
  "builtin-lf",
  "bench-lf",
];
/** Lines whose price depends on the finish tier only (the paneling style is in the key). */
export const TIER_KEYS: LineKey[] = ["panel-flat-sf", "panel-shaker-sf", "panel-fluted-sf"];
/** Lines priced by their option only (hardware style; counters are all "stone"). */
export const OPTION_KEYS: LineKey[] = ["hardware-ea", "counter-sf"];
/** Lines with one price whatever the materials. */
export const FLAT_KEYS: LineKey[] = ["vanity-float-ea", "sink-cutout-ea", "corner-ea", "delivery-ea", "design-hr", "install-lf"];

/**
 * The sell-table key for a line. Parts a line's price does not depend on are
 * "*", so the table stays small: "base-lf|veneer|shaker", "panel-flat-sf|tfl|*",
 * "hardware-ea|*|*|brass", "counter-sf|*|*|stone", "delivery-ea|*|*".
 */
export function unitKey(line: Pick<Line, "key" | "tier" | "door" | "option">): string {
  const k = line.key;
  if (TIER_DOOR_KEYS.includes(k)) return `${k}|${line.tier}|${line.door}`;
  if (TIER_KEYS.includes(k)) return `${k}|${line.tier}|*`;
  if (k === "counter-sf") return `${k}|*|*|stone`;
  if (k === "hardware-ea") return `${k}|*|*|${line.option || "brass"}`;
  return `${k}|*|*`;
}

/** Dollars to whole cents (an integer). */
export function toCents(v: number): number {
  return Math.round(v * 100);
}

/** Sell of one line in whole cents: qty x unit price, rounded once. Both the browser and the server use this. */
export function lineSellCents(line: Pick<Line, "key" | "tier" | "door" | "option" | "qty">, table: SellTable): number {
  const k = unitKey(line);
  const unit = table.units[k];
  if (typeof unit !== "number" || !isFinite(unit)) throw new Error(`No price for ${k} (sell table ${table.version})`);
  return toCents(line.qty * unit);
}

/** Round a customer price: to $100 under $10k, to $250 under $50k, to $1,000 above. */
export function roundPrice(v: number): number {
  if (!(v > 0)) return 0;
  const step = v < 10000 ? 100 : v < 50000 ? 250 : 1000;
  return Math.round(v / step) * step;
}

/** Split `total` cents in proportion to `weights` (equal when they are all zero), adding up exactly. */
export function spreadCents(total: number, weights: number[]): number[] {
  const n = weights.length;
  if (!n) return [];
  const sum = weights.reduce((s, w) => s + Math.max(0, w), 0);
  const w = sum > 0 ? weights.map((x) => Math.max(0, x) / sum) : weights.map(() => 1 / n);
  const raw = w.map((x) => total * x);
  const out = raw.map((x) => Math.floor(x));
  let left = total - out.reduce((s, x) => s + x, 0);
  const order = raw.map((x, i) => ({ i, r: x - Math.floor(x) })).sort((a, b) => b.r - a.r || a.i - b.i);
  for (let j = 0; left > 0 && j < order.length; j++, left--) out[order[j].i] += 1;
  return out;
}

/** Split a rounded customer price over its parts in round steps, adding up exactly. */
function spreadPrice(total: number, weights: number[]): number[] {
  const step = [100, 50].find((s) => total % s === 0) || 1;
  return spreadCents(Math.round(total / step), weights).map((v) => v * step);
}

/** Which plain group each line belongs to; every line not named here is cabinets. */
const GROUP_OF: Partial<Record<LineKey, PriceGroupId>> = {
  "counter-sf": "counter",
  "sink-cutout-ea": "counter",
  "hardware-ea": "handles",
  "install-lf": "install",
  "delivery-ea": "delivery",
  "design-hr": "delivery",
};
const GROUP_IDS: PriceGroupId[] = ["cabinets", "counter", "handles", "install", "delivery"];

/** The pieces of a customer price in whole cents (shared with the server's cost report). */
export function priceCents(spec: ProjectSpec, table: SellTable) {
  // one takeoff with installation, so the price can say what installation adds either way
  const detail = takeoffDetail({ ...spec, install: true });
  const included = spec.install !== false;
  const layouts = detail.layouts;
  const lines = included ? detail.lines : detail.lines.filter((l) => l.key !== "install-lf");
  const areas = (spec.areas || []).filter(Boolean);
  const areaCents = areas.map(() => 0);
  const index = new Map(areas.map((a, i) => [a.id, i]));
  let projectCents = 0;
  let installCents = 0;
  const groupCents = GROUP_IDS.map(() => 0);
  for (const l of lines) {
    const c = lineSellCents(l, table);
    groupCents[GROUP_IDS.indexOf(GROUP_OF[l.key] || "cabinets")] += c;
    if (l.key === "install-lf") installCents += c;
    const i = index.get(l.areaId);
    if (i === undefined) projectCents += c;
    else areaCents[i] += c;
  }
  // installation priced whether or not it is chosen, with the smallest install applied
  const installRaw = included ? installCents : detail.lines.filter((l) => l.key === "install-lf").reduce((s, l) => s + lineSellCents(l, table), 0);
  const installTopUp = installRaw > 0 ? Math.max(0, toCents(table.installMinimum || 0) - installRaw) : 0;
  const installMinimumAdded = included ? installTopUp : 0;
  // a short install is topped up to the smallest one (whole-project money, spread over the rooms)
  projectCents += installMinimumAdded;
  installCents += installMinimumAdded;
  groupCents[GROUP_IDS.indexOf("install")] += installMinimumAdded;
  const extrasCents = (spec.extras || []).reduce((s, e) => s + toCents(Number(e.price) || 0), 0);
  const subtotal = areaCents.reduce((s, c) => s + c, 0) + projectCents + extrasCents;
  const minimumCents = toCents(table.minimum || 0);
  const raise = (v: number) => (v > 0 ? Math.max(v, minimumCents) : v);
  // whole dollars: the price never carries exact cents that say how it was built
  const whole = (v: number) => Math.round(v / 100) * 100;
  const raised = raise(subtotal);
  const total = whole(raised);
  // the total with and without installation, for the customer's choice
  const without = subtotal - installCents;
  const installAdds = whole(raise(without + installRaw + installTopUp)) - whole(raise(without));
  return {
    lines,
    layouts,
    areas,
    areaCents,
    groupCents,
    projectCents,
    extrasCents,
    installCents,
    installMinimumAdded,
    installAdds,
    subtotal,
    minimumAdded: raised - subtotal,
    rounding: total - raised,
    total,
  };
}

/** Jobs bigger than this (mid price, $) are priced by hand. */
export const HAND_PRICE_OVER = 150000;
/** Plan sets with more pages than this are priced by hand. */
export const HAND_PRICE_PAGES = 30;
/** More bar than this (inches, every bar and every copy added up) is priced by hand. */
export const HAND_PRICE_BAR_IN = 240;
/** More wall paneling than this in total (sq ft) is priced by hand. */
export const HAND_PRICE_PANEL_SF = 400;
/** More areas than this (copies counted) are priced by hand. */
export const HAND_PRICE_AREAS = 8;
/** An area repeated more than this many times (Area.count, typical units) is priced by hand. */
export const HAND_PRICE_COUNT = 2;
/** A bar with this many other areas that are not kitchens (banquettes, paneling, built-ins) is priced by hand. */
export const HAND_PRICE_BAR_OTHERS = 2;
/** A walkway narrower than this (inches) means the sizes cannot be right. */
export const HAND_PRICE_WALKWAY_IN = 30;
/** Benches and banquettes longer than this (feet) are restaurant work. */
export const HAND_PRICE_BENCH_FT = 20;
/** This many rooms that are not kitchens or vanities reads as commercial or a whole-house job. */
export const HAND_PRICE_OTHER_AREAS = 3;
/** A plan set this big with a bar in it is commercial. */
export const HAND_PRICE_BAR_SET_PAGES = 15;

export const HAND_REASONS = {
  pages: "Your plan set is a big one, so we price it by hand to get every detail right.",
  plansOnly: "We will read your plans and price them by hand.",
  business: "We price restaurants, offices, shops and buildings by hand, so every detail is right.",
  skipped: "We did not get to read every page of your plans, so we price this one by hand.",
  sizes: "Some sizes do not fit together. We will check them with you.",
  copies: "Many matching rooms are priced by hand, so the price is right for all of them.",
  areas: "With this many rooms, we price it by hand to get every detail right.",
  longBar: "A bar this long is a custom piece, so we price it by hand.",
  bars: "This much bar is custom work, so we price it by hand.",
  barAndMore: "A bar with this much other woodwork is priced by hand, so we get it just right.",
  paneling: "This much wall paneling is priced by hand, so we can get it just right.",
  big: "A project this size gets a price from us by hand.",
  island: "The island or peninsula you asked for does not fit as drawn. We will work it out with you and price it by hand.",
  banquette: "Long benches and banquettes are custom work, so we price them by hand.",
  manyRooms: "With this much built-in work, we price it by hand to get every detail right.",
  tight: "This kitchen is tight. We will work out the best layout with you and price it by hand.",
  twoSinks: "Two sinks are a tight fit here. We will work it out with you and price it by hand.",
} as const;

/** The number behind a walkway check: its value, or the smallest "N in" in its words ("The tightest walkway is 28 in; 42 in is comfortable"). */
function walkwayInches(c: AreaLayout["checks"][number]): number | undefined {
  if (typeof c.value === "number" && isFinite(c.value)) return c.value;
  const found = [...String(c.why || "").matchAll(/(\d+(?:\.\d+)?)\s*in\b/g)].map((m) => Number(m[1]));
  return found.length ? Math.min(...found) : undefined;
}

/** True when a layout says its sizes cannot work: a failed "fit" check, or a walkway under 30 in. */
export function impossibleLayout(layout: AreaLayout): boolean {
  return (layout.checks || []).some((c) => {
    if (c.ok) return false;
    if (c.id === "fit" || c.id === "depth") return true;
    // an island or peninsula that was asked for but left out: never price the job without it
    if (c.id === "island" || c.id === "peninsula") return true;
    if (c.id === "walkway" || c.id === "aisle") {
      const gap = walkwayInches(c);
      return gap !== undefined && gap < HAND_PRICE_WALKWAY_IN;
    }
    return false;
  });
}

/**
 * Jobs too big or too custom for an instant range. Deterministic from the spec
 * (its lines, layouts and computed total); the reason is in customer words.
 * `layouts` are the areas' layouts in spec order (priceCents passes the ones the
 * takeoff used); when missing they are laid out again.
 */
export function handPricedReason(spec: ProjectSpec, lines: Line[], totalDollars: number, layouts?: AreaLayout[]): string | undefined {
  const pages = Number(spec.source?.pages) || 0;
  if (pages > HAND_PRICE_PAGES) return HAND_REASONS.pages;
  const areas = (spec.areas || []).filter(Boolean);
  // "Send my plans as they are": no rooms typed, we read the plans ourselves
  if (!areas.length) return HAND_REASONS.plansOnly;
  // commercial work (bars, banquettes, wainscot, back of house) is priced from the full set
  if (spec.projectType === "business") return HAND_REASONS.business;
  // pages the reader skipped may hold more millwork than we priced
  if ((Number(spec.source?.skipped) || 0) > 0) return HAND_REASONS.skipped;
  // do not price nonsense: sizes that cannot be built as typed or read
  const lays = layouts && layouts.length === areas.length ? layouts : areas.map((a) => layoutArea(a));
  if (lays.some((l) => (l.checks || []).some((c) => !c.ok && (c.id === "island" || c.id === "peninsula")))) return HAND_REASONS.island;
  if (lays.some(impossibleLayout)) return HAND_REASONS.sizes;
  // never price a room without the sink, stove or fridge that was asked for
  const lost = lays.find((l) => l.leftOut?.some((x) => x === "sink" || x === "range" || x === "fridge"));
  if (lost) return lost.kind === "vanity" ? HAND_REASONS.twoSinks : HAND_REASONS.tight;
  if (areas.some((a) => areaCount(a) > HAND_PRICE_COUNT)) return HAND_REASONS.copies;
  if (areas.reduce((s, a) => s + areaCount(a), 0) > HAND_PRICE_AREAS) return HAND_REASONS.areas;
  const bars = areas.filter((a) => a.kind === "bar");
  const barLength = (a: (typeof areas)[number]) => Math.max(0, Number(a.bar?.length) || 0);
  if (bars.length === 1 && areaCount(bars[0]) === 1 && barLength(bars[0]) > HAND_PRICE_BAR_IN) return HAND_REASONS.longBar;
  if (bars.reduce((s, a) => s + barLength(a) * areaCount(a), 0) > HAND_PRICE_BAR_IN) return HAND_REASONS.bars;
  if (bars.length && areas.filter((a) => a.kind !== "kitchen").length - 1 >= HAND_PRICE_BAR_OTHERS) return HAND_REASONS.barAndMore;
  if (bars.length && pages > HAND_PRICE_BAR_SET_PAGES) return HAND_REASONS.business;
  const benchFt = lines.filter((l) => l.key === "bench-lf").reduce((s, l) => s + l.qty, 0);
  if (benchFt > HAND_PRICE_BENCH_FT) return HAND_REASONS.banquette;
  if (areas.filter((a) => a.kind !== "kitchen" && a.kind !== "vanity").reduce((s, a) => s + areaCount(a), 0) >= HAND_PRICE_OTHER_AREAS) return HAND_REASONS.manyRooms;
  const panelSf = lines.filter((l) => l.key === "panel-flat-sf" || l.key === "panel-shaker-sf" || l.key === "panel-fluted-sf").reduce((s, l) => s + l.qty, 0);
  if (panelSf > HAND_PRICE_PANEL_SF) return HAND_REASONS.paneling;
  if (totalDollars > HAND_PRICE_OVER) return HAND_REASONS.big;
  return undefined;
}

/**
 * What the customer sees: a price range per area and in total. Delivery,
 * design, owner extras and the minimum job are spread over the areas in
 * proportion to their price, so the areas add up to the total.
 */
export function customerPrice(spec: ProjectSpec, table: SellTable): CustomerPrice {
  const p = priceCents(spec, table);
  // whole dollars per area, adding up exactly to the total
  const mids = spreadCents(p.total / 100, p.areaCents);
  const range = (mid: number) => ({ low: roundPrice(mid * table.rangeLow), high: roundPrice(mid * table.rangeHigh), mid });
  const total = p.total / 100;
  const t = range(total);
  // the total never shows a low end under the minimum job, and then the rooms add up to what it does show
  const floor = total > 0 ? table.minimum || 0 : 0;
  const shown = { ...t, low: Math.max(t.low, floor), high: Math.max(t.high, floor) };
  const lows = shown.low > t.low ? spreadPrice(shown.low, mids) : undefined;
  const highs = shown.high > t.high ? spreadPrice(shown.high, mids) : undefined;
  const out: CustomerPrice = {
    areas: p.areas.map((a, i) => {
      const r = range(mids[i]);
      const low = lows ? lows[i] : r.low;
      return { areaId: a.id, name: a.name, low, high: Math.max(low, highs ? highs[i] : r.high), mid: r.mid };
    }),
    total: shown,
  };
  const groups = priceGroups(shown, p.groupCents);
  if (groups.length) out.groups = groups;
  // what installation adds, so the customer can choose
  out.install = { included: spec.install !== false, amount: Math.max(0, Math.round(p.installAdds / 100)) };
  // still computed (the owner sees the numbers); screens show "we price this one by hand" instead
  const reason = handPricedReason(spec, p.lines, total, p.layouts);
  if (reason) out.handPriced = { reason };
  return out;
}

/** The total in plain groups: lows that add up to its low, highs that add up to its high. Groups that cost nothing are left out. */
function priceGroups(total: { low: number; high: number }, cents: number[]): NonNullable<CustomerPrice["groups"]> {
  const ids = GROUP_IDS.filter((_, i) => cents[i] > 0);
  const weights = cents.filter((c) => c > 0);
  const lows = spreadPrice(total.low, weights);
  const more = spreadPrice(total.high - total.low, weights);
  // a small group never reads $0: it takes one step from the biggest
  const big = lows.indexOf(Math.max(...lows));
  const step = total.low % 100 === 0 ? 100 : 50;
  lows.forEach((v, i) => {
    if (v > 0 || lows[big] <= step) return;
    lows[i] += step;
    lows[big] -= step;
  });
  return ids.map((id, i) => ({ id, low: lows[i], high: lows[i] + more[i] }));
}

export type PayerRole = "homeowner" | "designer" | "contractor";

/**
 * When the customer pays. `pct` is a whole percent; amounts are whole dollars
 * and the last row takes the rounding.
 */
export function paymentSchedule(role: PayerRole, total: number, install = true): Array<{ label: string; pct: number; amount: number; when: string }> {
  const rows =
    role === "contractor"
      ? [
          { label: "Deposit", pct: 35, when: "To start, net 30" },
          { label: "Progress", pct: 30, when: "When your cabinets are halfway built, net 30" },
          install
            ? { label: "Delivery and install", pct: 30, when: "At delivery and install, net 30" }
            : { label: "Delivery", pct: 30, when: "At delivery, net 30" },
          { label: "Retainage", pct: 5, when: "When the job is complete, net 30" },
        ]
      : [
          { label: "Deposit", pct: 50, when: "To start" },
          { label: "Delivery", pct: 40, when: "When your cabinets are delivered" },
          { label: "Final", pct: 10, when: install ? "When the install is done" : "When every piece is delivered and checked" },
        ];
  const whole = Math.round(Math.max(0, total || 0));
  let used = 0;
  return rows.map((r, i) => {
    const amount = i === rows.length - 1 ? whole - used : Math.round((whole * r.pct) / 100);
    used += amount;
    return { ...r, amount };
  });
}
