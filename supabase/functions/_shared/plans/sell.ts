// Price my plans: customer prices from the sell table (browser-safe, no costs).
//
// The server (engine.ts) turns its private rates into a SellTable: one sell
// price per unit for every (line, finish tier, door style, option) that can
// occur. The browser multiplies the takeoff quantities by those unit prices, so
// the price on screen is exactly the price the server computes. Nothing in
// here knows hours, labor rates, overhead or profit.

import type { Area, AreaLayout, CustomerPrice, KitchenSpec, Line, LineKey, Materials, PriceGroupId, ProjectSpec } from "./types.ts";
import { bringsIt, handover, type Handover } from "./area.ts";
import { areaCount, areaLines, cabinetFeet, deliveryTrips, takeoffDetail } from "./takeoff.ts";
import { resolveMaterials } from "./catalog.ts";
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

// ---------------------------------------------------------------- a bigger kitchen never costs less

/**
 * A few inches more can make a kitchen work better with less in it: on a 9 ft wall the stove gets
 * counter on both sides and the corner cabinet goes, a full size stove takes the place of a small
 * one and some drawers, a pantry takes the place of a base, a wall cabinet and the stone on top.
 * Those are the right layouts, and no customer should pay less for the bigger kitchen, so its price
 * is held at the level of the same kitchen with walls a little shorter, or with one pantry less.
 */
const HOLD_STEP = 6;
/** With more cabinet run than this (inches, each corner once) everything asked for has its best place, and the price only grows. */
const HOLD_RUN: Record<KitchenSpec["shape"], number> = { "one-wall": 168, galley: 288, L: 288, U: 336 };
/** A wall is never looked at shorter than this (the shortest the screens offer), inches. */
const HOLD_MIN = 60;

/** How many steps back to look, over all walls together. `run`: inches of cabinet run. */
function holdBack(k: KitchenSpec, run: number): number {
  const u = k.shape === "U";
  // without wall cabinets each foot adds less, and big appliances take more room: it takes longer to catch up
  const big = (k.appliances?.rangeWidth || 30) > 30 || (k.appliances?.fridgeWidth || 36) > 36;
  const most = (k.shape === "galley" ? 6 : 4) + (k.uppers ? 0 : 1) + (big ? (u ? 3 : 2) : 0);
  // it fades out one step at a time, so no size forgets what the one before it still saw
  const fade = (past: number, full: number) => (past < 0 ? full : Math.max(0, full - 1 - Math.floor(past / HOLD_STEP)));
  // a U with a short leg gives up a corner cabinet for a sink or a stove, and takes longer to win it back
  const shortLeg = u ? fade(Math.min(...k.walls.slice(0, 3)) - 96, 3) : 0;
  return fade(run - HOLD_RUN[k.shape] - 1, most + shortLeg);
}

const wallsOf = (k: KitchenSpec) => (k.walls || []).slice(0, k.shape === "one-wall" ? 1 : k.shape === "U" ? 3 : 2);
const pantries = (k: KitchenSpec) => Array.from({ length: Math.max(0, Math.min(4, Math.round(Number(k.tallUnits) || 0))) + 1 }, (_, t) => t);

/** A kitchen with walls in whole steps, and every mix of the same one with shorter walls or fewer pantries. */
function stepsBack(k: KitchenSpec): KitchenSpec[] {
  const walls = wallsOf(k);
  const run = walls.reduce((t, w) => t + w, 0) - 24 * (k.shape === "L" ? 1 : k.shape === "U" ? 2 : 0);
  let mixes: Array<{ walls: number[]; left: number }> = [{ walls: [], left: holdBack({ ...k, walls }, run) }];
  for (const w of walls)
    mixes = mixes.flatMap((m) =>
      Array.from({ length: m.left + 1 }, (_, i) => ({ walls: [...m.walls, w - i * HOLD_STEP], left: m.left - i })).filter((x, i) => i === 0 || x.walls[x.walls.length - 1] >= HOLD_MIN),
    );
  return pantries(k).flatMap((tallUnits) => mixes.map((m) => ({ ...k, walls: m.walls, tallUnits })));
}

