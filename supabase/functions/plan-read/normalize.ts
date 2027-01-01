// Price my plans: turns whatever the plan reader model returned into data that
// matches types.ts exactly. Pure TypeScript with no Deno or browser APIs: the
// plan-read function and the browser (src/lib/plans/readPlans.ts) both use it.
//
// Rules: every size is clamped to a sane range, missing fields get defaults,
// and anything we had to change or guess lowers the confidence and adds a
// plain "Please check ..." line for the customer.

import type {
  Area,
  AreaKind,
  BarSpec,
  BuiltinSpec,
  CabinetCode,
  ClosetSpec,
  DrawnWall,
  KitchenShape,
  KitchenSpec,
  PanelingSpec,
  PlanPage,
  PlanRead,
  SourceBox,
  VanitySpec,
} from "../_shared/plans/types.ts";
import { GUESSED_CODE_CONFIDENCE, inchWords, parseCabinetCode } from "../_shared/plans/codes.ts";
import { cleanDrawn, usesDrawn, withDrawn } from "../_shared/plans/drawn.ts";
import { arrange, follow, SAYS } from "./arrange.ts";
import { bool, num, obj, oneOf, type Raw, str } from "./values.ts";

export { num, parseFeetInches } from "./values.ts";

export const AREA_KINDS: AreaKind[] = ["kitchen", "vanity", "closet", "paneling", "builtin", "bar"];
export const PAGE_KINDS: PlanPage["kind"][] = ["floor-plan", "cabinet-plan", "elevation", "schedule", "detail", "cover", "other"];
const SHAPES: KitchenShape[] = ["one-wall", "L", "U", "galley"];
const CODE_KINDS: CabinetCode["kind"][] = ["base", "wall", "tall", "vanity", "filler", "panel", "appliance", "other"];
const BUILTIN_TYPES: BuiltinSpec["type"][] = ["bookcase", "media", "bench", "desk", "pantry", "mudroom"];

/** Confidence under this shows the customer a "Please check" line. */
export const CHECK_BELOW = 0.7;

/** A source box bigger than this share of the page (about 60% of a sheet's drawing area once the title block and margins are out) is a whole drawing view, not the cabinets. */
export const BIG_BOX = 0.5;

/** Coded base + tall width over the width the walls leave for cabinets: outside this band the cabinet list and the run lengths disagree. */
export const CODE_RATIO: [number, number] = [0.8, 1.25];

/** Customer words for the checks the normalizer adds itself. */
export const CHECKS = {
  codes: "Please check the cabinet sizes. The cabinets listed on the plan do not add up to the wall lengths.",
  scale: "No sizes were printed, so we measured the drawing.",
  guess: "We could not find printed sizes for this one.",
  twoSizes: "The drawings show two different sizes.",
  noUppers: "Please check the wall cabinets. Your plan does not show any. If you want them, tap Check sizes and turn them on.",
};

/** The check line for a piece built more than once ("TYP.", "(8) units", a unit schedule). */
export const countCheck = (n: number) => `We counted ${n} of these on the plans. Please check the number.`;
const COUNT_LINE = /\s*We counted \d+ of these on the plans\. Please check the number\./g;

/** The check line for a kitchen that may be another kitchen seen again (an elevation with its own name, or a second "Kitchen"). */
export const lookalikeCheck = (name: string) => `This may be the same kitchen as "${name}". If so, please remove one.`;
const LOOKALIKE_LINE = /\s*This may be the same kitchen as ".*?"\. If so, please remove one\./g;

/** Range and fridge widths the reader snaps to (the same lists as layout.ts RANGE_WIDTHS and FRIDGE_WIDTHS). */
export const RANGE_WIDTHS = [24, 30, 36, 48];
export const FRIDGE_WIDTHS = [24, 30, 36, 42, 48];

/** Most copies of one piece (a hotel's typical bath, a building's typical unit kitchen). */
export const MAX_COUNT = 500;

/**
 * Same-name kitchens are one kitchen only when their total cabinet run agrees within this share.
 * Two plan views of one kitchen show the same runs, so they must agree closer (SAME_PLAN_KITCHEN).
 */
export const SAME_KITCHEN = 0.25;
export const SAME_PLAN_KITCHEN = 0.1;
/** An elevation-only kitchen is a plan kitchen's wall seen again when each of its runs matches one of that kitchen's runs within this share. */
export const SAME_WALL = 0.1;

export type ProjectType = "home" | "business";

const DEFAULT_NAMES: Record<AreaKind, string> = {
  kitchen: "Kitchen",
  vanity: "Bathroom vanity",
  closet: "Closet",
  paneling: "Wall paneling",
  builtin: "Built-in",
  bar: "Bar",
};

const round = (v: number, step = 0.125) => Math.round(v / step) * step;

/** Tracks what had to be fixed so confidence and the check line stay honest. */
class Fixes {
  items: string[] = [];
  /** Whole sentences about what stands where (arrange.ts). */
  says: string[] = [];
  add(what: string) {
    if (!this.items.includes(what)) this.items.push(what);
  }
  say(line: string) {
    if (!this.says.includes(line)) this.says.push(line);
  }
}

/** A size clamped to [lo, hi]. Out of range or missing uses `dflt` and records `label` as needing a check. */
function size(v: unknown, lo: number, hi: number, dflt: number, label: string, fixes: Fixes, optional = false): number {
  const n = num(v);
  if (n === undefined || n <= 0) {
    if (!optional) fixes.add(label);
    return dflt;
  }
  if (n < lo || n > hi) {
    fixes.add(label);
    return round(Math.min(hi, Math.max(lo, n)));
  }
  return round(n);
}

/** Nearest of `options`; a tie goes to the bigger one (as layout.ts snapWidth does, so a 33 in fridge is 36). `dflt` when missing or not above 0. */
export function snap(v: unknown, options: number[], dflt: number): number {
  const n = num(v);
  if (n === undefined || !(n > 0)) return dflt;
  let best = options[0];
  for (const o of options) {
    const d = Math.abs(o - n);
    const bd = Math.abs(best - n);
    if (d < bd - 1e-9 || (Math.abs(d - bd) <= 1e-9 && o > best)) best = o;
  }
  return best;
}

// ---------------------------------------------------------------- boxes

/** [ymin, xmin, ymax, xmax] on 0..1000; accepts 0..1 fractions too. Returns undefined for junk or empty boxes. */
export function normBox(v: unknown): [number, number, number, number] | undefined {
  if (!Array.isArray(v) || v.length !== 4) return undefined;
  const b = v.map((x) => num(x));
  if (b.some((x) => x === undefined)) return undefined;
  let n = b as number[];
  if (n.every((x) => x >= 0 && x <= 1) && n.some((x) => x > 0)) n = n.map((x) => x * 1000);
  n = n.map((x) => Math.round(Math.min(1000, Math.max(0, x))));
  const [y0, x0, y1, x1] = n;
  const box: [number, number, number, number] = [Math.min(y0, y1), Math.min(x0, x1), Math.max(y0, y1), Math.max(x0, x1)];
  if (box[2] - box[0] < 2 || box[3] - box[1] < 2) return undefined;
  return box;
}

type Box = [number, number, number, number];

/** Share of the page (0..1) a 0..1000 box covers. */
export function boxShare(b: Box): number {
  return ((b[2] - b[0]) * (b[3] - b[1])) / 1_000_000;
}

