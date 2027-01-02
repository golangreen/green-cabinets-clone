// Price my plans: a kitchen exactly as the plan draws it (KitchenSpec.drawn).
//
// Pure TypeScript (browser and Deno). Sizes are inches. No money in here.
//
// HOW A DRAWN KITCHEN IS WRITTEN
//
// Stand in the room and look at one wall. Its pieces are listed left to right.
// Every run of layout.ts goes left to right the same way, so piece x in a run is
// simply the width of everything to its left.
//
//   one-wall  walls[0]: left end and right end are open (or a side wall, KitchenSpec.stops).
//   L         walls[0]: its LEFT end is in the corner. walls[1]: its RIGHT end is in the corner.
//             (Face the corner: walls[1] is on your left hand, walls[0] on your right hand.)
//             Any L fits this, whichever wall has the sink: nothing is ever mirrored.
//   U         walls[0] left wall: its right end is in the corner. walls[1] middle wall: both ends.
//             walls[2] right wall: its left end is in the corner.
//   galley    walls[0], then walls[1] as you turn around and look at it, again left to right.
//   peninsula from the face of the cabinets on walls[0] to its free end. It leaves from the right
//             end of walls[0], or from the left end with `peninsulaEnd: "left"`. An L with a left
//             peninsula has its corner at the RIGHT end of walls[0] and the LEFT end of walls[1].
//   island    its cabinet side, left to right as you stand at it.
//
// CORNERS. A wall is measured to the corner, so both walls count the corner. Both lists say what it
// takes of their wall with a "corner" piece at that end, and a wall's pieces add up to its length:
//   blind corner cabinet   42 on the wall that holds the cabinet, 24 on the other one
//   lazy susan             36 on both walls
//   nothing in the corner  24 on both walls: counter on top, no cabinet
// A wall whose list has no "corner" piece at a corner end gets one of 24 in. wallEnds() says which
// ends are corners. At a peninsula the wall behind runs on, so there a "corner" piece is a choice.
//
// UPPER. Missing: we hang wall cabinets over the base cabinets ourselves, and they follow when a
// piece moves. Listed: exactly these, from the same left end as the floor pieces. They line up at
// the top. In a corner the cabinets of one wall go into it; the other list starts with 12 in open.

import type { Area, AreaLayout, CabinetCode, DrawnFloor, DrawnFloorKind, DrawnKitchen, DrawnUpper, DrawnUpperKind, DrawnWall, KitchenSpec, LeftOut, NkbaCheck, Piece, PieceKind, Run } from "./types.ts";
import {
  AISLE,
  BASE_DEPTH,
  BASE_HEIGHT,
  boundsOf,
  buildBase,
  buildUppers,
  butts,
  type Corner,
  COUNTER_DEPTH,
  COUNTER_HEIGHT,
  faceRects,
  fillBase,
  FRIDGE_DEPTH,
  type IslandFit,
  ISLAND_FRONT,
  type KGeo,
  kitchenGeo,
  type KitchenPlan,
  layoutArea,
  mergeFillers,
  nkbaChecks,
  PANEL_T,
  placeIsland,
  setCorners,
  type Slot,
  WALL_BOTTOM,
  WALL_DEPTH,
  WINDOW_HEAD,
  WINDOW_SILL,
  type WindowSpot,
  windowSpot,
} from "./layout.ts";
import { codeFronts, inchWords, parseCabinetCode } from "./codes.ts";
import { counterSpans, standsThrough } from "./spans.ts";

export interface DrawnKindInfo {
  /** Customer words. */
  name: string;
  /** Widths a customer can pick, inches. Any other width from a plan is kept as drawn. */
  widths: number[];
  /** The width a new one starts with. */
  width: number;
}

const steps = (from: number, to: number, by = 3) => Array.from({ length: Math.floor((to - from) / by) + 1 }, (_, i) => from + i * by);

export const DRAWN_FLOOR: Record<DrawnFloorKind, DrawnKindInfo> = {
  base: { name: "Cabinet with doors", widths: steps(9, 48), width: 24 },
  drawers: { name: "Drawers", widths: steps(12, 42), width: 24 },
  sink: { name: "Sink", widths: steps(24, 48), width: 36 },
  corner: { name: "Corner cabinet", widths: [24, 33, 36, 39, 42, 45, 48], width: 36 },
  dishwasher: { name: "Dishwasher", widths: [18, 24], width: 24 },
  range: { name: "Stove", widths: [20, 24, 30, 36, 48, 60], width: 30 },
  fridge: { name: "Fridge", widths: [24, 30, 33, 36, 42, 48], width: 36 },
  tall: { name: "Tall pantry", widths: steps(12, 36), width: 24 },
  oven: { name: "Wall oven cabinet", widths: [24, 27, 30, 33, 36], width: 30 },
  open: { name: "Open space", widths: steps(3, 96), width: 24 },
  filler: { name: "Filler", widths: [0.75, 1, 1.5, 2, 2.5, 3, 4, 5, 6], width: 3 },
};

export const DRAWN_UPPER: Record<DrawnUpperKind, DrawnKindInfo> = {
  wall: { name: "Wall cabinet", widths: steps(9, 42), width: 30 },
  hood: { name: "Hood", widths: [24, 30, 36, 42, 48, 60], width: 30 },
  open: { name: "Open space", widths: steps(3, 96), width: 24 },
  filler: { name: "Filler", widths: [0.75, 1, 1.5, 2, 2.5, 3, 4, 5, 6], width: 3 },
};

/** The `wall` number drawnCheck uses for the island and the peninsula (walls are 0, 1, 2). */
export const DRAWN_ISLAND = -1;
export const DRAWN_PENINSULA = -2;

/** What a wall's end meets: another wall of cabinets, a side wall, a peninsula, or nothing. */
export type WallEnd = "corner" | "wall" | "peninsula" | "open";


const EPS = 0.05;
/** A leftover up to this is a filler strip; more is bare wall. */
const STRIP = 6;
/** A corner piece wider than this holds a cabinet on its wall; 24 is only the other wall's depth. */
const HOLDS = 27;
/** Both walls at least this: a lazy susan. */
const LAZY = 33;
const MAX_PIECES = 30;
const MAX_WIDTH = 120;
const MAX_OPEN = 480;
const round2 = (v: number) => Math.round(v * 100) / 100;
const sumOf = (list: Array<{ width: number }>) => round2(list.reduce((t, p) => t + p.width, 0));
const inches = (v: number) => `${inchWords(Math.round(Math.abs(v) * 8) / 8)} in`;

// ---------------------------------------------------------------- the frame: which wall, which end

/** The peninsula leaves from the left end of the main wall. */
const leftPeninsula = (k: KitchenSpec) => !!k.peninsula && k.drawn?.peninsulaEnd === "left" && (k.shape === "one-wall" || k.shape === "L");

/** Wall cabinets seen in a mirror: they still start at the left end of the floor pieces. */
function turnUpper(w: DrawnWall): DrawnUpper[] {
  const list = [...w.upper!].reverse();
  const short = round2(sumOf(w.floor) - sumOf(list));
  return list.length && short > 0 ? [{ kind: "open", width: short }, ...list] : list;
}

/** The same kitchen seen in a mirror: a left peninsula is built as a right one and turned back (reflect). */
function mirrorSpec(k: KitchenSpec): KitchenSpec {
  const turn = <T>(list: T[]) => [...list].reverse();
  const out: KitchenSpec = { ...k };
  if (k.stops) out.stops = { left: k.stops.right, right: k.stops.left };
  if (k.drawn) {
    const { peninsulaEnd: _end, ...d } = k.drawn;
    out.drawn = { ...d, walls: d.walls.map((w) => ({ floor: turn(w.floor), ...(w.upper ? { upper: turnUpper(w) } : {}) })) };
    if (d.island) out.drawn.island = turn(d.island);
  }
  return out;
}

/** The ends of every wall, in the order of KitchenSpec.walls. */
export function wallEnds(k: KitchenSpec): Array<{ left: WallEnd; right: WallEnd }> {
  const flip = leftPeninsula(k);
  const g = kitchenGeo(flip ? mirrorSpec(k) : k);
  const ends = g.runs.slice(0, g.nWall).map((_, r): { left: WallEnd; right: WallEnd } => ({
    left: g.cornerLo[r] ? "corner" : g.stopLo[r] ? "wall" : "open",
    right: g.pen !== undefined && r === g.main ? "peninsula" : g.cornerHi[r] ? "corner" : g.stopHi[r] ? "wall" : "open",
  }));
  return flip ? ends.map((e) => ({ left: e.right, right: e.left })) : ends;
}

// ---------------------------------------------------------------- cleaning