/** Between two steps: every mix of the sizes from this one down to the step under it where the cabinets change. */
function inchesBack(k: KitchenSpec): KitchenSpec[] {
  let mixes: number[][] = [[]];
  for (const w of wallsOf(k)) {
    // this size, the last 3 in size and the inch under that: between those only fillers grow
    const fit = Math.floor(w / 3) * 3;
    const down = [w, fit, fit - 1].filter((x, i) => i === 0 || (x < w && x > Math.floor(w / HOLD_STEP) * HOLD_STEP));
    mixes = mixes.flatMap((m) => down.map((x) => [...m, x]));
  }
  const all = pantries(k);
  return all.flatMap((tallUnits) => (tallUnits === all.length - 1 ? mixes : mixes.slice(0, 1)).map((walls) => ({ ...k, walls, tallUnits })));
}

/** What a kitchen's own lines cost, cents: installation apart, and its feet of cabinets for delivery. */
interface Level {
  cents: number;
  install: number;
  feet: number;
}

function levelFrom(lines: Line[], table: SellTable): Level {
  const v: Level = { cents: 0, install: 0, feet: cabinetFeet(lines) };
  for (const l of lines) v[l.key === "install-lf" ? "install" : "cents"] += lineSellCents(l, table);
  return v;
}

/** Layouts of the smaller kitchens: the same few come back with every choice of color. Null when we would not put a price on it. */
const SMALLER = new Map<string, AreaLayout | null>();

function smallerLayout(area: Area, k: KitchenSpec): AreaLayout | null {
  const key = JSON.stringify(k);
  let v = SMALLER.get(key);
  if (v === undefined) {
    const layout = layoutArea({ ...area, kitchen: k });
    v = impossibleLayout(layout) || missingMain(layout) ? null : layout;
    if (SMALLER.size >= 3000) SMALLER.delete(SMALLER.keys().next().value as string);
    SMALLER.set(key, v);
  }
  return v;
}

/**
 * What holds a kitchen at the level of its neighbors, cents (usually 0): never under the same kitchen a
 * step smaller, and between two steps never over the next one. Cabinets come in steps of 3 in, so a 93 in
 * wall can hold more than a 96 in one; then this is a little less than nothing. `restFeet`: cabinets in
 * the other rooms.
 */
function heldCents(spec: Pick<ProjectSpec, "materials" | "install" | "pickup" | "far">, area: Area, own: Level, restFeet: number, table: SellTable): { cents: number; install: number } {
  const none = { cents: 0, install: 0 };
  let k = area.kitchen;
  // a kitchen that follows a plan, or a cabinet list read from one, is priced as it is
  if (area.kind !== "kitchen" || !k || k.cabinets?.some((c) => c && c.width > 0)) return none;
  const m = resolveMaterials(spec, area);
  const van = bringsIt(spec);
  const at = (l: Level) => l.cents + (!van ? 0 : lineSellCents({ key: "delivery-ea", tier: "", door: m.door, qty: deliveryTrips(restFeet + l.feet) }, table));
  const linesOf = (x: KitchenSpec, layout: AreaLayout) => areaLines({ materials: m }, { ...area, kitchen: x, materials: m }, layout);
  if (k.drawn) {
    // "Move things around" with nothing moved is still our own plan for these sizes, and costs the same
    const { drawn: _drawn, ...plain } = k;
    const words = (x: KitchenSpec) => {
      const layout = smallerLayout(area, x);
      return layout && JSON.stringify(linesOf(x, layout).map((l) => [unitKey(l), l.qty]).sort());
    };
    if (words(plain) !== words(k)) return none;
    k = plain;
  }
  /** The most any of these kitchens costs. Null when we would put a price on none of them. */
  const most = (all: KitchenSpec[], enough?: { cents: number; install: number } | null): { cents: number; install: number } | null => {
    let out: { cents: number; install: number } | null = null;
    for (const s of all) {
      if (out && enough && out.cents >= enough.cents && out.install >= enough.install) break;
      const layout = smallerLayout(area, s);
      if (!layout) continue;
      const l = levelFrom(linesOf(s, layout), table);
      out = { cents: Math.max(out?.cents ?? 0, at(l)), install: Math.max(out?.install ?? 0, l.install) };
    }
    return out;
  };
  const to = (round: (v: number) => number): KitchenSpec => ({ ...k!, walls: wallsOf(k!).map((w) => round(w / HOLD_STEP) * HOLD_STEP) });
  const mine = { cents: at(own), install: own.install };
  const under = most(stepsBack(to(Math.floor)));
  const between = wallsOf(k).some((w) => w % HOLD_STEP);
  const over = between ? most(stepsBack(to(Math.ceil))) : null;
  const open = (key: "cents" | "install") => Math.max(mine[key], under?.[key] ?? 0) < (over?.[key] ?? Infinity);
  const near = between && (open("cents") || open("install")) ? most(inchesBack(k), over) : null;
  const more = (key: "cents" | "install") => Math.max(under?.[key] ?? 0, Math.min(Math.max(mine[key], near?.[key] ?? 0), over?.[key] ?? Infinity)) - mine[key];
  return { cents: more("cents"), install: more("install") };
}