/** The smallest box around all of `boxes`, padded a little so the highlight does not cut the drawn lines. */
function unionBox(boxes: Box[], pad = 8): Box {
  const c = (v: number) => Math.round(Math.min(1000, Math.max(0, v)));
  return [
    c(Math.min(...boxes.map((b) => b[0])) - pad),
    c(Math.min(...boxes.map((b) => b[1])) - pad),
    c(Math.max(...boxes.map((b) => b[2])) + pad),
    c(Math.max(...boxes.map((b) => b[3])) + pad),
  ];
}

/**
 * The highlight box for one drawing. Models like to box the whole drawing view; when the box
 * covers more than BIG_BOX of the page and the model also gave tight boxes per cabinet run
 * (`runs`), the box shrinks to those runs. Otherwise the box is kept as given.
 */
export function fitBox(box: Box | undefined, runs: unknown): Box | undefined {
  const parts = (Array.isArray(runs) ? runs : []).map((r) => normBox(r)).filter((b): b is Box => !!b && boxShare(b) < 0.9);
  if (!box) return parts.length ? unionBox(parts) : undefined;
  if (!parts.length || boxShare(box) <= BIG_BOX) return box;
  const tight = unionBox(parts);
  return boxShare(tight) < boxShare(box) * 0.8 ? tight : box;
}

function sources(v: unknown, pages: Set<number>): SourceBox[] {
  if (!Array.isArray(v)) return [];
  const out: SourceBox[] = [];
  for (const s of v) {
    const o = obj(s);
    if (!o) continue;
    const page = num(o.page);
    const box = fitBox(normBox(o.box), o.runs);
    if (page === undefined || !box || !pages.has(Math.round(page))) continue;
    const p = Math.round(page);
    if (out.some((x) => x.page === p && x.box.every((c, i) => Math.abs(c - box[i]) < 5))) continue;
    out.push({ page: p, box });
  }
  return out.slice(0, 12);
}

// ---------------------------------------------------------------- specs

const SHAPE_WALLS: Record<KitchenShape, number> = { "one-wall": 1, L: 2, U: 3, galley: 2 };

export function normKitchen(v: unknown, fixes: Fixes): KitchenSpec {
  const given = obj(v) || {};
  // what stands where decides which wall is which, and how long it is
  const said = (line: string) => fixes.say(line);
  const plan = Array.isArray(given.sides) ? arrange(given, said) : undefined;
  if (Array.isArray(given.sides) && !plan) fixes.say(SAYS.unread);
  const o: Raw = plan ? { ...given, shape: plan.shape, walls: plan.walls } : given;
  let shape = oneOf(o.shape, SHAPES, "L");
  if (typeof o.shape === "string" && /^u/i.test(o.shape)) shape = "U";
  if (typeof o.shape === "string" && /^l/i.test(o.shape)) shape = "L";
  let walls = (Array.isArray(o.walls) ? o.walls : []).map((w) => num(w)).filter((w): w is number => w !== undefined && w > 0);
  if (!walls.length) {
    fixes.add("the cabinet lengths");
    walls = shape === "U" ? [96, 144, 96] : shape === "L" ? [144, 108] : shape === "galley" ? [144, 144] : [144];
  }
  // Fit the shape to the number of runs read.
  if (walls.length > SHAPE_WALLS[shape]) {
    if (walls.length >= 3) shape = "U";
    else if (shape === "one-wall") shape = "L";
  }
  if (walls.length < SHAPE_WALLS[shape]) {
    shape = walls.length === 1 ? "one-wall" : walls.length === 2 ? (shape === "galley" ? "galley" : "L") : shape;
  }
  walls = walls.slice(0, SHAPE_WALLS[shape]).map((w) => size(w, 24, 480, 120, "the cabinet lengths", fixes));
  const appl = obj(o.appliances) || {};
  const k: KitchenSpec = {
    shape,
    walls,
    uppers: bool(o.uppers, true),
    upperHeight: snap(o.upperHeight, [30, 36, 42], 36),
    ceiling: size(o.ceiling, 84, 168, 96, "the ceiling height", fixes, true),
    tallUnits: Math.round(Math.min(8, Math.max(0, num(o.tallUnits) ?? 0))),
    appliances: {
      sink: bool(appl.sink, true),
      dishwasher: bool(appl.dishwasher, true),
      range: bool(appl.range, true),
      fridge: bool(appl.fridge, true),
      hood: bool(appl.hood, true),
    },
  };
  if (k.appliances.range) k.appliances.rangeWidth = snap(appl.rangeWidth, RANGE_WIDTHS, 30);
  if (k.appliances.fridge) k.appliances.fridgeWidth = snap(appl.fridgeWidth, FRIDGE_WIDTHS, 36);
  const isl = obj(o.island);
  const islLen = isl ? num(isl.length) : undefined;
  if (isl && islLen !== undefined && islLen > 0) {
    k.island = {
      length: size(isl.length, 24, 300, 96, "the island length", fixes),
      depth: size(isl.depth, 18, 84, 36, "the island depth", fixes),
      seats: bool(isl.seats, false),
    };
  }
  const pen = normPeninsula(o.peninsula, k, fixes, typeof o.shape === "string" ? o.shape : "");
  if (pen) k.peninsula = pen;
  const cabs = normCabinets(o.cabinets);
  if (cabs.length) k.cabinets = cabs;
  if (plan) return follow(k, plan, said);
  // an already normalized kitchen (the browser reads the function's answer again)
  const w = obj(o.window);
  const wide = w && num(w.width);
  if (wide && wide > 0) k.window = { wall: Math.min(walls.length - 1, Math.max(0, Math.round(num(w.wall) ?? 0))), width: wide };
  const drawn = cleanDrawn(o.drawn, k);
  return drawn ? withDrawn(k, drawn) : k;
}

/**
 * A peninsula (a counter leg attached at one end, free at the other). Types allow it on
 * one-wall and L kitchens only. When the model also drew it as a U leg (old habit), that leg
 * is dropped and the kitchen becomes an L whose first run is the one the peninsula leaves from.
 */
function normPeninsula(v: unknown, k: KitchenSpec, fixes: Fixes, said: string): KitchenSpec["peninsula"] | undefined {
  const p = obj(v);
  const len = p ? num(p.length) : undefined;
  if (!p || len === undefined || len <= 0) return undefined;
  const pen = {
    length: size(p.length, 24, 180, 72, "the peninsula length", fixes),
    depth: size(p.depth, 18, 72, 36, "the peninsula depth", fixes, true),
    seats: bool(p.seats, false),
  };
  const tol = Math.max(6, pen.length * 0.15);
  // A leg is measured to the other run's back wall, so it can be the peninsula plus a cabinet depth.
  const isPen = (leg: number) => Math.abs(leg - pen.length) <= tol || Math.abs(leg - 24 - pen.length) <= tol;
  if (k.shape === "L" && /^one/i.test(said.trim()) && isPen(k.walls[1])) {
    // "one-wall" with the peninsula also listed as a second run.
    k.shape = "one-wall";
    k.walls = [k.walls[0]];
  } else if (k.shape === "U") {
    const [a, mid, b] = k.walls;
    if (isPen(b)) {
      k.shape = "L";
      k.walls = [mid, a];
    } else if (isPen(a)) {
      k.shape = "L";
      k.walls = [mid, b];
    } else {
      fixes.add("the peninsula");
      return undefined;
    }
  } else if (k.shape === "galley") {
    fixes.add("the peninsula");
    return undefined;
  }
  return pen;
}

