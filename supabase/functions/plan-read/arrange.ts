// Price my plans: what stands where. Turns the reader's lists (prompts.ts `sides`: every wall with
// its pieces, in the order they are on the page) into a drawn kitchen (_shared/plans/drawn.ts).
// Pure TypeScript with no Deno or browser APIs.
//
// THE READER NEVER TURNS ANYTHING AROUND. It lists a wall as it sees it on the page: left to right
// for a wall at the top or bottom of the page, top to bottom for a wall at the left or right. Here
// every list is turned to "left to right as you stand in the room and look at the wall":
//
//   the cabinets' backs are at the  top     as listed      (you look up the page)
//                                   right   as listed      (you look right, the top is on your left)
//                                   bottom  the other way  (you look down, left and right swap)
//                                   left    the other way  (you look left, the top is on your right)
//   read from an elevation                  as listed      (an elevation is drawn as you see it)
//
// The corner is the proof: two walls that meet list a "corner" piece at the end where they meet,
// and the sides of the page say which end that must be. A list that has it at the other end was
// read the other way round and is turned.
//
// Nothing is made up. What could not be read is said in a plain sentence (`say`), and the customer
// puts it right in the editor.

import { codeFronts, inchWords, isCornerBase, isSinkBase, parseCabinetCode } from "../_shared/plans/codes.ts";
import { cleanDrawn, DRAWN_FLOOR, plainBoxes, withDrawn } from "../_shared/plans/drawn.ts";
import type { CabinetCode, DrawnFloor, DrawnFloorKind, DrawnKitchen, DrawnUpper, DrawnUpperKind, KitchenShape, KitchenSpec } from "../_shared/plans/types.ts";
import { num, obj, str } from "./values.ts";

/** A sentence for the customer: something to look at in this kitchen. */
export type Say = (line: string) => void;

export const SAYS = {
  unread: "We could not read where each piece stands, so we planned the kitchen ourselves. Please match it to your plan.",
  mirror: "Please check that your kitchen is not the other way around.",
  corner: "Two cabinets on the plan want the same corner. Please check the corner.",
  extra: "Your plan has more walls with cabinets than we can show. Please check what is missing.",
  wall: (name: string) => `We could not read the pieces on the ${name}, so we put plain cabinets there. Please match them to your plan.`,
  sum: (name: string, off: number) => `The pieces we read on the ${name} are ${inchWords(Math.round(Math.abs(off) * 8) / 8)} in ${off > 0 ? "longer" : "shorter"} than the wall. Please check them.`,
  width: (what: string) => `We could not read how wide the ${what} is. Please check it.`,
  missing: (what: string[]) => `We could not see where the ${listOf(what)} ${what.length > 1 ? "stand" : "stands"} on your plan. Please add ${what.length > 1 ? "them" : "it"}.`,
  codes: (codes: string[]) => `We could not place ${codes.length > 1 ? "these cabinets" : "this cabinet"} from your plan: ${codes.slice(0, 4).join(", ")}. Please add ${codes.length > 1 ? "them" : "it"}.`,
};

const listOf = (w: string[]) => (w.length < 2 ? w.join("") : `${w.slice(0, -1).join(", ")} and ${w[w.length - 1]}`);
const round2 = (v: number) => Math.round(v * 100) / 100;
const total = (list: Array<{ width: number }>) => round2(list.reduce((t, p) => t + p.width, 0));

// ---------------------------------------------------------------- one piece

const FLOOR_WORDS: Array<[RegExp, DrawnFloorKind]> = [
  [/corner|blind|lazy|susan/, "corner"],
  [/filler|panel|strip/, "filler"],
  [/sink/, "sink"],
  [/dish|^dw\b/, "dishwasher"],
  [/wall oven|oven (tower|cabinet)|double oven|^ovens?$/, "oven"],
  [/range|stove|cook|hob/, "range"],
  [/fridge|freezer|refrig|^ref\b/, "fridge"],
  [/tall|pantry|broom|utility/, "tall"],
  [/drawer/, "drawers"],
  [/open|empty|nothing|gap|space|^none$/, "open"],
];
const UPPER_WORDS: Array<[RegExp, DrawnUpperKind | "window"]> = [
  [/window/, "window"],
  [/hood|vent/, "hood"],
  [/filler|panel|strip/, "filler"],
  [/open|empty|nothing|gap|space|shel(f|ves)|^none$/, "open"],
];