/** The pieces of a customer price in whole cents (shared with the server's cost report). */
export function priceCents(spec: ProjectSpec, table: SellTable) {
  // one takeoff with installation, so the price can say what installation adds either way
  const detail = takeoffDetail({ ...spec, install: true, pickup: false });
  const how = handover(spec);
  const included = how === "install";
  const layouts = detail.layouts;
  const lines = included ? detail.lines : detail.lines.filter((l) => l.key !== "install-lf" && !(l.key === "delivery-ea" && !bringsIt(spec)));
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
  // a bigger kitchen never costs less than the same one a little smaller
  const own = areas.map((a) => levelFrom(detail.lines.filter((l) => l.areaId === a.id), table));
  const allFeet = own.reduce((t, l) => t + l.feet, 0);
  const held = areas.map((a, i) => (impossibleLayout(layouts[i]) || missingMain(layouts[i]) ? { cents: 0, install: 0 } : heldCents(spec, a, own[i], allFeet - own[i].feet, table)));
  let heldAdded = 0;
  held.forEach((h, i) => {
    const more = h.cents + (included ? h.install : 0);
    areaCents[i] += more;
    heldAdded += more;
    groupCents[GROUP_IDS.indexOf("cabinets")] += h.cents;
    if (!included) return;
    installCents += h.install;
    groupCents[GROUP_IDS.indexOf("install")] += h.install;
  });
  // installation priced whether or not it is chosen, with the smallest install applied
  const installRaw = included ? installCents : detail.lines.filter((l) => l.key === "install-lf").reduce((s, l) => s + lineSellCents(l, table), 0) + held.reduce((t, h) => t + h.install, 0);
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
    heldAdded,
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

/** True when a room has no space for the sink, stove or fridge that was asked for. */
function missingMain(layout: AreaLayout): boolean {
  return !!layout.leftOut?.some((x) => x === "sink" || x === "range" || x === "fridge");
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
  const lost = lays.find(missingMain);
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
 * and the last row takes the rounding. `how` they get it; true and false mean installed and delivered.
 */
export function paymentSchedule(role: PayerRole, total: number, how: Handover | boolean = "install"): Array<{ label: string; pct: number; amount: number; when: string }> {
  const install = how === true || how === "install";
  const pickup = how === "pickup";
  const rows =
    role === "contractor"
      ? [
          { label: "Deposit", pct: 35, when: "To start, net 30" },
          { label: "Progress", pct: 30, when: "When your cabinets are halfway built, net 30" },
          install
            ? { label: "Delivery and install", pct: 30, when: "At delivery and install, net 30" }
            : pickup
              ? { label: "Pick up", pct: 30, when: "When you pick them up, net 30" }
              : { label: "Delivery", pct: 30, when: "At delivery, net 30" },
          { label: "Retainage", pct: 5, when: "When the job is complete, net 30" },
        ]
      : [
          { label: "Deposit", pct: 50, when: "To start" },
          pickup ? { label: "Ready", pct: 40, when: "When your cabinets are ready" } : { label: "Delivery", pct: 40, when: "When your cabinets are delivered" },
          { label: "Final", pct: 10, when: install ? "When the install is done" : pickup ? "When you pick them up and check every piece" : "When every piece is delivered and checked" },
        ];
  const whole = Math.round(Math.max(0, total || 0));
  let used = 0;
  return rows.map((r, i) => {
    const amount = i === rows.length - 1 ? whole - used : Math.round((whole * r.pct) / 100);
    used += amount;
    return { ...r, amount };
  });
}