/** Width/height/depth from a code like W3036, B24, TP302494.8, SB36, B#24, P/24. Used when the model left them out. */
function sizesFromCode(code: string): { width?: number; height?: number; depth?: number } {
  const m = code.toUpperCase().match(/^[A-Z]+[^A-Z0-9]{0,2}(\d+(?:\.\d+)?)/);
  if (!m) return {};
  const d = m[1].split(".")[0];
  const tail = m[1].slice(d.length);
  if (d.length <= 2) return { width: Number(d) };
  if (d.length === 4) return { width: Number(d.slice(0, 2)), height: Number(d.slice(2)) };
  if (d.length >= 6) return { width: Number(d.slice(0, 2)), depth: Number(d.slice(2, 4)), height: Number(d.slice(4) + tail) };
  return {};
}

/** What a code codes.ts can not read most likely is, by its first letter (B#24, W#3036, U#18, P/24, VAN#30). */
const PREFIX_KINDS: Array<{ re: RegExp; kind: CabinetCode["kind"]; name: string }> = [
  { re: /^B/, kind: "base", name: "Base cabinet" },
  { re: /^W/, kind: "wall", name: "Wall cabinet" },
  { re: /^[TUP]/, kind: "tall", name: "Tall cabinet" },
  { re: /^V/, kind: "vanity", name: "Vanity" },
];

/** The kind and plain words for a code codes.ts could not read: the model's own kind when it gave one, else the first letter, else "other". */
export function guessKind(code: string, said?: unknown, height?: number): { kind: CabinetCode["kind"]; name: string } {
  const given = oneOf(said, CODE_KINDS, "other");
  const byPrefix = PREFIX_KINDS.find((p) => p.re.test(code));
  let out: { kind: CabinetCode["kind"]; name: string };
  if (given !== "other") out = { kind: given, name: byPrefix?.kind === given ? byPrefix.name : "Cabinet" };
  else if (byPrefix) out = { kind: byPrefix.kind, name: byPrefix.name };
  else out = { kind: "other", name: "Cabinet" };
  // A wall code taller than 60 in is a tall unit (codes.ts does the same for the codes it knows).
  if (out.kind === "wall" && height !== undefined && height >= 60) out = { kind: "tall", name: "Tall cabinet" };
  return out;
}

/**
 * VF3, VF6, VF330, (2) VF3-1/2: a vanity filler strip, read as the F code it is. codes.ts reads
 * VF6 as a 6 in vanity (and VF3 not at all), so VF codes narrower than a vanity (under 12 in) are
 * read here first. Wider ones (VF30) and long digit runs are left to codes.ts.
 */
export function vanityFiller(raw: string): CabinetCode | null {
  const m = raw
    .toUpperCase()
    .replace(/\s+/g, " ")
    .trim()
    .match(/^(\(?\d{1,2}\)?\s*(?:X|PCS?|EA)?\s*[-@]?\s+)?VF(?=[\s."\d-])[\s."-]*(.*)$/);
  if (!m || !m[2] || /^\d{4,}$/.test(m[2])) return null;
  const f = parseCabinetCode(`${m[1] || ""}F${m[2]}`);
  if (!f || f.kind !== "filler" || !(f.width > 0 && f.width < 12)) return null;
  return { ...f, code: `V${f.code}` };
}

/**
 * Cabinet codes as printed ("B24", "W3036", "TP302494.8", "F3-1/2\"32", "DW"), one entry per
 * cabinet, or objects { code, kind, width, qty }. Parsed with codes.ts; identical codes are
 * aggregated into qty. codes.ts reads most codes, unknown ones by their first letter. One it can
 * not read at all is read here the same way (B base, W wall, T/U/P tall, V vanity, the model's own
 * kind first) with the width from its digits and low confidence; a code with no width is dropped.
 */
export function normCabinets(v: unknown): CabinetCode[] {
  if (!Array.isArray(v)) return [];
  const out: CabinetCode[] = [];
  for (const c of v.slice(0, 300)) {
    const o = obj(c);
    const printed = typeof c === "string" ? c : o ? String(o.code ?? "") : "";
    const raw = printed.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 40);
    if (!raw) continue;
    let cab: CabinetCode | null = null;
    try {
      cab = vanityFiller(raw) ?? parseCabinetCode(raw);
    } catch {
      cab = null;
    }
    if (!cab) {
      const code = raw.toUpperCase().replace(/\s+/g, "");
      const guess = sizesFromCode(code);
      const width = (o && num(o.width)) ?? guess.width;
      if (width === undefined || width <= 0 || width > 120) continue;
      const hRaw = (o && num(o.height)) ?? guess.height;
      const dRaw = (o && num(o.depth)) ?? guess.depth;
      const h = hRaw !== undefined && hRaw > 0 && hRaw <= 120 ? round(hRaw) : undefined;
      const d = dRaw !== undefined && dRaw > 0 && dRaw <= 48 ? round(dRaw) : undefined;
      const { kind, name } = guessKind(code, o?.kind, h);
      const w = round(width);
      cab = { code, kind, width: w, qty: 1, label: `${name}, ${inchWords(w)} in`, confidence: GUESSED_CODE_CONFIDENCE };
      if (h !== undefined) cab.height = h;
      if (d !== undefined) cab.depth = d;
    }
    if (!(cab.width >= 0 && cab.width <= 120)) continue;
    const qty = Math.round(Math.min(50, Math.max(1, (o && num(o.qty)) ?? cab.qty ?? 1)));
    const same = out.find((x) => x.code === cab!.code);
    if (same) same.qty = Math.min(99, same.qty + qty);
    else out.push({ ...cab, qty });
  }
  return out.slice(0, 200);
}

const FLOAT_CUE = /wall[\s-]*(hung|mount(ed)?)|float|\bw\.?\s?h\.?(?![a-z])|no toe[\s-]*kick|without (a )?toe[\s-]*kick|\bgap\b|space (under|below)|open (wall|space) (under|below)|above (the )?floor|off the floor|short of the floor|between (the )?(box|vanity|cabinet) and (the )?floor|clear(ance)? (under|below)|\bshelf\b|\bconsole\b|bracket|cleat/i;
const STAND_CUE = /toe[\s-]*kick|\blegs?\b|\bfeet\b|(on|to|reach(es)?|touch(es)?|down to) (the )?floor( line)?|floor[\s-]*(standing|mounted|to the)|plinth|furniture base/i;

/**
 * Floating or standing. Models call floating vanities standing, so the answer follows the cue the
 * model wrote (mountCue) and the notes: "floating" only on a floating cue (gap under the box, no toe
 * kick, wall hung, floating, WH, a shelf or console), "standing" on a floor cue or no cue at all.
 * When mountCue is missing (an already normalized area, or an old answer) the given mount stands.
 */
export function vanityMount(mount: unknown, cue: unknown, hint = ""): VanitySpec["mount"] {
  const said = typeof mount === "string" && /^(floating|standing)$/i.test(mount.trim()) ? (mount.trim().toLowerCase() as VanitySpec["mount"]) : undefined;
  if (typeof cue !== "string") return said || "floating";
  const floats = (t: string) => FLOAT_CUE.test(t);
  const stands = (t: string) => STAND_CUE.test(t.replace(/(no|without (a )?)\s*toe[\s-]*kick/gi, ""));
  const f = floats(cue);
  const st = stands(cue);
  if (f && !st) return "floating";
  if (st && !f) return "standing";
  if (f && st) return said || "standing";
  // The cue says nothing either way: only a floating word in the name or notes makes it floating.
  return floats(hint) && !stands(hint) ? "floating" : "standing";
}