const kindIn = <T,>(words: Array<[RegExp, T]>, text: string, dflt: T): T => words.find(([re]) => re.test(text))?.[1] ?? dflt;

/** A printed code has a number in it. "D/W" or "FRIDGE" only says again what the piece is. */
const codeIn = (v: unknown): string | undefined => {
  const c = str(v, 24);
  return /\d/.test(c) ? c : undefined;
};

interface Said {
  words: string;
  width?: number;
  code?: string;
  deep?: number;
  high?: number;
}

const NUMBER = String.raw`\d+(?:\.\d+)?(?:\s+\d+\/\d+)?`;
const FEET = String.raw`\d+\s*'\s*-?\s*(?:\d+(?:\.\d+)?(?:\s+\d+\/\d+)?\s*"?)?`;

/** "sink 36 SB36", "tall 24 TP242484 12 deep", "wall 30 x 18 high", "base 2'-3 1/2\"", or an object with the same fields. */
function said(v: unknown): Said | undefined {
  const o = obj(v);
  if (o) return { words: str(o.kind, 40).toLowerCase(), width: num(o.width), code: codeIn(o.code), deep: num(o.depth), high: num(o.height) };
  let t = str(v, 90);
  if (!t) return undefined;
  const take = (re: RegExp): number | undefined => {
    const m = t.match(re);
    if (!m) return undefined;
    t = t.replace(m[0], " ").trim();
    return num(m[1].trim());
  };
  const deep = take(new RegExp(String.raw`(?:\bx\s*)?(${NUMBER})\s*(?:"|in\.?|inches)?\s*deep\b`, "i"));
  const high = take(new RegExp(String.raw`(?:\bx\s*)?(${NUMBER})\s*(?:"|in\.?|inches)?\s*high\b`, "i"));
  const m = t.match(new RegExp(String.raw`^([^\d]*?)\s*(${FEET}|${NUMBER})(?=$|[\s",x])\s*(?:"|in\b\.?|inches)?\s*(?:wide\b)?[\s,]*(.*)$`, "i"));
  // no width of its own: the words, then maybe a code ("sink SB36", "dishwasher DW")
  if (!m) {
    const c = t.match(/^([a-z ]+?)\s+([A-Z(][A-Za-z0-9 .,/"'#()+&-]*\d[A-Za-z0-9 .,/"'#()+&-]*)$/);
    return { words: (c ? c[1] : t).toLowerCase(), code: c?.[2], deep, high };
  }
  return { words: m[1].trim().toLowerCase(), width: num(m[2].trim()), code: codeIn(m[3].replace(/^x\b/i, "")), deep, high };
}

function coded(code?: string): CabinetCode | undefined {
  if (!code) return undefined;
  try {
    return parseCabinetCode(code) ?? undefined;
  } catch {
    return undefined;
  }
}

/** A piece whose width was not readable keeps `width` 0 until the rest of the wall is known. */
function floorPiece(v: unknown): DrawnFloor | undefined {
  const s = said(v);
  if (!s) return undefined;
  const cab = coded(s.code);
  let kind = kindIn<DrawnFloorKind>(FLOOR_WORDS, s.words, "base");
  // the printed code knows better than a general word
  if (cab && (kind === "base" || kind === "drawers" || kind === "tall")) {
    if (isSinkBase(cab)) kind = "sink";
    else if (isCornerBase(cab)) kind = "corner";
    else if (cab.kind === "filler" || (cab.kind === "panel" && !(s.width && s.width > 3))) kind = "filler";
    else if (cab.kind === "tall" && kind !== "tall") kind = "tall";
    else if (cab.kind === "base" && kind === "base" && codeFronts(cab).drawers >= 3) kind = "drawers";
    else if (cab.kind === "appliance") kind = kindIn<DrawnFloorKind>(FLOOR_WORDS, cab.label.toLowerCase(), kind);
  }
  const out: DrawnFloor = { kind, width: round2(Math.max(0, s.width ?? (cab?.kind === "panel" ? 0.75 : cab?.width) ?? 0)) };
  if (s.code) out.code = s.code;
  const deep = s.deep ?? (cab && cab.kind !== "panel" ? cab.depth : undefined);
  if (deep !== undefined && deep >= 6 && deep <= 36 && Math.abs(deep - 24) > 1.5) out.depth = round2(deep);
  return out;
}

interface Window {
  at: number;
  width: number;
}

function upperPiece(v: unknown): (DrawnUpper & { window?: true }) | undefined {
  const s = said(v);
  if (!s) return undefined;
  const cab = coded(s.code);
  const kind = kindIn<DrawnUpperKind | "window">(UPPER_WORDS, s.words, cab?.kind === "filler" ? "filler" : "wall");
  const width = round2(Math.max(0, s.width ?? cab?.width ?? 0));
  const out: DrawnUpper & { window?: true } = { kind: kind === "window" ? "open" : kind, width };
  if (kind === "window") out.window = true;
  if (s.code) out.code = s.code;
  const high = s.high ?? (kind === "wall" && cab?.kind === "wall" ? cab.height : undefined);
  if (kind === "wall" && high !== undefined && high >= 6 && high <= 72) out.height = round2(high);
  return out;
}

// ---------------------------------------------------------------- one wall

type End = "left" | "right";
const other = (e: End): End => (e === "left" ? "right" : "left");
const BACKS = ["top", "right", "bottom", "left"];

interface Side {
  name: string;
  /** Where the cabinets' backs are on the page: 0 top, 1 right, 2 bottom, 3 left. Undefined: no plan view. */
  back?: number;
  /** The wall's printed length, when there is one. */
  length?: number;
  floor: DrawnFloor[];
  upper?: Array<DrawnUpper & { window?: true }>;
  /**
   * `upper` is from a floor plan and has no wall cabinets, only a window or a hood. Most floor plans
   * draw no wall cabinets, so when no other wall has any either, this does not say there are none.
   */
  unsure?: boolean;
  /** Floor and wall cabinets were read from the same drawing, so they are turned together. */
  together: boolean;
  /** The peninsula leaves from this end. */
  pen?: End;
  /** The list was turned, so its first piece is at the right end. */
  turned: boolean;
}

const backOf = (v: unknown): number | undefined => {
  const i = BACKS.indexOf(str(v, 20).toLowerCase());
  return i < 0 ? undefined : i;
};
const turns = (back: number | undefined, from: unknown) => str(from, 20).toLowerCase() !== "elevation" && (back === 2 || back === 3);

const NUMBER_NAMES = ["first wall", "second wall", "third wall", "fourth wall", "fifth wall", "sixth wall"];

function sideOf(v: unknown, i: number, say: Say): Side | undefined {
  const o = obj(v);
  if (!o) return undefined;
  const back = backOf(o.back);
  const length = num(o.length);
  const name = str(o.wall, 30).toLowerCase().replace(/[^a-z0-9 ]+/g, " ").trim();
  const side: Side = {
    name: name ? (/wall|side|run|leg|peninsula/.test(name) ? name : `${name} wall`) : NUMBER_NAMES[i] || "wall",
    back,
    length: length !== undefined && length > 0 ? round2(length) : undefined,
    floor: list(o.floor).map(floorPiece).filter((p): p is DrawnFloor => !!p),
    together: str(o.floorFrom, 20).toLowerCase() === str(o.upperFrom, 20).toLowerCase(),
    turned: turns(back, o.floorFrom),
  };
  widths(side.floor, side.length, say);
  const upper = list(o.upper);
  if (upper.length) {
    const ups = upper.map(upperPiece).filter((p): p is DrawnUpper & { window?: true } => !!p && p.width > 0);
    // "none": the drawing shows that nothing hangs there
    if (ups.length || upper.every((u) => /^\s*none\b/i.test(typeof u === "string" ? u : str(obj(u)?.kind, 20)))) side.upper = ups;
    if (side.upper && turns(back, o.upperFrom)) {
      // the list starts at the same end as the floor: what it leaves out at its end is now at the start
      const short = round2(Math.max(side.length ?? 0, total(side.floor)) - total(side.upper));
      side.upper.reverse();
      if (side.upper.length && short > 0.1) side.upper.unshift({ kind: "open", width: short });
    }
  }
  side.unsure = !!side.upper?.length && str(o.upperFrom, 20).toLowerCase() !== "elevation" && !side.upper.some((u) => u.kind === "wall");
  if (side.turned) side.floor.reverse();
  return side;
}

const list = (v: unknown): unknown[] => (Array.isArray(v) ? v.slice(0, 30) : []);

/** Widths that could not be read: the one that is missing is what the wall leaves for it, otherwise a usual size. */
function widths(floor: DrawnFloor[], length: number | undefined, say: Say) {
  const blank = floor.filter((f) => !(f.width > 0));
  if (!blank.length) return;
  const left = length === undefined ? 0 : round2(length - total(floor));
  for (const f of blank) {
    if (blank.length === 1 && left >= 0.5 && (left <= 48 || f.kind === "open")) f.width = left;
    else {
      f.width = f.kind === "filler" ? 1 : DRAWN_FLOOR[f.kind].width;
      if (f.kind !== "filler") say(SAYS.width(DRAWN_FLOOR[f.kind].name.toLowerCase()));
    }
  }
}

const turnSide = (s: Side, uppers = true) => {
  s.floor.reverse();
  s.turned = !s.turned;
  if (s.pen) s.pen = other(s.pen);
  if (uppers) s.upper?.reverse();
};
const endOf = (s: Side, e: End): DrawnFloor | undefined => (e === "left" ? s.floor[0] : s.floor[s.floor.length - 1]);
const cornerAt = (s: Side, e: End) => endOf(s, e)?.kind === "corner";
const putAt = (s: Side, e: End, f: DrawnFloor) => (e === "left" ? s.floor.unshift(f) : s.floor.push(f));

// ---------------------------------------------------------------- which wall is which

interface Placed {
  shape: KitchenShape;
  sides: Side[];
}

/** Two rows of cabinets with their backs to the same side of the page are one wall. */
function joinSame(sides: Side[]): Side[] {
  const out: Side[] = [];
  for (const s of sides) {
    const hit = s.back === undefined ? undefined : out.find((x) => x.back === s.back);
    if (!hit) {
      out.push(s);
      continue;
    }
    // listed along the page: after turning, the later row stands first
    const [a, b] = hit.turned ? [s, hit] : [hit, s];
    const ups = a.upper || b.upper ? [...fitted(a), ...fitted(b)] : undefined;
    hit.length = a.length !== undefined && b.length !== undefined ? round2(a.length + b.length) : undefined;
    hit.floor = [...a.floor, ...b.floor];
    hit.upper = ups;
    hit.unsure = [a, b].every((x) => !x.upper || x.unsure) && (a.unsure || b.unsure);
    hit.pen = hit.pen || s.pen;
  }
  return out;
}

/** The wall cabinets of a row, with bare wall up to its end, so another row can follow. */
function fitted(s: Side): DrawnUpper[] {
  const short = round2(total(s.floor) - total(s.upper || []));
  return [...(s.upper || []), ...(short > 0.1 ? [{ kind: "open" as const, width: short }] : [])];
}

function place(given: Side[], shape: unknown, say: Say): Placed {
  let sides = joinSame(given);
  if (sides.length > 3) {
    // a U, and what is left over is said
    sides = [...sides].sort((a, b) => wallOf(b) - wallOf(a)).slice(0, 3).sort((a, b) => given.indexOf(a) - given.indexOf(b));
    say(SAYS.extra);
  }
  if (sides.length === 1) return { shape: "one-wall", sides };
  if (sides.length === 2) {
    const [a, b] = sides;
    if (a.back !== undefined && b.back !== undefined) {
      const d = (a.back - b.back + 4) % 4;
      if (d === 2) return { shape: "galley", sides };
      return { shape: "L", sides: d === 1 ? [a, b] : [b, a] };
    }
    const corners = [a, b].filter((s) => cornerAt(s, "left") || cornerAt(s, "right")).length;
    if (/^g/i.test(str(shape, 20)) || (corners === 0 && !/^l/i.test(str(shape, 20)))) return { shape: "galley", sides };
    // no plan view: the corner pieces say which wall is on which hand
    if (cornerAt(a, "left") && !cornerAt(a, "right") && !cornerAt(b, "left")) return { shape: "L", sides: [a, b] };
    if (cornerAt(b, "left") && !cornerAt(b, "right") && !cornerAt(a, "left")) return { shape: "L", sides: [b, a] };
    if (cornerAt(a, "right") && !cornerAt(b, "right")) return { shape: "L", sides: [b, a] };
    if (cornerAt(b, "right") && !cornerAt(a, "right")) return { shape: "L", sides: [a, b] };
    say(SAYS.mirror);
    return { shape: "L", sides };
  }
  const backs = sides.map((s) => s.back);
  const none = BACKS.findIndex((_, i) => !backs.includes(i));
  if (backs.every((b) => b !== undefined)) {
    const mid = (none + 2) % 4;
    const at = (b: number) => sides.find((s) => s.back === (b + 4) % 4)!;
    return { shape: "U", sides: [at(mid - 1), at(mid), at(mid + 1)] };
  }
  // no plan view for all of them: as listed (first leg, middle, second leg), unless the corners say otherwise
  const [a, m, b] = sides;
  const swapped = cornerAt(a, "left") && !cornerAt(a, "right") && !cornerAt(b, "left");
  return { shape: "U", sides: swapped ? [b, m, a] : [a, m, b] };
}

const wallOf = (s: Side) => s.length ?? total(s.floor);

// ---------------------------------------------------------------- corners

/** Ends that stand in a corner, in the order of KitchenSpec.walls. */
function cornerEnds(shape: KitchenShape): End[][] {
  if (shape === "L") return [["left"], ["right"]];
  if (shape === "U") return [["right"], ["left", "right"], ["left"]];
  return [[], [], []];
}

/** The corner piece at the wrong end, and none at the right one: this list was read the other way round. */
function straighten(p: Placed) {
  const ends = cornerEnds(p.shape);
  p.sides.forEach((s, i) => {
    if (ends[i].length !== 1) return;
    const e = ends[i][0];
    if (cornerAt(s, e) || !cornerAt(s, other(e)) || s.floor.length < 2 || s.pen === other(e)) return;
    turnSide(s, s.together);
  });
}

const BASE = 24;
const HOLDS = 27;
const isLazy = (f?: DrawnFloor) => f?.kind === "corner" && (/^(B?LS|EZR|SUSAN|LAZY)/i.test(f.code || "") || (!f.code && f.width >= 33 && f.width <= 36));
const plain = (f?: DrawnFloor) => f?.kind === "base" || f?.kind === "drawers" || f?.kind === "open";

/** Every wall gets its corner piece at every corner end, and its length counts the corner. */
function squareUp(p: Placed, say: Say) {
  const ends = cornerEnds(p.shape);
  const partner = (i: number, e: End): DrawnFloor | undefined => {
    const j = p.shape === "L" ? 1 - i : i === 1 ? (e === "left" ? 0 : 2) : 1;
    const f = p.sides[j] && endOf(p.sides[j], other(e));
    return f?.kind === "corner" ? f : undefined;
  };
  p.sides.forEach((s, i) => {
    const need = ends[i].filter((e) => !cornerAt(s, e) || (ends[i].length === 2 && s.floor.length === 1 && e === "right"));
    for (const e of need) {
      const mate = partner(i, e);
      const gap = s.length === undefined ? undefined : round2(s.length - total(s.floor));
      const f = endOf(s, e);
      if (gap !== undefined && gap < 15 && plain(f) && s.floor.length > 1) {
        // the wall is full, so its last cabinet runs into the corner
        const { code, ...rest } = f!;
        const width = Math.max(BASE, f!.width);
        s.floor.splice(e === "left" ? 0 : s.floor.length - 1, 1, { ...rest, kind: "corner", width, ...(code ? { code } : {}) });
        continue;
      }
      const width = isLazy(mate) ? mate!.width : BASE;
      putAt(s, e, { kind: "corner", width });
      // a fridge or a stove in the very corner: the wall grows by the corner we have to draw
      if (gap !== undefined && gap < 15) s.length = round2(s.length! + width);
    }
    // measured to the face of the other wall's cabinets: the corner was left out of the length
    if (s.length !== undefined) {
      const corner = ends[i].reduce((t, e) => t + (endOf(s, e)?.width ?? 0), 0);
      if (corner && Math.abs(total(s.floor) - corner - s.length) <= 1.5) s.length = total(s.floor);
    }
  });
  p.sides.forEach((s, i) => {
    for (const e of ends[i]) {
      const f = endOf(s, e)!;
      const mate = partner(i, e);
      if (e === "right" && mate && f.width > HOLDS && mate.width > HOLDS && !isLazy(f) && !isLazy(mate)) say(SAYS.corner);
    }
  });
}

// ---------------------------------------------------------------- wall cabinets

const middle = (list: Array<{ kind: string; width: number; window?: true }>, is: (p: { kind: string; window?: true }) => boolean): number | undefined => {
  let x = 0;
  for (const p of list) {
    if (is(p)) return x + p.width / 2;
    x += p.width;
  }
  return undefined;
};

/**
 * The hood hangs over the stove, and the window is near the sink. A list that says otherwise was
 * read the other way round, or leaves out the bare wall it starts with.
 */
function hangUp(s: Side, corner: End[]) {
  const up = s.upper;
  if (!up?.length) return;
  const wall = Math.max(wallOf(s), total(s.floor));
  const short = Math.max(0, round2(wall - total(up)));
  const start = (by: number, list = up) => (by > 0.1 ? [{ kind: "open" as const, width: round2(by) }, ...list] : list);
  const turned = [...up].reverse();
  const stove = middle(s.floor, (p) => p.kind === "range");
  const sink = middle(s.floor, (p) => p.kind === "sink");
  const miss = (list: typeof up) => {
    const hood = middle(list, (p) => p.kind === "hood");
    if (stove !== undefined && hood !== undefined) return Math.abs(stove - hood);
    const window = middle(list, (p) => !!p.window);
    return sink !== undefined && window !== undefined ? Math.max(0, Math.abs(sink - window) - 18) : 0;
  };
  if (miss(up) > 2) {
    const hood = middle(up, (p) => p.kind === "hood");
    const late = stove !== undefined && hood !== undefined ? round2(stove - hood) : 0;
    const ways = [start(short), turned, start(short, turned), ...(late > 0 && late <= short ? [start(late)] : [])];
    const best = ways.map((w) => ({ w, off: miss(w) })).sort((x, y) => x.off - y.off)[0];
    if (best.off <= 2) s.upper = best.w;
    return;
  }
  // the other wall's cabinets take the first 12 in of the corner, and the list leaves them out
  if (short >= 10 && short <= 16 && corner.includes("left") && up[0].kind !== "open" && miss(start(short)) <= 2) s.upper = start(short);
}

// ---------------------------------------------------------------- the whole kitchen

export interface Arranged {
  shape: KitchenShape;
  walls: number[];
  drawn: DrawnKitchen;
  window?: KitchenSpec["window"];
  upperHeight?: number;
  /** A hood on a floor plan that draws no wall cabinets. */
  hood?: true;
}

/** The peninsula drawn as a wall as well (a leg with no wall behind it): it is listed once. */
function withoutPeninsula(sides: Side[], pen: Record<string, unknown>, shape: unknown): Side[] {
  if (sides.length < 2) return sides;
  const named = sides.filter((s) => !/penin/.test(s.name));
  if (named.length && named.length < sides.length) return named;
  const max = /^one/i.test(str(shape, 20)) ? 1 : 2;
  const len = num(pen.length);
  if (sides.length <= max || len === undefined) return sides;
  const fits = sides.findIndex((s) => Math.abs(wallOf(s) - len) <= 6 || Math.abs(wallOf(s) - BASE - len) <= 6);
  return fits < 0 ? sides : sides.filter((_, i) => i !== fits);
}

/** A piece wider than any cabinet, with no code: the plan shows one box for several cabinets. */
const inBoxes = <T extends DrawnFloor | DrawnUpper>(p: T, max: number): T[] => (p.code || p.width <= max ? [p] : plainBoxes(p.width).map((b) => ({ ...p, width: b.width })));

/** The reader's `sides` as walls, or undefined when no wall's pieces could be read. `o` is the kitchen item as answered. */
export function arrange(o: Record<string, unknown>, say: Say): Arranged | undefined {
  const pen = obj(o.peninsula);
  const hasPen = !!pen && (num(pen.length) ?? 0) > 0;
  const lengths = (Array.isArray(o.walls) ? o.walls : []).map((w) => num(w));
  let sides = list(o.sides)
    .slice(0, 6)
    .map((s, i) => sideOf(s, i, say))
    .filter((s): s is Side => !!s && (s.floor.length > 0 || s.length !== undefined));
  if (sides.length === lengths.length) sides.forEach((s, i) => (s.length ??= (lengths[i] ?? 0) > 0 ? lengths[i] : undefined));
  if (hasPen) sides = withoutPeninsula(sides, pen!, o.shape);
  if (!sides.some((s) => s.floor.some((f) => f.kind !== "open" && f.kind !== "filler" && f.kind !== "corner"))) return undefined;

  for (const s of sides) {
    // one long stretch with no cabinets drawn in it
    s.floor = s.floor.flatMap((f) => (f.kind === "base" || f.kind === "drawers" || f.kind === "tall" ? inBoxes(f, 42) : [f]));
    s.upper = s.upper?.flatMap((u) => (u.kind === "wall" ? inBoxes(u, 48) : [u]));
  }

  if (hasPen) {
    const at = str(pen!.wall, 30).toLowerCase();
    const s = sides.find((x) => at && (x.name === at || x.name === `${at} wall`)) || sides[0];
    const end = str(pen!.end, 10).toLowerCase();
    if (end === "first" || end === "last") s.pen = (end === "first") !== s.turned ? "left" : "right";
    else s.pen = cornerAt(s, "right") && !cornerAt(s, "left") ? "left" : "right";
  }

  const placed = place(sides, o.shape, say);
  straighten(placed);
  const ends = cornerEnds(placed.shape);
  // a peninsula cannot leave from the corner of two walls
  if (placed.shape === "L") placed.sides.forEach((s, i) => s.pen && ends[i].includes(s.pen) && (s.pen = other(s.pen)));
  squareUp(placed, say);
  for (const s of placed.sides) {
    if (s.length === undefined || s.floor.some((f) => f.kind !== "corner")) continue;
    // the wall is there, its pieces are not readable
    s.floor.splice(cornerAt(s, "left") ? 1 : 0, 0, ...plainBoxes(round2(Math.max(0, s.length - total(s.floor)))));
    say(SAYS.wall(s.name));
  }
  placed.sides.forEach((s, i) => hangUp(s, ends[i]));
  for (const s of placed.sides) {
    const off = s.length === undefined ? 0 : round2(total(s.floor) - s.length);
    if (Math.abs(off) > 1) say(SAYS.sum(s.name, off));
  }

  let order = placed.sides;
  const drawn: DrawnKitchen = { walls: [] };
  if (hasPen && (placed.shape === "one-wall" || placed.shape === "L")) {
    // the peninsula leaves walls[0]: from its right end, or from its left end with peninsulaEnd
    const s = order.findIndex((x) => x.pen);
    if (s === 1) order = [order[1], order[0]];
    if (order[0].pen === "left") drawn.peninsulaEnd = "left";
    const floor = list(pen!.floor).map(floorPiece).filter((p): p is DrawnFloor => !!p);
    widths(floor, num(pen!.length), say);
    if (floor.length) drawn.peninsula = floor;
  }
  const unseen = order.some((s) => s.upper?.some((u) => u.kind === "wall")) ? [] : order.filter((s) => s.unsure);
  drawn.walls = order.map((s) => ({ floor: s.floor, ...(s.upper && !unseen.includes(s) ? { upper: s.upper.map(({ window: _w, ...u }) => u) } : {}) }));

  const isl = obj(o.island);
  if (isl && (num(isl.length) ?? 0) > 0) {
    const floor = list(isl.floor).map(floorPiece).filter((p): p is DrawnFloor => !!p);
    widths(floor, num(isl.length), say);
    if (turns(backOf(isl.back), "plan")) floor.reverse();
    // the top is a little longer than the cabinets: panels at the ends
    const short = round2(num(isl.length)! - total(floor));
    if (floor.length && short > 0.4 && short <= 6) floor.push({ kind: "filler", width: short });
    if (floor.length) drawn.island = floor;
  }

  const out: Arranged = { shape: placed.shape, walls: order.map((s) => s.length ?? total(s.floor)), drawn };
  if (unseen.some((s) => s.upper!.some((u) => u.kind === "hood"))) out.hood = true;
  const win = windowOf(order);
  if (win) out.window = win;
  const heights = order.flatMap((s) => (s.upper || []).filter((u) => u.kind === "wall" && [30, 36, 42].includes(u.height ?? 0)).map((u) => u.height!));
  const most = [...new Set(heights)].sort((a, b) => heights.filter((h) => h === b).length - heights.filter((h) => h === a).length)[0];
  if (most) out.upperHeight = most;
  return out;
}

/** The window to draw: the one over the sink, else the widest. */
function windowOf(sides: Side[]): KitchenSpec["window"] | undefined {
  const all: Array<Window & { wall: number }> = [];
  sides.forEach((s, wall) => {
    let x = 0;
    for (const u of s.upper || []) {
      if (u.window) all.push({ wall, at: x + u.width / 2, width: u.width });
      x += u.width;
    }
  });
  const sink = (w: { wall: number; at: number }) => Math.abs((middle(sides[w.wall].floor, (p) => p.kind === "sink") ?? -999) - w.at) < 24;
  const best = all.sort((a, b) => Number(sink(b)) - Number(sink(a)) || b.width - a.width)[0];
  return best && { wall: best.wall, width: Math.min(120, Math.max(12, best.width)) };
}

/** What the plan says it has, and the pieces do not show. */
const APPLIANCES: Array<["sink" | "dishwasher" | "range" | "fridge", string]> = [
  ["sink", "sink"],
  ["dishwasher", "dishwasher"],
  ["range", "stove"],
  ["fridge", "fridge"],
];

const canon = (code: string) => code.toUpperCase().replace(/[^A-Z0-9.]/g, "");

/** The kitchen with its drawn arrangement, or as it was when the pieces cannot be used. */
export function follow(k: KitchenSpec, a: Arranged, say: Say): KitchenSpec {
  const spec: KitchenSpec = { ...k };
  if (a.window) spec.window = a.window;
  if (a.hood) spec.appliances = { ...k.appliances, hood: true };
  if (a.upperHeight) spec.upperHeight = a.upperHeight;
  const walls = a.drawn.walls.map((w) => (w.upper ? { ...w, upper: w.upper.map((u) => (u.height === spec.upperHeight ? { ...u, height: undefined } : u)) } : w));
  const drawn = cleanDrawn({ ...a.drawn, walls }, spec);
  if (!drawn) {
    say(SAYS.unread);
    return k;
  }
  const out = withDrawn(spec, drawn);
  const size = (list: DrawnFloor[] | undefined, was: number) => (list?.length ? total(list) : was);
  if (out.island) {
    const was = out.island.length;
    out.island = { ...out.island, length: size(drawn.island, was) };
    if (Math.abs(out.island.length - was) > 1) say(SAYS.sum("island", out.island.length - was).replace("than the wall", "than the island"));
  }
  if (out.peninsula) {
    const was = out.peninsula.length;
    out.peninsula = { ...out.peninsula, length: size(drawn.peninsula, was) };
    if (Math.abs(out.peninsula.length - was) > 3) say(SAYS.sum("peninsula", out.peninsula.length - was).replace("than the wall", "than the peninsula"));
  }
  const gone = APPLIANCES.filter(([key]) => k.appliances[key] && !out.appliances[key]).map(([, name]) => name);
  if (gone.length) say(SAYS.missing(gone));
  const lost = unplaced(k.cabinets, drawn, out.uppers);
  if (lost.length) say(SAYS.codes(lost));
  return out;
}

/** Codes printed on the plan that no piece carries. Only when the pieces carry codes at all, or when nothing hangs on the walls. */
function unplaced(cabinets: CabinetCode[] | undefined, d: DrawnKitchen, uppers: boolean): string[] {
  const has = (list: Array<{ code?: string }>) => list.flatMap((p) => (p.code ? [canon(p.code)] : []));
  const floor = has([...d.walls.flatMap((w) => w.floor), ...(d.island || []), ...(d.peninsula || [])]);
  const upper = has(d.walls.flatMap((w) => w.upper || []));
  const out: string[] = [];
  const miss = (kinds: string[], pool: string[], always = false) => {
    if (!pool.length && !always) return;
    for (const c of (cabinets || []).filter((x) => kinds.includes(x.kind)))
      for (let n = 0; n < c.qty; n++) {
        const at = pool.findIndex((p) => p === canon(c.code) || p.startsWith(canon(c.code)) || canon(c.code).startsWith(p));
        if (at >= 0) pool.splice(at, 1);
        else if (!out.includes(c.code)) out.push(c.code);
      }
  };
  miss(["base", "tall"], floor);
  miss(["wall"], upper, !uppers);
  return out;
}