const CODE_OK = /[^A-Za-z0-9 .,/"'#()+&-]/g;

function cleanCode(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const c = v.replace(CODE_OK, "").replace(/\s+/g, " ").trim().slice(0, 24);
  return c || undefined;
}

function cleanWidth(v: unknown, max: number): number | undefined {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return round2(Math.min(max, n));
}

const between = (v: unknown, lo: number, hi: number): number | undefined => {
  const n = Number(v);
  return v !== null && v !== undefined && Number.isFinite(n) && n >= lo && n <= hi ? round2(n) : undefined;
};

function cleanFloor(raw: unknown): DrawnFloor[] | undefined {
  if (!Array.isArray(raw) || raw.length > MAX_PIECES) return undefined;
  const out: DrawnFloor[] = [];
  for (const p of raw) {
    if (!p || typeof p !== "object") return undefined;
    const o = p as Record<string, unknown>;
    const kind = o.kind as DrawnFloorKind;
    if (typeof kind !== "string" || !Object.prototype.hasOwnProperty.call(DRAWN_FLOOR, kind)) return undefined;
    const width = cleanWidth(o.width, kind === "open" ? MAX_OPEN : MAX_WIDTH);
    if (width === undefined) return undefined;
    const f: DrawnFloor = { kind, width };
    const code = cleanCode(o.code);
    if (code) f.code = code;
    const depth = between(o.depth, 6, 36);
    if (depth !== undefined) f.depth = depth;
    out.push(f);
  }
  return out;
}

function cleanUpper(raw: unknown): DrawnUpper[] | undefined {
  if (!Array.isArray(raw) || raw.length > MAX_PIECES) return undefined;
  const out: DrawnUpper[] = [];
  for (const p of raw) {
    if (!p || typeof p !== "object") return undefined;
    const o = p as Record<string, unknown>;
    const kind = o.kind as DrawnUpperKind;
    if (typeof kind !== "string" || !Object.prototype.hasOwnProperty.call(DRAWN_UPPER, kind)) return undefined;
    const width = cleanWidth(o.width, kind === "open" ? MAX_OPEN : MAX_WIDTH);
    if (width === undefined) return undefined;
    const u: DrawnUpper = { kind, width };
    const height = between(o.height, 6, 72);
    if (height !== undefined) u.height = height;
    const code = cleanCode(o.code);
    if (code) u.code = code;
    out.push(u);
  }
  return out;
}

const lazyCode = (f?: DrawnFloor) => !!f?.code && /^(B?LS|EZR|SUSAN|LAZY)/i.test(f.code);
const blindCode = (f?: DrawnFloor) => !!f?.code && /^(BBC|BLB|BC|BB|CB)/i.test(f.code);
/** A corner piece that is a lazy susan: its other leaf stands on the other wall. */
const isLazy = (f: DrawnFloor) => lazyCode(f) || (!blindCode(f) && f.width >= LAZY && f.width <= 36);

/** Corner pieces only where a corner is, and one at every corner end. */
function squareCorners(walls: DrawnWall[], k: KitchenSpec) {
  const ends = wallEnds(k);
  const added: Array<{ left?: DrawnFloor; right?: DrawnFloor }> = walls.map(() => ({}));
  walls.forEach((w, r) => {
    const { left, right } = ends[r];
    const canHold = (i: number) => (i === 0 && (left === "corner" || left === "peninsula")) || (i === w.floor.length - 1 && (right === "corner" || right === "peninsula"));
    w.floor = w.floor.map((f, i) => {
      if (f.kind !== "corner") return f;
      if (canHold(i)) return f.width < BASE_DEPTH ? { ...f, width: BASE_DEPTH } : f;
      return { ...f, kind: "base" as const };
    });
    const missing = (): DrawnFloor => ({ kind: "corner", width: BASE_DEPTH });
    if (left === "corner" && w.floor[0]?.kind !== "corner") w.floor.unshift((added[r].left = missing()));
    // one piece cannot stand in both corners of a U's middle wall
    const shared = left === "corner" && w.floor.length === 1;
    if (right === "corner" && (shared || w.floor[w.floor.length - 1]?.kind !== "corner")) w.floor.push((added[r].right = missing()));
  });
  // a lazy susan read on one wall only takes the same room on the other
  for (const [a, b] of joints(k)) {
    const A = walls[a].floor[walls[a].floor.length - 1];
    const B = walls[b].floor[0];
    if (added[a].right && !added[b].left && isLazy(B)) A.width = B.width;
    if (added[b].left && !added[a].right && isLazy(A)) B.width = A.width;
  }
}

/** Wall pairs that meet: the right end of the first is the left end of the second. */
export function joints(k: KitchenSpec): Array<[number, number]> {
  if (k.shape === "L") return leftPeninsula(k) ? [[0, 1]] : [[1, 0]];
  if (k.shape === "U") return [[0, 1], [1, 2]];
  return [];
}

/** Untrusted input to a safe drawn kitchen for `k`, or undefined when it cannot be used. */
export function cleanDrawn(raw: unknown, k: KitchenSpec): DrawnKitchen | undefined {
  if (!raw || typeof raw !== "object" || !k || !Array.isArray(k.walls)) return undefined;
  const o = raw as Record<string, unknown>;
  const count = k.shape === "one-wall" ? 1 : k.shape === "U" ? 3 : k.shape === "L" || k.shape === "galley" ? 2 : 0;
  if (!Array.isArray(o.walls) || o.walls.length !== count || k.walls.length < count) return undefined;
  const walls: DrawnWall[] = [];
  for (const w of o.walls) {
    if (!w || typeof w !== "object") return undefined;
    const floor = cleanFloor((w as Record<string, unknown>).floor);
    if (!floor) return undefined;
    const wall: DrawnWall = { floor };
    const up = (w as Record<string, unknown>).upper;
    if (up !== undefined && up !== null) {
      const upper = cleanUpper(up);
      if (!upper) return undefined;
      wall.upper = upper;
    }
    walls.push(wall);
  }
  if (!walls.some((w) => w.floor.some((f) => f.kind !== "open" && f.kind !== "filler" && f.kind !== "corner"))) return undefined;
  const out: DrawnKitchen = { walls };
  if (k.peninsula && (k.shape === "one-wall" || k.shape === "L") && o.peninsulaEnd === "left") out.peninsulaEnd = "left";
  squareCorners(walls, { ...k, drawn: out });
  if (walls.some((w) => w.floor.length > MAX_PIECES + 2 || sumOf(w.floor) > 960)) return undefined;
  // An island or a peninsula list that is no good is left out: we fill it ourselves. An empty one
  // says that there is none (our own plan had no room for it).
  const side = (v: unknown) => {
    const list = cleanFloor(v);
    return list && (!list.length || list.some((f) => f.kind !== "open")) ? list : undefined;
  };
  const island = k.island ? side(o.island) : undefined;
  if (island) out.island = island.map((f) => (f.kind === "corner" ? { ...f, kind: "base" as const } : f));
  const pen = k.peninsula && (k.shape === "one-wall" || k.shape === "L") ? side(o.peninsula) : undefined;
  if (pen) out.peninsula = pen.map((f, i) => (f.kind === "corner" && i > 0 ? { ...f, kind: "base" as const } : f));
  return out;
}

/** True when the kitchen has a drawn arrangement layoutArea follows. */
export function usesDrawn(k: KitchenSpec | undefined): boolean {
  return !!k?.drawn && !!cleanDrawn(k.drawn, k);
}

// ---------------------------------------------------------------- lining the pieces up

interface Line {
  /** Cabinet run length: the wall without the bare floor at an open end. */
  len: number;
  /** Bare floor left out at each end. */
  lead: number;
  trail: number;
  /** The pieces left to right, x from the start of the run. */
  items: Array<{ f: DrawnFloor; x: number }>;
  /** Where the wall cabinet list starts, from the start of the run. */
  upAt: number;
  /** Inches the pieces are over (+) or under (-) the wall. */
  off: number;
}

/** What fills a leftover: a filler strip, or bare wall when it is wide. */
const leftover = (d: number): DrawnFloor => ({ kind: d <= STRIP ? "filler" : "open", width: round2(d) });

/** Where the last wall cabinet of a list ends. */
function reach(list: DrawnUpper[] = []): number {
  let n = list.length;
  while (n > 0 && list[n - 1].kind === "open") n--;
  return sumOf(list.slice(0, n));
}

function lineUp(w: DrawnWall, wall: number, ends: { left: WallEnd; right: WallEnd }): Line {
  const list = w.floor.map((f) => ({ ...f }));
  const off = round2(sumOf(list) - wall);
  let upAt = 0;
  if (off < -0.01) {
    const d = -off;
    if (ends.right === "open") list.push({ kind: "open", width: d });
    else if (ends.left === "open") {
      list.unshift({ kind: "open", width: d });
      upAt = d;
    } else {
      // between two fixed ends: beside the right end, before its corner cabinet
      const last = list[list.length - 1];
      list.splice(last?.kind === "corner" && ends.right !== "wall" ? list.length - 1 : list.length, 0, leftover(d));
    }
  }
  // wall cabinets that reach past the floor pieces at an open end: bare floor under them
  const past = round2(upAt + reach(w.upper) - sumOf(list));
  if (past > 0.01 && ends.right === "open") list.push({ kind: "open", width: past });
  const full = sumOf(list);
  // bare floor at an open end is not part of the run, unless wall cabinets hang over it
  let u0 = full;
  let u1 = 0;
  let x = upAt;
  for (const u of w.upper || []) {
    if (u.kind !== "open") {
      u0 = Math.min(u0, x);
      u1 = Math.max(u1, x + u.width);
    }
    x += u.width;
  }
  const bare = (from: DrawnFloor[]) => {
    let t = 0;
    for (const f of from) {
      if (f.kind !== "open") break;
      t += f.width;
    }
    return round2(t);
  };
  const lead = ends.left === "open" ? Math.max(0, round2(Math.min(bare(list), u0))) : 0;
  const trail = ends.right === "open" ? Math.max(0, round2(Math.min(bare([...list].reverse()), full - lead, full - u1))) : 0;
  const len = Math.max(0, round2(full - lead - trail));
  const items: Line["items"] = [];
  x = -lead;
  for (const f of list) {
    const a = Math.max(0, x);
    const b = Math.min(len, x + f.width);
    if (b - a > 0.001) items.push({ f: b - a < f.width - 0.001 ? { ...f, width: round2(b - a) } : f, x: round2(a) });
    x = round2(x + f.width);
  }
  return { len, lead, trail, items, upAt: round2(upAt - lead), off };
}

// ---------------------------------------------------------------- pieces

/** What the printed code says, when it is the same kind of thing and size as the piece. */
function codeOf(f: { code?: string; width: number }, kinds: Array<CabinetCode["kind"]>): CabinetCode | undefined {
  if (!f.code) return undefined;
  try {
    const c = parseCabinetCode(f.code);
    return c && kinds.includes(c.kind) && Math.abs(c.width - f.width) <= 1.01 ? c : undefined;
  } catch {
    return undefined;
  }
}

type Draft = Omit<Piece, "id" | "x">;

const printed = (code: string) => code.toUpperCase().replace(/\s+/g, " ").trim();
const num = (v: number) => String(round2(v));

/** A floor piece as the layout writes it. Corner, open and filler pieces are handled where they stand. */
function floorPiece(f: DrawnFloor, top: number, ceiling: number): Draft {
  const w = f.width;
  const box = (kind: PieceKind, label: string, doors: number, drawers: number, over: Partial<Draft> = {}): Draft => ({ kind, width: w, height: BASE_HEIGHT, depth: f.depth ?? BASE_DEPTH, elevation: 0, doors, drawers, label, ...over });
  switch (f.kind) {
    case "drawers": {
      const c = codeOf(f, ["base"]);
      const fronts = c ? codeFronts(c) : undefined;
      return box("drawer-base", c ? printed(f.code!) : `DB${num(w)}`, 0, fronts && fronts.doors === 0 && fronts.drawers > 0 ? fronts.drawers : 3);
    }
    case "sink": {
      const c = codeOf(f, ["base"]);
      return box("sink-base", c ? printed(f.code!) : `SB${num(w)}`, w >= 24 ? 2 : 1, 0);
    }
    case "dishwasher":
      return box("dishwasher", `DW${num(w)}`, 0, 0, { depth: BASE_DEPTH, appliance: true });
    case "range":
      return box("range", `R${num(w)}`, 0, 0, { height: COUNTER_HEIGHT, depth: 25, appliance: true });
    case "fridge":
      return box("fridge", `REF${fridgeSize(w)}`, 0, 0, { height: 70, depth: FRIDGE_DEPTH, appliance: true });
    case "tall":
    case "oven": {
      const c = codeOf(f, ["tall", "appliance"]);
      const coded = c?.kind === "tall" ? c : undefined;
      const h = coded?.height && coded.height >= 60 ? Math.min(ceiling, coded.height) : top;
      const d = f.depth ?? (coded?.depth && coded.depth >= 9 && coded.depth <= 30 ? coded.depth : BASE_DEPTH);
      const label = coded ? printed(f.code!) : `${f.kind === "oven" ? "OV" : "TP"}${num(w)}${num(d)}${Math.round(h)}`;
      if (f.kind === "oven") return box("tall", /^O/.test(label) ? label : `OV${num(w)}${num(d)}${Math.round(h)}`, 2, 2, { height: h, depth: d });
      return box("tall", label, (w >= 24 ? 2 : 1) * (h > 84 ? 2 : 1), 0, { height: h, depth: d });
    }
    default: {
      const c = codeOf(f, ["base"]);
      const fronts = c ? codeFronts(c) : undefined;
      return box("base", c ? printed(f.code!) : `B${num(w)}`, fronts ? fronts.doors : w >= 24 ? 2 : 1, fronts ? fronts.drawers : 1);
    }
  }
}

/** The fridge that stands in an opening `w` wide (the opening is up to an inch wider). */
const fridgeSize = (w: number) => Math.floor(w + 0.01);

/** A strip written with a panel code (the finished panel beside a fridge). */
const panelCode = (f: DrawnFloor) => (f.code && f.width <= 3 && /^(REP|RP|FP|BP|TEP|FEP|BEP|EP|TDE|BDE|PANEL|PNL)/i.test(f.code) ? f.code : undefined);

const put = (run: Run, p: Draft, x: number, width = p.width) => run.pieces.push({ id: "", ...p, x: round2(x), width: round2(width) });

const stands = (f?: DrawnFloor) => f?.kind === "fridge" || f?.kind === "tall" || f?.kind === "oven";

/** The floor pieces of one run. `corner` tells which ends are corners and what stands in them. */
function buildFloor(run: Run, line: Line, r: number, corners: Corner[], top: number, ceiling: number) {
  const L = run.length;
  const strip = (x: number, w: number, tall: boolean, code?: string) => {
    if (w < 0.5 - 1e-6) return;
    const height = tall ? top : BASE_HEIGHT;
    if (code) return put(run, { kind: "end-panel", width: w, height, depth: BASE_DEPTH, elevation: 0, doors: 0, drawers: 0, label: tall ? `REP${BASE_DEPTH}${Math.round(height)}` : `BEP${BASE_DEPTH}` }, x);
    put(run, { kind: "filler", width: w, height, depth: BASE_DEPTH, elevation: 0, doors: 0, drawers: 0, label: `F${Math.round(w)}` }, x);
  };
  const gaps: Array<[number, number]> = [];
  line.items.forEach(({ f, x }, i) => {
    const w = f.width;
    if (f.kind === "corner") {
      const atStart = i === 0 && (line.items.length > 1 || corners.some((c) => (c.owner === r && c.ownerEnd === "lo") || (c.ret === r && c.retEnd === "lo")));
      const end = atStart ? "lo" : "hi";
      const c = corners.find((q) => (q.owner === r && q.ownerEnd === end) || (q.ret === r && q.retEnd === end));
      if (c && c.owner === r && c.ownerEnd === end && c.width > 0) {
        const lazy = c.type === "LS";
        put(run, { kind: "corner-base", width: w, height: BASE_HEIGHT, depth: BASE_DEPTH, elevation: 0, doors: 1, drawers: lazy ? 0 : 1, label: `${c.type}${num(w)}` }, atStart ? 0 : L - w);
        return;
      }
      // the other wall's cabinet stands in the corner: what is past its face is the second leaf or a strip
      const past = round2(w - BASE_DEPTH);
      if (past <= 0.25) return;
      const from = atStart ? BASE_DEPTH : L - w;
      if (c?.type === "LS") put(run, { kind: "base", width: past, height: BASE_HEIGHT, depth: BASE_DEPTH, elevation: 0, doors: 1, drawers: 0, label: `LS${num(c.width)}` }, from);
      else strip(from, past, false);
      return;
    }
    if (f.kind === "open") {
      if (w >= 1) gaps.push([x, round2(x + w)]);
      return;
    }
    if (f.kind === "filler") {
      const near = [line.items[i - 1]?.f, line.items[i + 1]?.f].filter(Boolean);
      const code = panelCode(f);
      const c = codeOf(f, ["filler", "panel"]);
      const tall = code ? near.some(stands) || (c?.height ?? 0) >= 60 : (c?.height ?? 0) >= 60 || (near.length > 0 && near.every(stands));
      strip(x, w, tall, code);
      return;
    }
    put(run, floorPiece(f, top, ceiling), x);
  });
  if (gaps.length) run.gaps = gaps;
}

/** The wall cabinets exactly as listed. `past`: inches at the left end where the other wall's cabinet already hangs in the corner. */
function buildListed(run: Run, list: DrawnUpper[], at: number, ends: { left: WallEnd; right: WallEnd }, top: number, ceiling: number, past = 0) {
  const L = run.length;
  const usual = round2(top - WALL_BOTTOM);
  if (usual <= 0) return;
  const floor = run.pieces.filter((p) => p.elevation < 1);
  let x = at;
  for (const u of list) {
    const from = Math.max(x, past);
    const cut = from - x;
    // the wall ends here (drawnCheck says that the list is too long)
    const w = round2(Math.min(u.width, L - x) - cut);
    x = round2(x + u.width);
    if (u.kind === "open" || w < 0.5 || (cut > 0 && u.kind === "wall" && w < MIN_BOX)) continue;
    const mid = from + w / 2;
    const under = floor.find((p) => mid > p.x && mid < p.x + p.width);
    const over = (p: Piece) => Math.min(from + w, p.x + p.width) - Math.max(from, p.x) > 1;
    if (u.kind === "hood") {
      put(run, { kind: "hood", width: w, height: top - 66, depth: 20, elevation: 66, doors: 0, drawers: 0, label: `HOOD${Math.round(w)}`, appliance: true }, from);
      continue;
    }
    const c = codeOf({ ...u, width: w }, ["wall", "filler"]);
    const asked = u.height ?? (c?.kind === "wall" ? c.height : undefined);
    const fridge = under?.kind === "fridge" ? under : undefined;
    // wall cabinets line up at the top; a taller one than usual keeps its bottom and reaches higher
    const h = fridge ? Math.min(Math.max(12, top - 72), asked ?? Infinity) : Math.min(asked ?? usual, ceiling - WALL_BOTTOM);
    const elevation = round2(Math.max(WALL_BOTTOM, top - h));
    const depth = fridge ? BASE_DEPTH : c?.depth && c.depth >= 9 && c.depth <= 27 ? c.depth : WALL_DEPTH;
    // nothing hangs where a full-height cabinet stands
    if (floor.some((p) => standsThrough(p) && p.kind !== "fridge" && p.elevation + p.height > elevation + 1 && over(p) && p.width > 2)) continue;
    const size = { width: w, height: round2(h), depth, elevation };
    if (u.kind === "filler") {
      if (w >= 0.5 - 1e-6) put(run, { kind: "filler", ...size, doors: 0, drawers: 0, label: `F${Math.round(w)}` }, from);
      continue;
    }
    const corner = (ends.left === "corner" && from < 0.5) || (ends.right === "corner" && from + w > L - 0.5);
    const tail = fridge ? String(BASE_DEPTH) : "";
    const label = c?.kind === "wall" ? printed(u.code!) : `${corner ? "WBC" : "W"}${num(w)}${Math.round(h)}${tail}`;
    const fronts = c?.kind === "wall" ? codeFronts(c).doors : w >= 24 ? 2 : 1;
    put(run, { kind: corner ? "corner-wall" : "wall", ...size, doors: corner ? 1 : fronts, drawers: 0, label }, from);
  }
}

// ---------------------------------------------------------------- the kitchen

const slotOf = (r: number, p: Piece): Slot => ({ run: r, from: p.x, to: round2(p.x + p.width) });

/** The corner of two walls from what each says it takes. `a` ends in it, `b` starts in it. */
function cornerOf(a: { run: number; f?: DrawnFloor }, b: { run: number; f?: DrawnFloor; extra?: number }, usual: Corner | undefined): Corner {
  const wa = a.f?.width ?? BASE_DEPTH;
  const wb = b.f ? (b.extra ?? 0) + b.f.width : BASE_DEPTH;
  const hold = (own: "a" | "b", type: Corner["type"], width: number, retWidth: number, closed = false): Corner => ({
    owner: own === "a" ? a.run : b.run,
    ownerEnd: own === "a" ? "hi" : "lo",
    ret: own === "a" ? b.run : a.run,
    retEnd: own === "a" ? "lo" : "hi",
    type,
    width: round2(width),
    retWidth: round2(retWidth),
    ...(closed ? { closed: true } : {}),
  });
  const first: "a" | "b" = usual ? (usual.owner === a.run ? "a" : "b") : "a";
  const wide = Math.max(wa, wb);
  const small = [blindCode(a.f), blindCode(b.f)];
  if (wide <= HOLDS && !small[0] && !small[1]) return hold(first, "BBC", 0, 3, true);
  if (wide <= HOLDS) return hold(small[0] ? "a" : "b", "BBC", small[0] ? wa : wb, 3);
  const coded = [lazyCode(a.f), lazyCode(b.f)];
  if (coded[0] || coded[1] || (Math.min(wa, wb) >= LAZY && !blindCode(a.f) && !blindCode(b.f))) {
    const own = coded[0] === coded[1] ? first : coded[0] ? "a" : "b";
    return hold(own, "LS", own === "a" ? wa : wb, Math.max(0, (own === "a" ? wb : wa) - BASE_DEPTH));
  }
  const own = Math.abs(wa - wb) < 0.01 ? first : wa > wb ? "a" : "b";
  return hold(own, "BBC", wide, 3);
}

/** The kitchen laid out exactly as drawn. */
export function layDrawn(area: Area, k: KitchenSpec): AreaLayout {
  const drawn = cleanDrawn(k.drawn, k);
  if (!drawn) return layoutArea({ ...area, kind: "kitchen", kitchen: { ...k, drawn: undefined } });
  const spec: KitchenSpec = { ...k, drawn };
  // an empty list: there is none, whatever size was asked for
  if (drawn.island && !drawn.island.length) delete spec.island;
  if (drawn.peninsula && !drawn.peninsula.length) delete spec.peninsula;
  const layout = leftPeninsula(spec) ? reflect(build(area, mirrorSpec(spec))) : build(area, spec);
  layout.leftOut = missingOf(k, layout);
  return layout;
}

/** What was asked for and is not in the drawn kitchen, as the planner says it. */
function missingOf(k: KitchenSpec, layout: AreaLayout): LeftOut[] {
  const has = (kind: PieceKind) => layout.runs.some((r) => r.pieces.some((p) => p.kind === kind));
  const app = k.appliances || ({} as KitchenSpec["appliances"]);
  const out: LeftOut[] = [];
  if (app.sink && !has("sink-base")) out.push("sink");
  if (app.dishwasher && !has("dishwasher")) out.push("dishwasher");
  if (app.range && !has("range")) out.push("range");
  if (app.fridge && !has("fridge")) out.push("fridge");
  if (layout.runs.reduce((t, r) => t + r.pieces.filter((p) => p.kind === "tall").length, 0) < Math.min(4, Math.round(Number(k.tallUnits) || 0))) out.push("tall");
  if (k.island && !layout.runs.some((r) => r.island && !r.peninsula)) out.push("island");
  if (k.peninsula && (k.shape === "one-wall" || k.shape === "L") && !layout.runs.some((r) => r.peninsula)) out.push("peninsula");
  return out;
}

function build(area: Area, k: KitchenSpec): AreaLayout {
  const d = k.drawn!;
  const ends = wallEnds(k);
  const usual = kitchenGeo(k).corners;
  const lines = d.walls.map((w, r) => lineUp(w, Math.max(0, Number(k.walls[r]) || 0), ends[r]));
  const has = (kind: DrawnFloorKind) => [...d.walls.map((w) => w.floor), d.island || [], d.peninsula || []].some((l) => l.some((f) => f.kind === kind));
  const talls = d.walls.reduce((t, w) => t + w.floor.filter((f) => f.kind === "tall" || f.kind === "oven").length, 0);
  const hooded = d.walls.some((w) => w.upper?.some((u) => u.kind === "hood"));
  // the checks look at what the plan shows
  const spec: KitchenSpec = {
    ...k,
    walls: lines.map((l) => l.len),
    tallUnits: Math.min(4, talls),
    appliances: { ...k.appliances, sink: has("sink"), dishwasher: has("dishwasher"), range: has("range"), fridge: has("fridge"), hood: !!k.appliances?.hood || hooded },
  };
  const pen = d.peninsula;
  const penLen = pen ? sumOf(trimEnd(pen)) : 0;
  if (k.peninsula && pen) spec.peninsula = { ...k.peninsula, length: penLen };
  const g = kitchenGeo(spec);
  const { runs } = g;
  const ceiling = k.ceiling || 96;

  // corners as the two walls say
  const entry = (r: number, end: "left" | "right") => {
    const items = lines[r].items;
    const f = (end === "left" ? items[0] : items[items.length - 1])?.f;
    return f?.kind === "corner" ? f : undefined;
  };
  const corners: Corner[] = joints(k).map(([a, b]) =>
    cornerOf({ run: a, f: entry(a, "right") }, { run: b, f: entry(b, "left") }, usual.find((c) => (c.owner === a && c.ret === b) || (c.owner === b && c.ret === a))),
  );
  if (g.pen !== undefined) {
    const main = entry(0, "right");
    const leaf = pen?.[0]?.kind === "corner" ? pen[0] : undefined;
    const c = main && cornerOf({ run: 0, f: main }, { run: g.pen, f: leaf, extra: BASE_DEPTH }, { owner: 0 } as Corner);
    // the wall's cabinets run on behind the peninsula when no corner piece is drawn
    corners.push(c && c.owner === 0 ? c : { owner: 0, ownerEnd: "hi", ret: g.pen, retEnd: "lo", type: "BBC", width: 0, retWidth: 0 });
  }
  setCorners(g, corners);

  // two facing walls: each keeps its place along the room, and an island between them has its walkways
  if (g.shape === "galley") {
    const long = Math.max(...lines.map((l) => l.len + l.lead + l.trail));
    const back = k.across ?? (g.island ? 2 * (COUNTER_DEPTH + AISLE) + g.island.depth : runs[1].origin[1]);
    runs[0].origin = [lines[0].lead, 0];
    runs[1].origin = [round2(long - lines[1].lead), round2(back)];
  }

  lines.forEach((line, r) => buildFloor(runs[r], line, r, corners, g.top, ceiling));
  if (g.pen !== undefined) {
    const run = runs[g.pen];
    if (pen) buildSide(run, trimEnd(pen), BASE_DEPTH, corners, g.pen, g.top, ceiling);
    else buildBase(g, { talls: [], cost: 0 }, run, g.pen);
  }

  const plan = planOf(g);
  const spots = lines.map((line, r) => (g.window?.run === r ? windowOn(g, plan, line, d.walls[r]) : undefined));
  const spot = spots.find(Boolean);
  // the wall that runs into a corner first: what hangs there keeps the corner
  const into = joints(k);
  for (const r of into.length === 1 ? into[0] : lines.keys()) {
    const list = d.walls[r].upper;
    const other = into.find(([, b]) => b === r)?.[0];
    const taken = other !== undefined && runs[other].pieces.some((p) => p.elevation >= 1 && p.kind !== "hood" && p.x + p.width > runs[other].length - WALL_DEPTH + 1);
    if (list) buildListed(runs[r], list, lines[r].upAt, ends[r], g.top, ceiling, taken ? WALL_DEPTH : 0);
    else if (k.uppers) hang(g, plan, r, spots[r]);
  }

  runs.forEach((run, r) => {
    const L = run.length;
    if (r === g.pen) {
      if (run.pieces.length && L > COUNTER_DEPTH + 1) run.counter = { from: COUNTER_DEPTH, to: L, depth: g.penSpec!.depth };
      run.finishedEnds = run.pieces.length ? ["end"] : [];
      return;
    }
    const low = run.pieces.filter((p) => p.elevation < 1 && p.kind !== "end-panel" && !standsThrough(p));
    if (low.length) {
      const deep = Math.max(...low.filter((p) => p.kind !== "filler" || low.every((q) => q.kind === "filler")).map((p) => (p.kind === "range" ? BASE_DEPTH : p.depth)));
      run.counter = { from: Math.min(...low.map((p) => p.x)), to: round2(Math.max(...low.map((p) => p.x + p.width))), depth: round2(deep + COUNTER_DEPTH - BASE_DEPTH) };
      if (butts(corners, r, "lo")) run.counter.from = 0;
      if (butts(corners, r, "hi")) run.counter.to = L;
    }
    const shows: Array<"start" | "end"> = [];
    if (!g.cornerLo[r] && !g.stopLo[r]) shows.push("start");
    if ((!g.cornerHi[r] && !g.stopHi[r]) || (g.pen !== undefined && r === g.main)) shows.push("end");
    run.finishedEnds = run.pieces.length ? shows : [];
  });

  let island: IslandFit | undefined;
  if (g.island) {
    const list = d.island && trimEnd([...trimEnd(d.island)].reverse()).reverse();
    const run = standIsland(g, runs, list ? sumOf(list) : g.island.length, k.across);
    if (list) buildSide(run, list, 0, [], runs.length, g.top, ceiling);
    else fillBase(run, 0, run.length);
    runs.push(run);
    island = { run, asked: run.length, got: run.length };
  }

  for (const run of runs) {
    run.pieces.sort((a, b) => (a.elevation < 1 ? 0 : 1) - (b.elevation < 1 ? 0 : 1) || a.x - b.x);
    run.pieces.forEach((p, i) => (p.id = `${run.id}-p${i}`));
  }
  const layout: AreaLayout = { areaId: area.id, kind: "kitchen", runs, ceiling, bounds: boundsOf(runs), checks: [], leftOut: [], drawn: true };
  if (spot) layout.window = { run: spot.run, from: spot.from, to: spot.to, sill: WINDOW_SILL, head: Math.max(WINDOW_SILL + 12, Math.min(WINDOW_HEAD, ceiling - 6)) };
  if (g.across) layout.across = g.across;
  if (k.stops) layout.stops = { left: !!k.stops.left, right: !!k.stops.right };
  layout.checks = checksOf(g, layout, planOf(g), island, spot, k, lines);
  return layout;
}

/** A list without the bare floor at its end. */
function trimEnd(list: DrawnFloor[]): DrawnFloor[] {
  let n = list.length;
  while (n > 1 && list[n - 1].kind === "open") n--;
  return list.slice(0, n);
}

/** An island's or a peninsula's cabinets, from `at` on. Open places there have the top over them. */
function buildSide(run: Run, list: DrawnFloor[], at: number, corners: Corner[], r: number, top: number, ceiling: number) {
  let x = at;
  const line: Line = { len: run.length, lead: 0, trail: 0, items: [], upAt: 0, off: 0 };
  for (const f of list) {
    // a peninsula's corner leaf is measured from the face of the wall's cabinets
    if (f.kind === "corner") line.items.push({ f: { ...f, width: round2(f.width + at) }, x: 0 });
    else line.items.push({ f, x: round2(x) });
    x = round2(x + f.width);
  }
  buildFloor(run, line, r, corners, top, ceiling);
  delete run.gaps;
}

/** Where the sink, stove, fridge and tall pieces stand, in the planner's own words. */
function planOf(g: KGeo): KitchenPlan {
  const plan: KitchenPlan = { talls: [], bare: [], cost: 0 };
  g.runs.forEach((run, r) => {
    for (const p of run.pieces) {
      const s = slotOf(r, p);
      if (p.kind === "sink-base") plan.sink ??= s;
      else if (p.kind === "dishwasher") plan.dw ??= s;
      else if (p.kind === "range") plan.range ??= s;
      else if (p.kind === "fridge") {
        if (!plan.fridge) {
          plan.fridge = s;
          plan.fridgeWidth = fridgeSize(p.width);
        } else plan.talls.push(s);
      } else if (p.kind === "tall" || (p.kind === "filler" && standsThrough(p) && p.x > 0.01 && p.x + p.width < run.length - 0.01)) plan.talls.push(s);
      else if (p.kind === "end-panel" && standsThrough(p)) plan.talls.push(s);
    }
    for (const [from, to] of run.gaps || []) plan.bare!.push({ run: r, from, to });
  });
  // the finished panel beside the fridge is its own piece to the planner
  const f = plan.fridge;
  if (f) {
    const i = plan.talls.findIndex((t) => t.run === f.run && t.to - t.from <= PANEL_T + 0.01 && (Math.abs(t.to - f.from) < 0.02 || Math.abs(t.from - f.to) < 0.02));
    if (i >= 0) plan.panel = plan.talls.splice(i, 1)[0];
  }
  return plan;
}

/** Our own wall cabinets over the drawn base cabinets. */
function hang(g: KGeo, plan: KitchenPlan, r: number, spot?: WindowSpot) {
  const run = g.runs[r];
  buildUppers(g, plan, run, r, spot);
  mergeFillers(run);
  // a second fridge (a freezer beside it) gets its cabinet above too
  const second = run.pieces.filter((p) => p.kind === "fridge" && !(plan.fridge?.run === r && Math.abs(plan.fridge.from - p.x) < 0.01));
  const fh = Math.max(12, g.top - 72);
  for (const p of second) {
    const w = fridgeSize(p.width);
    put(run, { kind: "wall", width: w, height: fh, depth: BASE_DEPTH, elevation: g.top - fh, doors: w >= 24 ? 2 : 1, drawers: 0, label: `W${w}${Math.round(fh)}24` }, p.x);
  }
}

/** The window on a wall: in the opening its wall cabinets leave, over the sink when that is there. */
function windowOn(g: KGeo, plan: KitchenPlan, line: Line, wall: DrawnWall): WindowSpot | undefined {
  const r = g.window!.run;
  if (!wall.upper?.some((u) => u.kind !== "open")) return windowSpot(g, plan);
  const L = g.runs[r].length;
  // the wall cabinets around the corner take their 12 in of this wall
  const lo = g.cornerLo[r] ? WALL_DEPTH : 0;
  const hi = L - (g.cornerHi[r] && g.pen === undefined ? WALL_DEPTH : 0);
  const sink = plan.sink?.run === r ? (plan.sink.from + plan.sink.to) / 2 : undefined;
  const tall = g.runs[r].pieces.filter(standsThrough);
  let free: Array<[number, number]> = [];
  let x = line.upAt;
  for (const u of wall.upper) {
    if (u.kind === "open") free.push([Math.max(lo, x), Math.min(hi, x + u.width)]);
    x = round2(x + u.width);
  }
  if (x < hi) free.push([Math.max(lo, x), hi]);
  for (const p of tall) free = free.flatMap(([a, b]): Array<[number, number]> => (p.x + p.width <= a || p.x >= b ? [[a, b]] : [[a, p.x], [p.x + p.width, b]]));
  // an opening much smaller than the window is not where it is (drawnCheck says so)
  free = free.filter(([a, b]) => b - a >= Math.max(6, g.window!.width * 0.6));
  if (!free.length) return undefined;
  const best = free.find(([a, b]) => sink !== undefined && a <= sink && b >= sink) || free.sort((a, b) => b[1] - b[0] - (a[1] - a[0]))[0];
  const w = Math.min(g.window!.width, best[1] - best[0]);
  // over the sink when that is under the opening, else in the middle of it
  const over = sink !== undefined && best[0] <= sink && best[1] >= sink;
  const mid = over ? sink : (best[0] + best[1]) / 2;
  const from = round2(Math.min(best[1] - w, Math.max(best[0], mid - w / 2)));
  const to = round2(from + w);
  const R = plan.range;
  return { run: r, from, to, off: sink === undefined ? undefined : round2(Math.abs((from + to) / 2 - sink)), hit: !!R && R.run === r && from < R.to - 0.01 && R.from < to - 0.01 };
}

/**
 * The island at its drawn size. The plan reader does not know how far it stands from the wall, so it
 * goes where every walkway is comfortable: in front of the main wall, or past the side walls' cabinets.
 */
function standIsland(g: KGeo, runs: Run[], length: number, across?: number): Run {
  const spec = { ...g.island!, length };
  const fit = placeIsland({ ...g, island: spec }, runs).run;
  const run: Run = { id: `r${runs.length}`, index: runs.length, length: round2(length), origin: [0, 0], angle: 180, pieces: [], finishedEnds: ["start", "end"], island: true };
  run.counter = { from: 0, to: run.length, depth: spec.depth };
  if (spec.seats) run.seats = true;
  let cx: number;
  let y: number;
  if (fit && Math.abs(fit.length - length) <= 1) {
    cx = fit.origin[0] - fit.length / 2;
    y = fit.origin[1];
  } else {
    const main = runs[g.main];
    const a = g.cornerLo[g.main] ? COUNTER_DEPTH : 0;
    const b = main.length - (g.cornerHi[g.main] ? COUNTER_DEPTH : 0);
    cx = (a + b) / 2;
    const obs = runs.flatMap(faceRects);
    const D = spec.depth;
    const y0 = COUNTER_DEPTH + AISLE;
    const far = Math.min(Math.max(y0, ...obs.map((o) => o.y1)) + AISLE, across !== undefined ? across - AISLE - D : Infinity);
    for (let at = y0; at <= far + 0.01; at += 3) {
      for (let off = 0; off <= Math.max(0, (b - a) / 2); off += 3) {
        for (const mid of off ? [cx - off, cx + off] : [cx]) {
          const box = { x0: mid - length / 2, x1: mid + length / 2, y0: at, y1: at + D };
          if (obs.every((o) => Math.hypot(Math.max(0, o.x0 - box.x1, box.x0 - o.x1), Math.max(0, o.y0 - box.y1, box.y0 - o.y1)) >= AISLE - 0.01)) {
            run.origin = [round2(mid + length / 2), round2(at + BASE_DEPTH + ISLAND_FRONT)];
            return run;
          }
        }
      }
    }
    const room = across !== undefined ? (across - COUNTER_DEPTH - (g.shape === "galley" ? COUNTER_DEPTH : 0) - spec.depth) / 2 : AISLE;
    y = COUNTER_DEPTH + Math.max(0, Math.min(AISLE, room)) + BASE_DEPTH + ISLAND_FRONT;
  }
  run.origin = [round2(cx + length / 2), round2(y)];
  return run;
}

/** The mirror image, every run again left to right (a left peninsula ends at the wall it leaves from). */
function reflect(layout: AreaLayout): AreaLayout {
  const W = Math.max(0, ...layout.runs.flatMap((r) => [r.origin[0], r.origin[0] + Math.cos((r.angle * Math.PI) / 180) * r.length]));
  const flip = (run: Run): Run => {
    const a = (run.angle * Math.PI) / 180;
    const L = run.length;
    const tip: [number, number] = [run.origin[0] + Math.cos(a) * L, run.origin[1] + Math.sin(a) * L];
    const back = (from: number, to: number): [number, number] => [round2(L - to), round2(L - from)];
    const out: Run = {
      ...run,
      origin: [round2(W - tip[0]), round2(tip[1])],
      angle: (360 - run.angle) % 360,
      pieces: run.pieces.map((p) => ({ ...p, x: round2(L - p.x - p.width) })).sort((p, q) => (p.elevation < 1 ? 0 : 1) - (q.elevation < 1 ? 0 : 1) || p.x - q.x),
      finishedEnds: run.finishedEnds.map((e) => (e === "start" ? "end" : "start")),
    };
    if (run.counter) {
      const [from, to] = back(run.counter.from, run.counter.to);
      out.counter = { from, to, depth: run.counter.depth };
    }
    if (run.gaps) out.gaps = run.gaps.map(([p, q]) => back(p, q)).reverse();
    return out;
  };
  const out: AreaLayout = { ...layout, runs: layout.runs.map(flip) };
  const win = layout.window;
  if (win) {
    const L = layout.runs[win.run].length;
    out.window = { ...win, from: round2(L - win.to), to: round2(L - win.from) };
  }
  if (layout.stops) out.stops = { left: layout.stops.right, right: layout.stops.left };
  return out;
}

// ---------------------------------------------------------------- advice

/** The planning checks on the plan's own arrangement: advice in plain words, nothing is changed. */
function checksOf(g: KGeo, layout: AreaLayout, plan: KitchenPlan, island: IslandFit | undefined, spot: WindowSpot | undefined, k: KitchenSpec, lines: Line[]): NkbaCheck[] {
  // bare floor stops a countertop like a tall cabinet does
  const seen: AreaLayout = {
    ...layout,
    runs: layout.runs.map((run) =>
      run.gaps ? { ...run, pieces: [...run.pieces, ...run.gaps.map(([a, b]): Piece => ({ id: "", kind: "tall", x: a, width: b - a, height: 1, depth: 0, elevation: 0, doors: 0, drawers: 0, label: "" }))] } : run,
    ),
  };
  const out: NkbaCheck[] = [];
  const over = Math.max(0, ...lines.map((l) => l.off));
  if (over > 0.5) out.push({ id: "drawn-length", ok: false, text: "The cabinets add up to the wall", why: `On one wall the pieces add up to ${inches(over)} more than the wall. Please check the sizes.`, value: round2(over) });
  if (!plan.sink) out.push({ id: "drawn-sink", ok: false, text: "A sink in the kitchen", why: "There is no sink in this kitchen. Add one if yours has one." });
  for (const c of nkbaChecks(g, seen, plan, island, spot)) {
    if (c.id === "compact" || c.id === "tall") continue;
    if (c.id === "dw" && !c.ok) out.push({ ...c, why: plan.sink ? "The dishwasher is not beside the sink." : "There is no sink to go with the dishwasher." });
    else if (c.id === "sink-size" && !c.ok && plan.sink) out.push({ ...c, why: `The sink cabinet is ${inches(plan.sink.to - plan.sink.from)}; 30 in or more is better.` });
    else if (c.id === "window" && !c.ok) out.push({ ...c, why: spot?.hit ? "The stove stands in front of the window." : "The sink is not under the window." });
    else if (c.id === "counter") out.push(counterCheck(layout, c));
    else if (c.id === "hood" && !layout.runs.some((r) => r.pieces.some((p) => p.kind === "hood"))) continue;
    else if (c.id === "uppers" && !layout.runs.some((r) => r.pieces.some((p) => p.kind === "wall" || p.kind === "corner-wall"))) continue;
    else out.push(c);
  }
  return out;
}

/** The counter check measured on the real stretches of countertop. */
function counterCheck(layout: AreaLayout, c: NkbaCheck): NkbaCheck {
  let inch = 0;
  for (const run of layout.runs) {
    const ranges = run.pieces.filter((p) => p.kind === "range");
    for (const [a, b] of counterSpans(run)) inch += b - a - ranges.reduce((t, p) => t + Math.max(0, Math.min(b, p.x + p.width) - Math.max(a, p.x)), 0);
  }
  const ok = inch >= 158 - 0.01;
  return { ...c, ok, why: ok ? undefined : `About ${Math.floor(inch / 12)} ft of counter; a full kitchen works best with 13 ft or more.` };
}

// ---------------------------------------------------------------- our own plan as a drawn kitchen

/**
 * A layout written down as a drawn kitchen, so somebody can start from our plan and move things.
 * layDrawn() of it gives the same pieces in the same places. The wall cabinets are left out (ours
 * follow the base cabinets when they move) unless `uppers` is asked for.
 */
export function drawnFromLayout(layout: AreaLayout, k: KitchenSpec, opts: { uppers?: boolean } = {}): DrawnKitchen {
  if (layout.drawn) {
    const own = cleanDrawn(k.drawn, k);
    if (own) return own;
  }
  const { drawn: _drawn, ...plain } = k;
  const ends = wallEnds(plain);
  const walls = ends.map((end, r): DrawnWall => {
    const run = layout.runs[r];
    if (!run) return { floor: [] };
    const wall: DrawnWall = { floor: listRun(run, 0, run.length, end) };
    if (opts.uppers) wall.upper = listUppers(run);
    return wall;
  });
  const out: DrawnKitchen = { walls };
  if (k.island) {
    const run = layout.runs.find((q) => q.island && !q.peninsula);
    out.island = run ? listRun(run, 0, run.length) : [];
  }
  if (k.peninsula && (k.shape === "one-wall" || k.shape === "L")) {
    const run = layout.runs.find((q) => q.peninsula);
    out.peninsula = run ? listRun(run, BASE_DEPTH, run.length) : [];
  }
  return out;
}

const isLeaf = (p?: Piece) => p?.kind === "base" && /^LS/.test(p.label);

/** The floor pieces of a run from `from` to `to`, every odd inch included. */
function listRun(run: Run, from: number, to: number, ends?: { left: WallEnd; right: WallEnd }): DrawnFloor[] {
  const pieces = run.pieces.filter((p) => p.elevation < 1 && p.x + p.width > from + 0.01).sort((a, b) => a.x - b.x);
  const out: DrawnFloor[] = [];
  let a = from;
  let b = to;
  let first: DrawnFloor | undefined;
  let last: DrawnFloor | undefined;
  // what the corners take: our own cabinet, the second leaf of the other wall's, or the corner square
  const corner = (p: Piece | undefined, past: number): DrawnFloor => {
    if (p?.kind === "corner-base") return { kind: "corner", width: p.width, code: p.label };
    return { kind: "corner", width: isLeaf(p) ? round2(BASE_DEPTH + p!.width) : past };
  };
  const lo = pieces[0];
  const hi = pieces[pieces.length - 1];
  if (ends?.left === "corner") {
    first = corner(lo && (lo.kind === "corner-base" || isLeaf(lo)) ? lo : undefined, BASE_DEPTH);
    a = first.width;
  }
  if (ends?.right === "corner" || (ends?.right === "peninsula" && hi?.kind === "corner-base" && hi !== lo)) {
    last = corner(hi && hi !== lo && (hi.kind === "corner-base" || isLeaf(hi)) ? hi : undefined, BASE_DEPTH);
    b = round2(to - last.width);
  }
  // a peninsula starts with the leaf of the wall's lazy susan
  if (!ends && run.peninsula && isLeaf(lo)) {
    out.push({ kind: "corner", width: lo.width });
    a = round2(lo.x + lo.width);
  }
  if (first) out.push(first);
  let x = a;
  const rest = (w: number) => {
    if (w > 0.005) out.push(leftover(w));
  };
  for (const p of pieces) {
    if (p.x < a - 0.01 || p.x + p.width > b + 0.01) continue;
    rest(round2(p.x - x));
    out.push(listed(p));
    x = round2(p.x + p.width);
  }
  rest(round2(b - x));
  if (last) out.push(last);
  return out;
}

function listed(p: Piece): DrawnFloor {
  const width = p.width;
  switch (p.kind) {
    case "drawer-base":
      return { kind: "drawers", width };
    case "sink-base":
      return { kind: "sink", width };
    case "corner-base":
      return { kind: "corner", width, code: p.label };
    case "dishwasher":
    case "range":
    case "fridge":
      return { kind: p.kind, width };
    case "tall":
      return { kind: /^OV/.test(p.label) ? "oven" : "tall", width };
    case "end-panel":
      return { kind: "filler", width, code: p.label };
    case "filler":
      return p.height > BASE_HEIGHT ? { kind: "filler", width, code: `TF${num(width)}${Math.round(p.height)}` } : { kind: "filler", width };
    default:
      return { kind: "base", width };
  }
}

function listUppers(run: Run): DrawnUpper[] {
  const pieces = run.pieces.filter((p) => p.elevation >= 1).sort((a, b) => a.x - b.x);
  const out: DrawnUpper[] = [];
  let x = 0;
  for (const p of pieces) {
    if (p.x > x + 0.01) out.push({ kind: "open", width: round2(p.x - x) });
    if (p.kind === "hood") out.push({ kind: "hood", width: p.width });
    else if (p.kind === "filler") out.push({ kind: "filler", width: p.width, height: p.height });
    else out.push({ kind: "wall", width: p.width, height: p.height });
    x = round2(p.x + p.width);
  }
  return out;
}

// ---------------------------------------------------------------- what a customer reads

export interface DrawnIssue {
  /** Index in KitchenSpec.walls, DRAWN_ISLAND or DRAWN_PENINSULA. */
  wall: number;
  /** Inches the pieces are over (+) or under (-) the wall. 0 for other problems. */
  off: number;
  /** Plain customer words. */
  text: string;
}

/** The narrowest appliance that exists. */
const LEAST: Partial<Record<DrawnFloorKind, number>> = { dishwasher: 18, range: 20, fridge: 18, sink: 15, base: 6, drawers: 9, tall: 9, oven: 24 };

/** What is not right in a drawn kitchen, wall by wall: first the inches, then things that cannot be built. */
export function drawnCheck(k: KitchenSpec): DrawnIssue[] {
  const d = cleanDrawn(k.drawn, k);
  if (!d) return [];
  const out: DrawnIssue[] = [];
  const say = (wall: number, text: string, off = 0) => out.push({ wall, off, text });
  const ends = wallEnds({ ...k, drawn: d });
  const pieces = (wall: number, list: DrawnFloor[]) => {
    for (const f of list) {
      const least = LEAST[f.kind];
      if (least && f.width < least - 0.01) say(wall, `${DRAWN_FLOOR[f.kind].name}: ${inches(f.width)} is too narrow. It needs ${least} in or more.`);
    }
  };
  d.walls.forEach((w, r) => {
    const wall = Number(k.walls[r]) || 0;
    const off = round2(sumOf(w.floor) - wall);
    if (off > 0.5) say(r, `These pieces are ${inches(off)} longer than the wall. Make one smaller, or take one out.`, off);
    else if (off < -0.5) say(r, `${inches(off)} of this wall ${Math.abs(off) < 1.01 ? "is" : "are"} still empty.`, off);
    pieces(r, w.floor);
    if (w.upper?.length) {
      const up = round2(sumOf(w.upper) - Math.max(wall, sumOf(w.floor)));
      if (up > 0.5) say(r, `The wall cabinets are ${inches(up)} longer than the wall.`);
      if (clash(w)) say(r, "A wall cabinet hangs where a tall cabinet stands. We leave that wall cabinet out.");
      if (k.window && Math.round(k.window.wall) === r && !w.upper.some((u) => u.kind === "open" && u.width >= k.window!.width * 0.6) && sumOf(w.upper) > wall - k.window.width * 0.6) say(r, "There is no open space for the window between the wall cabinets.");
    }
  });
  for (const [a, b] of joints({ ...k, drawn: d })) {
    const A = d.walls[a].floor[d.walls[a].floor.length - 1];
    const B = d.walls[b].floor[0];
    const both = A?.kind === "corner" && B?.kind === "corner" && A.width > HOLDS && B.width > HOLDS;
    if (both && !(isLazy(A) || isLazy(B))) say(b, "Two cabinets want the same corner. Only one of them fits there.");
    if (hangsAt(d.walls[a].upper, k.walls[a] - WALL_DEPTH, k.walls[a]) && hangsAt(d.walls[b].upper, 0, WALL_DEPTH)) say(b, "Two wall cabinets want the same corner, so we count that corner once.");
  }
  if (d.island) pieces(DRAWN_ISLAND, d.island);
  if (d.peninsula) pieces(DRAWN_PENINSULA, d.peninsula);
  const all = [...d.walls.flatMap((w) => w.floor), ...(d.island || []), ...(d.peninsula || [])];
  if (!all.some((f) => f.kind === "sink")) say(ends.length === 3 ? 1 : 0, "There is no sink yet. Add one if your kitchen has one.");
  return out;
}

/** A listed wall cabinet takes some of this stretch of the wall. */
function hangsAt(list: DrawnUpper[] | undefined, from: number, to: number): boolean {
  let x = 0;
  for (const u of list || []) {
    if (u.kind === "wall" && Math.min(x + u.width, to) - Math.max(x, from) > 1) return true;
    x += u.width;
  }
  return false;
}

/** A listed wall cabinet over a full-height cabinet (not over a fridge: that is where one goes). */
function clash(w: DrawnWall): boolean {
  const talls: Array<[number, number]> = [];
  let x = 0;
  for (const f of w.floor) {
    if (f.kind === "tall" || f.kind === "oven") talls.push([x, x + f.width]);
    x += f.width;
  }
  x = 0;
  for (const u of w.upper || []) {
    const [a, b] = [x, x + u.width];
    if (u.kind === "wall" && talls.some(([p, q]) => Math.min(b, q) - Math.max(a, p) > 1)) return true;
    x = b;
  }
  return false;
}

/** One piece in customer words: "Drawers, 27 1/2 in". */
export function drawnWords(p: DrawnFloor | DrawnUpper, upper = false): string {
  const info = upper ? DRAWN_UPPER[p.kind as DrawnUpperKind] : DRAWN_FLOOR[p.kind as DrawnFloorKind];
  return `${info?.name ?? "Cabinet"}, ${inches(p.width)}`;
}

/** The sink, dishwasher, stove, fridge and hood answers that go with these pieces. */
export function drawnAppliances(drawn: DrawnKitchen, a: KitchenSpec["appliances"]): KitchenSpec["appliances"] {
  const floor = [...drawn.walls.flatMap((w) => w.floor), ...(drawn.island || []), ...(drawn.peninsula || [])];
  const find = (kind: DrawnFloorKind) => floor.find((f) => f.kind === kind);
  const range = find("range");
  const fridge = find("fridge");
  const out: KitchenSpec["appliances"] = { ...a, sink: !!find("sink"), dishwasher: !!find("dishwasher"), range: !!range, fridge: !!fridge };
  if (range) out.rangeWidth = Math.min(72, Math.max(15, range.width));
  if (fridge) out.fridgeWidth = Math.min(72, Math.max(18, fridgeSize(fridge.width)));
  const hood = drawn.walls.some((w) => w.upper?.some((u) => u.kind === "hood"));
  if (hood) out.hood = true;
  else if (range && drawn.walls.some((w) => w.upper?.length && w.floor.includes(range))) out.hood = false;
  return out;
}

/** The kitchen with these pieces, and every answer that goes with them. */
export function withDrawn(k: KitchenSpec, drawn: DrawnKitchen): KitchenSpec {
  const talls = drawn.walls.reduce((t, w) => t + w.floor.filter((f) => f.kind === "tall" || f.kind === "oven").length, 0);
  const listed = drawn.walls.some((w) => w.upper?.some((u) => u.kind === "wall"));
  const none = drawn.walls.every((w) => w.upper && !w.upper.some((u) => u.kind === "wall"));
  return { ...k, drawn, tallUnits: Math.min(4, talls), appliances: drawnAppliances(drawn, k.appliances), uppers: none ? false : listed || k.uppers };
}

// ---------------------------------------------------------------- a size changed

export interface DrawnSync {
  /** The kitchen to save. */
  kitchen: KitchenSpec;
  /** same: nothing to do. fitted: cabinets changed to fit the new size. dropped: we plan it ourselves again. */
  result: "same" | "fitted" | "dropped";
  /** What to tell the customer, for fitted and dropped. */
  text?: string;
}

const MIN_BOX = 9;
const MAX_BOX = 36;
const plainBox = (f: DrawnFloor) => f.kind === "base" || f.kind === "drawers";
const sized = (f: DrawnFloor, width: number): DrawnFloor => {
  const { code: _code, ...rest } = f;
  return { ...rest, width: round2(width) };
};

/** Plain cabinets for a stretch of `w` inches. */
export function plainBoxes(w: number): DrawnFloor[] {
  if (w < MIN_BOX) return w > 0.005 ? [leftover(w)] : [];
  const out: DrawnFloor[] = [];
  for (let n = Math.ceil(w / MAX_BOX - 0.001), left = w; n > 0; n--) {
    const one = n === 1 ? left : Math.min(MAX_BOX, Math.ceil(left / n / 3 - 0.001) * 3);
    out.push({ kind: "base", width: round2(one) });
    left = round2(left - one);
  }
  return out;
}

/** One change of a wall: the piece at `i` is `by` inches wider. Wall cabinets over it follow (fitUppers). */
interface Step {
  /** The middle of the piece before the change, inches from the left end. */
  at: number;
  by: number;
}

/** The list made `room` inches long, changing only plain cabinets, fillers and bare floor. Undefined: it cannot. */
function fitList(list: DrawnFloor[], room: number): { list: DrawnFloor[]; steps: Step[] } | undefined {
  let out = list.slice();
  const steps: Step[] = [];
  const resize = (i: number, to: number) => {
    const at = sumOf(out.slice(0, i)) + out[i].width / 2;
    steps.push({ at, by: round2(to - out[i].width) });
    out = to > 0.005 ? out.map((f, j) => (j === i ? sized(f, to) : f)) : out.filter((_, j) => j !== i);
  };
  const widest = (ok: (f: DrawnFloor) => boolean) => out.reduce((best, f, i) => (ok(f) && (best < 0 || f.width > out[best].width) ? i : best), -1);
  for (let guard = 0; guard < 60; guard++) {
    const off = round2(room - sumOf(out));
    if (Math.abs(off) < 0.01) return { list: out, steps };
    if (off < 0) {
      // shorter: empty inches first, then the widest plain cabinet, then a whole one goes
      const empty = widest((f) => (f.kind === "filler" && !panelCode(f)) || f.kind === "open");
      const wide = widest((f) => plainBox(f) && f.width > MIN_BOX + 0.01);
      const gone = widest((f) => plainBox(f) && f.width <= -off + 0.01);
      if (empty >= 0) resize(empty, Math.max(0, out[empty].width + off));
      else if (wide >= 0 && out[wide].width + off >= MIN_BOX) resize(wide, out[wide].width + off);
      else if (gone >= 0) resize(gone, 0);
      else if (wide >= 0) resize(wide, MIN_BOX);
      else return undefined;
      continue;
    }
    // longer: bare floor or a plain cabinet takes it, else new cabinets go beside one
    const open = widest((f) => f.kind === "open");
    const grow = widest((f) => plainBox(f) && f.width + off <= MAX_BOX);
    if (open >= 0) resize(open, out[open].width + off);
    else if (grow >= 0) resize(grow, out[grow].width + off);
    else {
      const plain = widest(plainBox);
      const i = plain >= 0 ? plain + 1 : out[out.length - 1]?.kind === "corner" && out.length > 1 ? out.length - 1 : out.length;
      steps.push({ at: sumOf(out.slice(0, i)), by: off });
      out.splice(i, 0, ...plainBoxes(off));
    }
  }
  return undefined;
}

/** Listed wall cabinets after the floor pieces under them changed. Undefined: we hang our own again. */
function fitUppers(upper: DrawnUpper[] | undefined, steps: Step[], floor: DrawnFloor[]): DrawnUpper[] | undefined {
  if (!upper?.length) return upper;
  let out = upper.slice();
  for (const s of steps) {
    let x = 0;
    let i = out.findIndex((u) => (x += u.width) > s.at - 0.01);
    if (i < 0) continue; // past the last one: nothing hangs there
    if (out[i].kind === "hood") i = out[i + 1] ? i + 1 : i - 1;
    const u = out[i];
    const to = u ? round2(u.width + s.by) : -1;
    if (!u || (u.kind === "wall" ? to < MIN_BOX || to > 42 : to < 0)) return undefined;
    const { code: _code, ...rest } = u;
    out = to > 0.005 ? out.map((v, j) => (j === i ? { ...rest, width: to } : v)) : out.filter((_, j) => j !== i);
  }
  // the hood has to be over the stove still
  const mids = <T extends { kind: string; width: number }>(list: T[], kind: string) => {
    let x = 0;
    return list.flatMap((p) => ((x += p.width), p.kind === kind ? [x - p.width / 2] : []));
  };
  const ranges = mids(floor, "range");
  return mids(out, "hood").every((h) => ranges.some((r) => Math.abs(r - h) <= 3)) ? out : undefined;
}

const DROPPED = "This size does not go with your drawing anymore, so we planned the kitchen ourselves. You can change what stands where again.";
const FITTED = "We made the cabinets fit the new size.";

/**
 * After a size or the shape changed: the drawn pieces made to fit, or dropped when they cannot.
 * Pass the kitchen from before the change too: then only the walls that changed are touched.
 */
export function syncDrawn(k: KitchenSpec, before?: KitchenSpec): DrawnSync {
  if (!k.drawn) return { kitchen: k, result: "same" };
  const drop = (): DrawnSync => {
    const { drawn: _drawn, cabinets: _codes, ...rest } = k;
    return { kitchen: rest, result: "dropped", text: DROPPED };
  };
  const raw = k.drawn;
  const was = before?.drawn ? before : undefined;
  const count = k.shape === "one-wall" ? 1 : k.shape === "U" ? 3 : 2;
  if ((was && was.shape !== k.shape) || raw.walls.length !== count) return drop();
  const canPen = !!k.peninsula && (k.shape === "one-wall" || k.shape === "L");
  const penEnd = raw.peninsulaEnd === "left" ? "left" : "right";
  const d: DrawnKitchen = { ...raw, walls: raw.walls.map((w) => ({ ...w, floor: w.floor.slice() })) };
  let fitted = false;

  // a peninsula came or went: its corner does too
  if (!canPen && (raw.peninsula || raw.peninsulaEnd || (was?.peninsula && !k.peninsula))) {
    delete d.peninsula;
    delete d.peninsulaEnd;
    const w = d.walls[0];
    const i = penEnd === "left" ? 0 : w.floor.length - 1;
    if (w.floor[i]?.kind === "corner") w.floor.splice(i, 1, ...plainBoxes(w.floor[i].width));
    fitted = true;
  } else if (canPen && was && !was.peninsula) {
    const w = d.walls[0];
    const room = Number(k.walls[0]) || 0;
    const made = [42, BASE_DEPTH].map((width) => fitList([...w.floor, { kind: "corner", width }], room)).find(Boolean);
    if (!made) return drop();
    d.walls[0] = { floor: made.list, ...(w.upper && !w.upper.length ? { upper: [] } : {}) };
    fitted = true;
  }
  if (!k.island && d.island) {
    delete d.island;
    fitted = true;
  }

  // the corners have to be where this shape has them
  const ends = wallEnds({ ...k, drawn: d });
  for (const [r, w] of d.walls.entries()) {
    const { left, right } = ends[r];
    const lo = w.floor[0]?.kind === "corner";
    const hi = w.floor[w.floor.length - 1]?.kind === "corner" && (w.floor.length > 1 || right === "corner");
    if (left === "corner" ? !lo : left !== "peninsula" && lo && !(w.floor.length === 1 && hi)) return drop();
    if (right === "corner" ? !hi : right !== "peninsula" && hi && w.floor.length > 1) return drop();
  }

  for (const [r, w] of d.walls.entries()) {
    const room = Number(k.walls[r]) || 0;
    const off = round2(sumOf(w.floor) - room);
    // over or under before the change too: that is how it is drawn
    const delta = was ? round2(room - (Number(was.walls[r]) || 0)) : -off;
    if (Math.abs(was ? delta : off) <= (was ? 0.005 : 0.5) || Math.abs(off) < 0.01) continue;
    const made = fitList(w.floor, room);
    if (!made) return drop();
    const upper = fitUppers(w.upper, made.steps, made.list);
    d.walls[r] = upper ? { floor: made.list, upper } : { floor: made.list };
    fitted = true;
  }

  // islands and peninsulas: the top can reach a little past the cabinets
  const side = (list: DrawnFloor[] | undefined, top: number | undefined, old: number | undefined): DrawnFloor[] | undefined | false => {
    if (!list?.length || !top) return list;
    const sum = sumOf(list);
    const to = old !== undefined ? round2(sum + top - old) : sum > top + 0.5 || sum < top - 15 ? top : sum;
    if (Math.abs(to - sum) < 0.01) return list;
    const made = fitList(list, to);
    if (made) fitted = true;
    return made ? made.list : false;
  };
  const island = side(d.island, k.island?.length, was?.island?.length);
  const pen = side(d.peninsula, k.peninsula?.length, was?.peninsula?.length);
  if (island === false || pen === false) return drop();
  if (island) d.island = island;
  if (pen) d.peninsula = pen;
  if (!fitted) return { kitchen: k, result: "same" };
  const { cabinets: _codes, ...rest } = withDrawn(k, d);
  return { kitchen: rest, result: "fitted", text: FITTED };
}