export function normVanity(v: unknown, fixes: Fixes, hint = ""): VanitySpec {
  const o = obj(v) || {};
  const out: VanitySpec = {
    width: size(o.width, 12, 144, 36, "the vanity width", fixes),
    depth: size(o.depth, 12, 30, 21, "the vanity depth", fixes, true),
    sinks: (num(o.sinks) ?? 1) >= 2 ? 2 : 1,
    mount: vanityMount(o.mount, o.mountCue, hint),
  };
  const h = num(o.height);
  if (h !== undefined && h >= 6 && h <= 40) out.height = round(h);
  return out;
}

export function normCloset(v: unknown, fixes: Fixes): ClosetSpec {
  const o = obj(v) || {};
  let walls = (Array.isArray(o.walls) ? o.walls : []).map((w) => num(w)).filter((w): w is number => w !== undefined && w > 0);
  if (!walls.length) {
    fixes.add("the closet length");
    walls = [72];
  }
  const type = oneOf(o.type, ["reach-in", "walk-in"] as const, walls.length > 1 ? "walk-in" : "reach-in");
  walls = walls.slice(0, type === "reach-in" ? 1 : 3).map((w) => size(w, 18, 360, 72, "the closet length", fixes));
  return {
    type,
    walls,
    height: size(o.height, 48, 120, 84, "the closet height", fixes, true),
    doors: bool(o.doors, false),
  };
}

export function normPaneling(v: unknown, fixes: Fixes): PanelingSpec {
  const o = obj(v) || {};
  return {
    length: size(o.length, 12, 2400, 120, "the paneling length", fixes),
    height: size(o.height, 12, 240, 96, "the paneling height", fixes),
    style: oneOf(o.style, ["flat", "shaker", "fluted"] as const, "flat"),
  };
}

export function normBuiltin(v: unknown, fixes: Fixes): BuiltinSpec {
  const o = obj(v) || {};
  const type = oneOf(o.type, BUILTIN_TYPES, "bookcase");
  const dh = type === "bench" ? 18 : type === "desk" ? 30 : 90;
  const dd = type === "bench" ? 18 : type === "desk" || type === "pantry" ? 24 : 14;
  return {
    type,
    length: size(o.length, 12, 720, 96, "the built-in length", fixes),
    height: size(o.height, 12, 144, dh, "the built-in height", fixes, true),
    depth: size(o.depth, 6, 36, dd, "the built-in depth", fixes, true),
  };
}

export function normBar(v: unknown, fixes: Fixes): BarSpec {
  const o = obj(v) || {};
  return {
    length: size(o.length, 36, 720, 96, "the bar length", fixes),
    backBar: bool(o.backBar, false),
    seats: bool(o.seats, true),
  };
}

// ---------------------------------------------------------------- areas

/** "(8) units", "(8) TYP.", "TYP. OF 4 UNITS", "typical 8 units", "8 identical baths", "8 units typ", "(8 units)", "x8 units". A bare "TYP." (a typical dimension) is not a count. */
const COUNT_RES = [
  /\((\d{1,3})\)\s*(?:typ(?:ical|\.)?(?![a-z])|units?\b|apartments?\b|apts?\b)/i,
  /\btyp(?:ical|\.)?\s*(?:of|at|in|for|x)?\s*\(?(\d{1,3})\)?\s*(?:units?|apartments?|apts?|places|locations|rooms|baths|bathrooms|restrooms|floors)\b/i,
  /\b(\d{1,3})\s*(?:identical|typical|typ\.?)\s*(?:units?|apartments?|apts?|kitchens?|baths?|bathrooms?|restrooms?|rooms?)\b/i,
  /\b(\d{1,3})\s*(?:units?|apartments?|apts?)\s*(?:typ(?:ical|\.)?(?![a-z])|total\b|in all\b)/i,
  /\(\s*(\d{1,3})\s*(?:units?|apartments?|apts?)\s*\)/i,
  /\bx\s?(\d{1,3})\s*(?:units?|apartments?|apts?)\b/i,
];

/** A count written in words next to a piece (2 or more), or undefined. */
export function countInText(t: string): number | undefined {
  for (const re of COUNT_RES) {
    const m = t.match(re);
    const n = m ? Number(m[1]) : NaN;
    if (n >= 2) return Math.min(MAX_COUNT, n);
  }
  return undefined;
}

/**
 * How many copies of a piece are built (typical unit kitchens, "(8) units", a unit schedule).
 * The model's count when it is 2 or more; else a count written in the name; else, only for an
 * answer without a count, one written in the notes; else 1.
 */
export function readCount(said: unknown, name: string, notes: string): number {
  const n = num(said);
  if (n !== undefined && n >= 2) return Math.min(MAX_COUNT, Math.round(n));
  const inName = countInText(name);
  if (inName) return inName;
  if (n === undefined) return countInText(notes) ?? 1;
  return 1;
}

/** The check line with the count line for `count` (an old count line is replaced). */
export function withCount(check: string | undefined, count: number): string | undefined {
  const c = (check || "").replace(COUNT_LINE, "").trim();
  if (count > 1) return addCheck(c, countCheck(count));
  return c || undefined;
}

/** One area from the model. Returns undefined for junk. */
export function normArea(v: unknown, pages: Set<number>): Area | undefined {
  const o = obj(v);
  if (!o) return undefined;
  const kind = oneOf(o.kind, AREA_KINDS, "builtin");
  if (typeof o.kind !== "string" || !AREA_KINDS.includes(o.kind.trim().toLowerCase() as AreaKind)) return undefined;
  const fixes = new Fixes();
  const area: Area = { id: "", kind, name: str(o.name, 60) || DEFAULT_NAMES[kind] };
  switch (kind) {
    case "kitchen":
      area.kitchen = normKitchen(o.kitchen, fixes);
      break;
    case "vanity":
      area.vanity = normVanity(o.vanity, fixes, `${str(o.name, 60)} ${str(o.notes, 600)}`);
      break;
    case "closet":
      area.closet = normCloset(o.closet, fixes);
      break;
    case "paneling":
      area.paneling = normPaneling(o.paneling, fixes);
      break;
    case "builtin":
      area.builtin = normBuiltin(o.builtin, fixes);
      break;
    case "bar":
      area.bar = normBar(o.bar, fixes);
      break;
  }
  area.sources = sources(o.sources, pages);
  let confidence = num(o.confidence);
  if (confidence !== undefined && confidence > 1 && confidence <= 100) confidence /= 100;
  confidence = Math.min(1, Math.max(0, confidence ?? 0.5));
  if (fixes.items.length) confidence = Math.min(confidence, 0.5);
  if (fixes.says.length) confidence = Math.min(confidence, 0.6);
  if (!area.sources.length) confidence = Math.min(confidence, 0.6);
  // Sizes measured off the drawing with its printed scale are not trusted (half-size prints are common).
  const basis = sizeBasis(o.basis, o.notes);
  if (basis === "scale" || basis === "guess") confidence = Math.min(confidence, 0.5);
  if (basis === "calibrated") confidence = Math.min(confidence, 0.8);
  area.confidence = Math.round(confidence * 100) / 100;
  let check = str(o.check, 240).replace(COUNT_LINE, "").trim();
  if (!check && fixes.items.length) check = `Please check ${fixes.items.slice(0, 2).join(" and ")}.`;
  if (basis === "scale" || basis === "guess") check = addCheck(check || defaultCheck(area), CHECKS[basis]);
  for (const line of fixes.says) check = addCheck(check, line);
  const notes = str(o.notes, 600);
  const count = readCount(o.count, area.name, notes);
  if (count > 1) area.count = count;
  const withN = withCount(check, count);
  if (withN) area.check = withN;
  if (notes) area.notes = notes;
  return area;
}

/** How the model says it got the sizes; an older answer that only says so in words is read from the notes. */
function sizeBasis(v: unknown, notes: unknown): string {
  if (typeof v === "string" && v.trim()) return v.trim().toLowerCase();
  const t = typeof notes === "string" ? notes : "";
  return /\b(scaled|scaling|by scale|measured (with|by|from|off|using) (the )?(drawing'?s? |printed )?scale)\b/i.test(t) ? "scale" : "";
}

/** Adds a sentence to a check line once (the line stays short enough for a card). */
export function addCheck(check: string | undefined, line: string): string {
  const c = (check || "").trim();
  if (!c) return line;
  if (c.includes(line)) return c;
  const both = `${c}${/[.!?]$/.test(c) ? "" : "."} ${line}`;
  if (both.length <= 240) return both;
  // Too long for a card: a full "Please check" line wins, a reason gives way to the check it explains.
  return /^please/i.test(line) ? line : c;
}

/** Total cabinet length of an area in inches (runs plus island), used to spot duplicates and to score. */
export function areaLength(a: Area): number {
  switch (a.kind) {
    case "kitchen": {
      const k = a.kitchen;
      if (!k) return 0;
      const corners = k.shape === "L" ? 1 : k.shape === "U" ? 2 : 0;
      return k.walls.reduce((s, w) => s + w, 0) - corners * 24 + (k.island?.length || 0) + (k.peninsula?.length || 0);
    }
    case "vanity":
      return a.vanity?.width || 0;
    case "closet":
      return (a.closet?.walls || []).reduce((s, w) => s + w, 0);
    case "paneling":
      return a.paneling?.length || 0;
    case "builtin":
      return a.builtin?.length || 0;
    case "bar":
      return a.bar?.length || 0;
  }
}

/**
 * A name for matching: lower case, no punctuation. A trailing number stays: "Kitchen 2" is the
 * second kitchen (finalizeAreas numbered it, or the reader was told that name), never "Kitchen".
 */
function plainName(a: Area): string {
  return a.name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** Boxes on the same page that mostly cover each other. */
function samePlace(a: Area, b: Area): boolean {
  for (const sa of a.sources || [])
    for (const sb of b.sources || []) {
      if (sa.page !== sb.page) continue;
      const iy = Math.max(0, Math.min(sa.box[2], sb.box[2]) - Math.max(sa.box[0], sb.box[0]));
      const ix = Math.max(0, Math.min(sa.box[3], sb.box[3]) - Math.max(sa.box[1], sb.box[1]));
      const areaA = (sa.box[2] - sa.box[0]) * (sa.box[3] - sa.box[1]);
      const areaB = (sb.box[2] - sb.box[0]) * (sb.box[3] - sb.box[1]);
      if (iy * ix > 0.6 * Math.min(areaA, areaB)) return true;
    }
  return false;
}

type PageKinds = Map<number, PlanPage["kind"]>;

/**
 * Sizes close enough to be one piece seen twice. Most pieces: within 15% (a plan and an
 * elevation of the same vanity). Kitchens (only across reads, see sameArea): the total cabinet run
 * within 25% (SAME_KITCHEN), and within 10% when both were read from plan views (two plans of one
 * kitchen show the same runs).
 * A kitchen elevation that shows one wall does not pass; foldElevations matches it to its wall.
 */
function sizesAgree(a: Area, b: Area, kinds?: PageKinds): boolean {
  const x = areaLength(a);
  const y = areaLength(b);
  if (!x || !y) return true;
  const gap = Math.abs(x - y);
  const big = Math.max(x, y);
  if (a.kind === "kitchen") return gap <= (views(a, kinds).plan && views(b, kinds).plan ? SAME_PLAN_KITCHEN : SAME_KITCHEN) * big;
  return gap <= Math.max(3, 0.15 * big);
}

/**
 * Is `b` the same area as `a`? Overlapping boxes on the same page always are. Otherwise the same
 * kind and the same name (a trailing number counts) are, unless the sizes clearly differ (two
 * kitchens or baths the model named alike). Across reads (later reads are told the names already
 * found), the name alone decides for closets, paneling, built-ins and bars, whose elevations
 * often show only part of them; kitchens and vanities still need sizes that agree.
 * Within one read, two kitchens with the same name are two kitchens (one read lists each kitchen
 * once, so "Kitchen" on two floor plans is a two-family house), unless their boxes overlap or one
 * is only an elevation of the other's wall (foldElevations). finalizeAreas names them "Kitchen"
 * and "Kitchen 2" and asks the customer on both (flagLookalikes).
 */
export function sameArea(a: Area, b: Area, acrossReads: boolean, kinds?: PageKinds): boolean {
  if (a.kind !== b.kind) return false;
  if (samePlace(a, b)) return true;
  if (plainName(a) !== plainName(b)) return false;
  if (!acrossReads && a.kind === "kitchen") return false;
  if (acrossReads && a.kind !== "kitchen" && a.kind !== "vanity") return true;
  return sizesAgree(a, b, kinds);
}

/** Which views an area was read from. */
function views(a: Area, kinds?: PageKinds) {
  const v = { cabinetPlan: false, plan: false, elevation: false };
  for (const s of a.sources || []) {
    const k = kinds?.get(s.page);
    if (k === "cabinet-plan") v.cabinetPlan = v.plan = true;
    if (k === "floor-plan") v.plan = true;
    if (k === "elevation") v.elevation = true;
  }
  return v;
}

/**
 * Of two reads of one area, which to trust for lengths (L) and for heights (H). Lengths come from a
 * plan view (an enlarged cabinet plan first), heights from an elevation; otherwise the more
 * confident read wins both.
 */
function roles(a: Area, b: Area, kinds?: PageKinds): { L: Area; H: Area } {
  const va = views(a, kinds);
  const vb = views(b, kinds);
  const sure = (b.confidence ?? 0) > (a.confidence ?? 0) ? b : a;
  let L = sure;
  if (va.cabinetPlan !== vb.cabinetPlan) L = va.cabinetPlan ? a : b;
  else if (va.plan !== vb.plan) L = va.plan ? a : b;
  let H = sure;
  if (va.elevation !== vb.elevation) H = va.elevation ? a : b;
  return { L, H };
}

/** One entry per cabinet code; a code read on two drawings is the same cabinets, so the larger count wins (never the sum). */
export function mergeCodes(a: CabinetCode[] = [], b: CabinetCode[] = []): CabinetCode[] {
  const out = a.map((c) => ({ ...c }));
  for (const c of b) {
    const hit = out.find((x) => x.code === c.code);
    if (hit) hit.qty = Math.max(hit.qty, c.qty);
    else out.push({ ...c });
  }
  return out.slice(0, 200);
}

/** `other` is the read that is not L (H can be L when one read wins both). */
function mergeKitchen(L: KitchenSpec, H: KitchenSpec, other: KitchenSpec): KitchenSpec {
  const k: KitchenSpec = { ...L, walls: [...L.walls], appliances: { ...L.appliances } };
  k.uppers = L.uppers || H.uppers;
  k.upperHeight = H.uppers ? H.upperHeight : L.upperHeight;
  k.ceiling = H.ceiling !== 96 ? H.ceiling : L.ceiling;
  k.tallUnits = Math.max(L.tallUnits, H.tallUnits);
  if (!k.island && H.island) k.island = { ...H.island };
  if (!k.peninsula && H.peninsula && k.shape !== "U" && k.shape !== "galley") k.peninsula = { ...H.peninsula };
  const ap = k.appliances;
  ap.sink = L.appliances.sink || H.appliances.sink;
  ap.dishwasher = L.appliances.dishwasher || H.appliances.dishwasher;
  ap.range = L.appliances.range || H.appliances.range;
  ap.fridge = L.appliances.fridge || H.appliances.fridge;
  ap.hood = L.appliances.hood || H.appliances.hood;
  if (ap.range) ap.rangeWidth = L.appliances.rangeWidth ?? H.appliances.rangeWidth ?? 30;
  else delete ap.rangeWidth;
  if (ap.fridge) ap.fridgeWidth = L.appliances.fridgeWidth ?? H.appliances.fridgeWidth ?? 36;
  else delete ap.fridgeWidth;
  const cabs = mergeCodes(L.cabinets, H.cabinets);
  if (cabs.length) k.cabinets = cabs;
  else delete k.cabinets;
  const window = L.window ?? (H.shape === L.shape ? H.window : undefined);
  if (window) k.window = window;
  return mergeDrawn(k, L, other);
}

/** Two walls with the same pieces in the same order. */
const sameFloor = (a: DrawnWall, b: DrawnWall) => a.floor.length === b.floor.length && a.floor.every((f, i) => f.kind === b.floor[i].kind && Math.abs(f.width - b.floor[i].width) <= 1);

/**
 * What stands where, from two reads of one kitchen: the plan view's, with the wall cabinets of an
 * elevation that shows the same pieces. When only one read has it, that one, with its own wall
 * lengths, as long as it is about the same walls.
 */
function mergeDrawn(k: KitchenSpec, L: KitchenSpec, H: KitchenSpec): KitchenSpec {
  if (L.drawn) {
    const walls = L.drawn.walls.map((w, i) => {
      const seen = H.drawn && H.shape === L.shape ? H.drawn.walls[i] : undefined;
      return !w.upper && seen?.upper && sameFloor(w, seen) ? { ...w, upper: seen.upper } : w;
    });
    return withDrawn({ ...k, walls: [...L.walls] }, { ...L.drawn, walls });
  }
  if (!H.drawn || H.shape !== L.shape || H.walls.length !== L.walls.length) return k;
  const close = (a: number[], b: number[]) => a.every((w, i) => Math.abs(w - b[i]) <= SAME_KITCHEN * Math.max(w, b[i]));
  if (!close(L.walls, H.walls) && !close([...L.walls].reverse(), H.walls)) return k;
  const spec: KitchenSpec = { ...k, walls: [...H.walls] };
  if (H.peninsula) spec.peninsula = { ...H.peninsula };
  if (H.island && H.drawn.island) spec.island = { ...H.island };
  return withDrawn(spec, H.drawn);
}

/**
 * Two reads of the same area as one: sources pooled, lengths from the plan view, heights from
 * the elevation, codes counted once. Keeps `first`'s id and name.
 */
export function mergeTwo(first: Area, second: Area, kinds?: PageKinds): Area {
  const { L, H } = roles(first, second, kinds);
  const other = L === first ? second : first;
  const out: Area = { ...L, id: first.id, name: first.name };
  const srcs = [...(first.sources || [])];
  for (const s of second.sources || []) if (!srcs.some((x) => x.page === s.page && x.box.join() === s.box.join())) srcs.push(s);
  out.sources = srcs.slice(0, 12);
  let disagree = false;
  switch (out.kind) {
    case "kitchen":
      if (L.kitchen && H.kitchen) out.kitchen = mergeKitchen(L.kitchen, H.kitchen, other.kitchen ?? H.kitchen);
      break;
    case "vanity":
      if (L.vanity && H.vanity) {
        out.vanity = { ...L.vanity, sinks: Math.max(L.vanity.sinks, H.vanity.sinks) as 1 | 2, mount: H.vanity.mount };
        if (H.vanity.height !== undefined) out.vanity.height = H.vanity.height;
        disagree = Math.abs(L.vanity.width - H.vanity.width) > 1;
      }
      break;
    case "closet":
      if (L.closet && H.closet) out.closet = { ...L.closet, height: H.closet.height, doors: L.closet.doors || H.closet.doors };
      break;
    case "paneling":
      if (L.paneling && H.paneling) out.paneling = { ...L.paneling, height: H.paneling.height, style: H.paneling.style };
      break;
    case "builtin":
      if (L.builtin && H.builtin) out.builtin = { ...L.builtin, height: H.builtin.height };
      break;
    case "bar":
      if (L.bar && H.bar) out.bar = { ...L.bar, backBar: L.bar.backBar || H.bar.backBar, seats: L.bar.seats || H.bar.seats };
      break;
  }
  let check = L.check || other.check;
  let confidence = L.confidence ?? 0.5;
  if (disagree) {
    confidence = Math.min(confidence, 0.6);
    check = addCheck(check || defaultCheck(out), CHECKS.twoSizes);
  }
  out.confidence = confidence;
  // One piece seen twice: the drawing that showed the unit count (or the schedule) wins.
  const count = Math.min(MAX_COUNT, Math.max(first.count ?? 1, second.count ?? 1));
  if (count > 1) out.count = count;
  else delete out.count;
  check = withCount(check, count);
  if (check) out.check = check;
  else delete out.check;
  const notes = [...new Set([first.notes, second.notes].filter(Boolean))].join(" ").slice(0, 600).trim();
  if (notes) out.notes = notes;
  else delete out.notes;
  return out;
}

function kindsOf(pages?: PlanPage[]): PageKinds | undefined {
  return pages?.length ? new Map(pages.map((p) => [p.index, p.kind])) : undefined;
}

/**
 * Merge lists of areas. Lists after the first come from separate reads. Within a list, the same
 * area read twice (plan page and elevation page) becomes one too; a kitchen only when the boxes
 * overlap or it is an elevation of a plan kitchen's wall (sameArea). `pages` (the page kinds) lets
 * lengths come from plan views and heights from elevations, and lets a kitchen seen only on its
 * elevations join the plan kitchen whose wall it shows (foldElevations).
 */
export function mergeAreas(lists: Area[][], pages?: PlanPage[]): Area[] {
  const kinds = kindsOf(pages);
  const out: Area[] = [];
  const fromList: number[] = [];
  lists.forEach((list, li) => {
    for (const a of list) {
      const hitAt = out.findIndex((b, bi) => sameArea(b, a, fromList[bi] !== li, kinds));
      if (hitAt < 0) {
        out.push({ ...a, sources: [...(a.sources || [])] });
        fromList.push(li);
        continue;
      }
      out[hitAt] = mergeTwo(out[hitAt], a, kinds);
    }
  });
  return foldElevations(out, kinds);
}

/** Every source is on an elevation (or detail) page: the kitchen was never seen in plan. */
function elevationOnly(a: Area, kinds?: PageKinds): boolean {
  const s = a.sources || [];
  if (!kinds || !s.length) return false;
  return s.every((x) => {
    const k = kinds.get(x.page);
    return k === "elevation" || k === "detail";
  });
}

/**
 * How well an elevation kitchen's runs fit a plan kitchen: the worst run's gap as a share, or
 * undefined when one of its runs matches none of the plan kitchen's runs (walls, island,
 * peninsula) within SAME_WALL.
 */
export function wallFit(e: KitchenSpec, p: KitchenSpec): number | undefined {
  const runs = [...p.walls, ...(p.island ? [p.island.length] : []), ...(p.peninsula ? [p.peninsula.length] : [])];
  let worst = 0;
  for (const w of e.walls) {
    let best = Infinity;
    for (const r of runs) {
      const big = Math.max(r, w);
      const gap = Math.abs(r - w);
      if (big > 0 && gap <= Math.max(2, SAME_WALL * big)) best = Math.min(best, gap / big);
    }
    if (best === Infinity) return undefined;
    worst = Math.max(worst, best);
  }
  return worst;
}

/**
 * The same kitchen priced twice under two names ("Kitchen" on the plan, "Kitchen range wall" on
 * its elevation): a kitchen whose sources are all elevation pages joins the plan kitchen one of
 * whose runs each of its runs matches within 10% (same name first, then the closest fit).
 * Lengths stay the plan's, heights come from the elevation. One that fits no plan kitchen stays,
 * and finalizeAreas asks the customer about it (lookalikeCheck).
 */
export function foldElevations(areas: Area[], kinds?: PageKinds): Area[] {
  if (!kinds) return areas;
  const out = [...areas];
  for (let i = 0; i < out.length; i++) {
    const e = out[i];
    if (e.kind !== "kitchen" || !e.kitchen || !elevationOnly(e, kinds)) continue;
    let at = -1;
    let best = Infinity;
    out.forEach((p, j) => {
      if (j === i || p.kind !== "kitchen" || !p.kitchen || !views(p, kinds).plan) return;
      const fit = wallFit(e.kitchen!, p.kitchen);
      if (fit === undefined) return;
      const score = fit - (plainName(p) === plainName(e) ? 1 : 0);
      if (score < best) {
        best = score;
        at = j;
      }
    });
    if (at < 0) continue;
    out[at] = mergeTwo(out[at], e, kinds);
    out.splice(i, 1);
    i--;
  }
  return out;
}

/**
 * Do a kitchen's cabinet codes fit its walls? Coded base + tall (+ fillers) width is compared with
 * what the runs leave for cabinets: walls minus corners minus appliances, plus island and peninsula.
 * Returns the ratio, or undefined when there are too few codes to judge.
 */
export function codeRatio(k: KitchenSpec): number | undefined {
  const cabs = k.cabinets || [];
  const boxes = cabs.filter((c) => c.kind === "base" || c.kind === "tall");
  if (boxes.reduce((s, c) => s + c.qty, 0) < 3) return undefined;
  const coded = [...boxes, ...cabs.filter((c) => c.kind === "filler")].reduce((s, c) => s + c.width * c.qty, 0);
  const corners = k.shape === "L" ? 1 : k.shape === "U" ? 2 : 0;
  const ap = k.appliances;
  const appliances = (ap.dishwasher ? 24 : 0) + (ap.range ? ap.rangeWidth || 30 : 0) + (ap.fridge ? ap.fridgeWidth || 36 : 0);
  const room = k.walls.reduce((s, w) => s + w, 0) - corners * 24 - appliances + (k.island?.length || 0) + (k.peninsula?.length || 0);
  if (room <= 0) return Infinity;
  return Math.round((coded / room) * 100) / 100;
}

/** The cabinet codes and the run lengths disagree: lower the confidence and ask the customer to check. */
export function crossCheck(a: Area): Area {
  if (a.kind !== "kitchen" || !a.kitchen) return a;
  // the pieces carry the codes themselves, and arrange.ts says which ones are missing
  if (usesDrawn(a.kitchen)) return a;
  const r = codeRatio(a.kitchen);
  if (r === undefined || (r >= CODE_RATIO[0] && r <= CODE_RATIO[1])) return a;
  return { ...a, confidence: Math.min(a.confidence ?? 0.5, 0.5), check: addCheck(a.check, CHECKS.codes) };
}

/** A name no earlier area has: kept as given (a number the reader wrote stays), else the next free number. */
function uniqueName(name: string, kind: AreaKind, used: Set<string>): string {
  const key = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  let n = name.trim() || DEFAULT_NAMES[kind];
  if (used.has(key(n))) {
    const base = n.replace(/\s+\d+$/, "").trim() || DEFAULT_NAMES[kind];
    let i = 2;
    while (used.has(key(`${base} ${i}`))) i++;
    n = `${base} ${i}`;
  }
  used.add(key(n));
  return n;
}

/**
 * No page shows wall cabinets and nothing says there are none: many floor plans simply do not draw
 * them. In a drawn kitchen a wall without `upper` was never shown, and an empty one has none.
 */
export function uppersUnseen(k: KitchenSpec): boolean {
  return !k.uppers && !k.cabinets?.some((c) => c.kind === "wall") && !k.drawn?.walls.some((w) => w.upper);
}

/** The kitchen follows the plan, without wall cabinets, and the customer is told (again after every merge: another page may show them). */
function sayUppers(a: Area): Area {
  if (!a.kitchen) return a;
  const check = (a.check || "").replace(CHECKS.noUppers, "").replace(/ {2,}/g, " ").trim();
  // a card has room for so much: what could not be read stays
  const more = uppersUnseen(a.kitchen) ? addCheck(check, CHECKS.noUppers) : check;
  const out: Area = { ...a, check: more.startsWith(check) ? more : check };
  if (!out.check) delete out.check;
  return out;
}

/**
 * Final pass: ids a1, a2 ..., unique customer names, the code cross-check, a check line on every
 * unsure area and on a kitchen whose plan shows no wall cabinets, and a "may be the same kitchen" line where one kitchen may be counted twice
 * (`pages` lets it spot kitchens seen only on elevations).
 */
export function finalizeAreas(areas: Area[], pages?: PlanPage[]): Area[] {
  const used = new Set<string>();
  const named = areas.map((a, i) => {
    const out: Area = crossCheck({ ...a, id: `a${i + 1}` });
    out.name = uniqueName(out.name || DEFAULT_NAMES[out.kind], out.kind, used);
    const conf = out.confidence ?? 0.5;
    if (conf < CHECK_BELOW && !out.check) out.check = defaultCheck(out);
    return sayUppers(out);
  });
  return flagLookalikes(named, pages);
}

/**
 * The kitchen `a` may repeat: for a kitchen seen only on elevations, the plan kitchen closest in
 * size; for "Kitchen 2" after a "Kitchen", that kitchen when the sizes are close (within
 * SAME_KITCHEN) or one of them was seen only on elevations.
 */
function lookalikeOf(a: Area, i: number, areas: Area[], kinds?: PageKinds): Area | undefined {
  if (a.kind !== "kitchen" || !a.kitchen) return undefined;
  const len = areaLength(a);
  const others = areas.filter((b, j) => j !== i && b.kind === "kitchen" && !!b.kitchen);
  if (elevationOnly(a, kinds)) {
    const plans = others.filter((b) => views(b, kinds).plan);
    if (plans.length) return plans.reduce((x, y) => (Math.abs(areaLength(y) - len) < Math.abs(areaLength(x) - len) ? y : x));
  }
  const m = a.name.match(/^(.*\S)\s+\d+$/);
  if (!m) return undefined;
  const base = m[1].toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const first = areas.find((b, j) => j < i && b.kind === "kitchen" && !!b.kitchen && plainName(b) === base);
  if (!first) return undefined;
  const close = Math.abs(areaLength(first) - len) <= SAME_KITCHEN * Math.max(areaLength(first), len);
  return close || elevationOnly(a, kinds) || elevationOnly(first, kinds) ? first : undefined;
}

/**
 * Adds (or refreshes) the "This may be the same kitchen as ..." line on kitchens that may be
 * counted twice. "Kitchen 2" and the "Kitchen" it may repeat both get the line (each naming the
 * other); a kitchen elevation with its own name gets it alone.
 */
export function flagLookalikes(areas: Area[], pages?: PlanPage[]): Area[] {
  const kinds = kindsOf(pages);
  const likes = areas.map((a, i) => lookalikeOf(a, i, areas, kinds));
  const back = new Map<number, Area[]>();
  likes.forEach((like, i) => {
    if (!like) return;
    const m = areas[i].name.match(/^(.*\S)\s+\d+$/);
    if (!m || m[1].toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() !== plainName(like)) return;
    const j = areas.indexOf(like);
    back.set(j, [...(back.get(j) || []), areas[i]]);
  });
  return areas.map((a, i) => {
    if (a.kind !== "kitchen") return a;
    const before = a.check || "";
    let check = before.replace(LOOKALIKE_LINE, "").trim();
    const like = likes[i];
    if (like) check = addCheck(check, lookalikeCheck(like.name));
    for (const b of back.get(i) || []) if (b !== like) check = addCheck(check, lookalikeCheck(b.name));
    if (check === before) return a;
    const out: Area = { ...a };
    if (check) out.check = check;
    else delete out.check;
    return out;
  });
}

/** Plain words naming the size most worth checking. */
export function defaultCheck(a: Area): string {
  switch (a.kind) {
    case "kitchen":
      return a.kitchen?.island ? "Please check the cabinet lengths and the island size." : "Please check the cabinet lengths.";
    case "vanity":
      return "Please check the vanity width.";
    case "closet":
      return "Please check the closet length.";
    case "paneling":
      return "Please check the paneling length and height.";
    case "builtin":
      return "Please check the built-in size.";
    case "bar":
      return "Please check the bar length.";
  }
}

// ---------------------------------------------------------------- pages

export function normPages(v: unknown, valid: number[]): PlanPage[] {
  const set = new Set(valid);
  const got = new Map<number, PlanPage>();
  if (Array.isArray(v)) {
    for (const p of v) {
      const o = obj(p);
      if (!o) continue;
      const index = num(o.index);
      if (index === undefined || !set.has(Math.round(index)) || got.has(Math.round(index))) continue;
      const page: PlanPage = {
        index: Math.round(index),
        kind: oneOf(o.kind, PAGE_KINDS, "other"),
        millwork: bool(o.millwork, false),
      };
      const title = str(o.title, 80);
      const scale = str(o.scale, 40);
      if (title) page.title = title;
      if (scale) page.scale = scale;
      const score = num(o.score);
      if (score !== undefined) page.score = Math.round(Math.min(1, Math.max(0, score > 1 ? score / 100 : score)) * 100) / 100;
      const areas = Array.isArray(o.areas) ? o.areas.map((x) => str(x, 40)).filter(Boolean).slice(0, 8) : [];
      if (areas.length) page.areas = areas;
      got.set(page.index, page);
    }
  }
  // Every page sent gets an entry, even if the model skipped it.
  return valid.map((i) => got.get(i) || { index: i, kind: "other", millwork: false });
}

/** The list each area kind comes back in from the model (prompts.ts READ_SCHEMA). */
export const KIND_LISTS: Record<AreaKind, string> = {
  kitchen: "kitchens",
  vanity: "vanities",
  closet: "closets",
  paneling: "paneling",
  builtin: "builtins",
  bar: "bars",
};

/** A flat model item ({ name, sources, measure, ...sizes, confidence, check, notes }) as a raw area for normArea. */
export function itemToRaw(kind: AreaKind, item: unknown): Record<string, unknown> | undefined {
  const o = obj(item);
  if (!o) return undefined;
  const notes = str(o.notes, 400);
  const measure = str(o.measure, 400);
  const cue = kind === "vanity" ? str(o.mountCue, 120) : "";
  return {
    kind,
    name: o.name,
    sources: o.sources,
    confidence: o.confidence,
    check: o.check,
    basis: o.basis,
    count: o.count,
    notes: [notes, measure ? `Sizes: ${measure}` : "", cue ? `Mount: ${cue}.` : ""].filter(Boolean).join(" "),
    [kind]: o,
  };
}

/** Raw areas from a model answer: the per-kind lists, or a plain `areas` list. */
export function rawAreas(o: Raw): unknown[] {
  const out: unknown[] = Array.isArray(o.areas) ? [...o.areas] : [];
  for (const kind of AREA_KINDS) {
    const list = o[KIND_LISTS[kind]];
    if (!Array.isArray(list)) continue;
    for (const it of list) {
      const raw = itemToRaw(kind, it);
      if (raw) out.push(raw);
    }
  }
  return out;
}

/** A whole read: pages, areas (with ids a1.., unique names), notes. */
export function normRead(v: unknown, valid: number[], model: string): PlanRead {
  const o = obj(v) || {};
  const set = new Set(valid);
  const areas: Area[] = [];
  for (const a of rawAreas(o)) {
    const area = normArea(a, set);
    if (area) areas.push(area);
  }
  const notes = (Array.isArray(o.notes) ? o.notes : typeof o.notes === "string" ? [o.notes] : [])
    .map((n) => str(n, 300))
    .filter(Boolean)
    .slice(0, 20);
  const pages = normPages(o.pages, valid);
  const merged = finalizeAreas(mergeAreas([areas.slice(0, 40)], pages), pages);
  const cues = [str(o.projectCue, 200), ...notes, ...pages.map((p) => p.title || ""), ...merged.map((a) => a.name)];
  return { pages, areas: merged, notes, model, projectType: projectTypeOf(o.projectType, cues, merged) };
}

/** Words that say a plan set is for a business, not one family's home (used when the model gave no project type). */
const BUSINESS_CUE =
  /\b(restaurants?|caf[eé]s?|bistros?|eatery|tavern|brewery|nightclub|bar and (grill|lounge)|hotels?|motels?|hospitality|lobby|lobbies|amenity|amenities|mail ?room|leasing office|fitness (center|room)|retail|storefront|showroom|boutique|office (suite|space|building|fit[- ]?out)|corporate|workplace|conference room|break ?room|front of house|back of house|host (stand|station)|service stations?|public restrooms?|typical units?|unit types?|unit schedule|unit matrix|multi[- ]?family|apartment building|residential units|dwelling units)\b/i;

/**
 * Home or business. Many copies of one kitchen is a developer's building, whatever the model
 * said. Otherwise the model's answer, and without one, business words in the set's titles,
 * notes and area names.
 */
export function projectTypeOf(said: unknown, cues: string[], areas: Area[]): ProjectType {
  if (areas.some((a) => a.kind === "kitchen" && (a.count ?? 1) >= 2)) return "business";
  const t = typeof said === "string" ? said.trim().toLowerCase() : "";
  if (t === "home" || t === "business") return t;
  return cues.some((c) => BUSINESS_CUE.test(c)) ? "business" : "home";
}
