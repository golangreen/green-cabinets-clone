// Price my plans: turns an Area into concrete cabinets, appliances and panels.
//
// Pure TypeScript (shared by the browser and Deno). Sizes in inches.
// Plan coordinates: x right, y down. A run starts at `origin` and goes in
// direction `angle`; its cabinets face (-dy, dx) of that direction, which is
// into the room for every run built here.
//
// Kitchens follow the NKBA planning guidelines the owner asked for. The sink,
// dishwasher, range, fridge and tall units are placed together by a scored
// search over every run: sink landing 24 in and 18 in, dishwasher next to the
// sink with 21 in of standing room to a corner and never at an open run end,
// range landing 15 in and 12 in (on another wall than the sink when one has
// room), fridge at an open run end with 15 in of landing, a short work
// triangle. Corners get a blind corner base (BBC42, with a 3 in filler on the
// return run) or a lazy susan (LS36) when both walls are long. Wall cabinets
// sit 18 in above the counter, the hood is as wide as the range with a 1 in
// filler each side. Islands and peninsulas keep a 42 in walkway to every
// counter and appliance face; with an island the sink faces it (on the island's
// center line). In a long kitchen (main run over 14 ft) a triangle leg over 9 ft
// costs less in the search, so the sink can face the island. Under 11 ft of run
// an 18 in dishwasher and a 24 in range may be used (a check says so). Sizes
// that cannot work together (counters closer than 30 in, or cabinets of two runs
// overlapping) fail the "fit" check. The checks are reported in plain words,
// honestly, failed ones say why.

import type {
  Area,
  AreaLayout,
  BarSpec,
  BuiltinSpec,
  ClosetSpec,
  KitchenSpec,
  NkbaCheck,
  PanelingSpec,
  Piece,
  PieceKind,
  Run,
  VanitySpec,
} from "./types.ts";

export const BASE_DEPTH = 24;
export const BASE_HEIGHT = 34.5; // box, plus 1.5 in counter = 36
export const COUNTER_HEIGHT = 36;
export const COUNTER_DEPTH = 25.5;
export const WALL_DEPTH = 12;
export const WALL_BOTTOM = 54; // 18 in above the counter
export const AISLE = 42;
export const DW_WIDTH = 24;
/** Fridge depth to its door face (walkways are measured to it). */
export const FRIDGE_DEPTH = 30;
/** Finished panel thickness. */
export const PANEL_T = 0.75;
/** Range and fridge widths the layout knows; other sizes snap to the nearest. */
export const RANGE_WIDTHS = [24, 30, 36, 48];
export const FRIDGE_WIDTHS = [24, 30, 36, 42, 48];
/** Sink base widths. A 24 in sink base is used only on a very short run, and then a check fails. */
export const SINK_WIDTHS = [36, 33, 30];
/** NKBA: 21 in of standing room between an open dishwasher door and a counter at a right angle. */
export const DW_STAND = 21;
/** Smallest island the layout shrinks to before leaving it out. */
export const ISLAND_MIN = 36;
/** Knee room under a seating overhang. */
export const KNEE = 15;
/** Island and peninsula tops overhang their cabinets 1 in on the cabinet side (see Run.counter). */
export const ISLAND_FRONT = 1;
/** Compact appliances a short kitchen may use. */
export const DW_SLIM = 18;
export const RANGE_SLIM = 24;
/** Under this much cabinet run (11 ft) the compact appliances are allowed. */
export const COMPACT_RUN = 132;
/** Counters or cabinet faces closer than this cannot be a kitchen: the "fit" check fails. */
export const FIT_MIN = 30;
/** The narrowest walkway a walk-in closet can have between its facing units. */
export const CLOSET_FIT_MIN = 24;

/** Split a length into standard cabinet widths (multiples of 3, 9 to 36) plus a small filler. */
export function fillWidths(length: number, max = 36): { widths: number[]; filler: number } {
  if (length < 9) return { widths: [], filler: Math.max(0, round2(length)) };
  const n = Math.ceil(length / max);
  const base = Math.max(9, Math.floor(length / n / 3) * 3);
  const widths = Array.from({ length: n }, () => base);
  let rest = length - base * n;
  // spread the rest evenly, 3 in at a time, never past `max`
  for (let i = 0, guard = 0; rest >= 3 && guard < 200; i = (i + 1) % n, guard++) {
    if (widths.every((w) => w + 3 > max)) break;
    if (widths[i] + 3 <= max) {
      widths[i] += 3;
      rest -= 3;
    }
  }
  return { widths, filler: round2(rest) };
}

function round2(v: number) {
  return Math.round(v * 100) / 100;
}

function wallTop(k: KitchenSpec) {
  const h = [30, 36, 42].includes(k.upperHeight) ? k.upperHeight : 36;
  return Math.min(WALL_BOTTOM + h, (k.ceiling || 96) - 0);
}

let seq = 0;
function pid(run: Run) {
  return `${run.id}-p${run.pieces.length}-${seq++}`;
}

function add(run: Run, p: Omit<Piece, "id">): Piece {
  const piece = { id: pid(run), ...p };
  run.pieces.push(piece);
  return piece;
}

function baseLabel(kind: PieceKind, w: number) {
  switch (kind) {
    case "drawer-base":
      return `DB${w}`;
    case "sink-base":
      return `SB${w}`;
    case "corner-base":
      return `BBC${w}`;
    default:
      return `B${w}`;
  }
}

/**
 * Fill [from, to) of a run with base cabinets. Drawer bases next to the range. `corner` puts a
 * filler at that end, beside a blind corner cabinet: 3 in or 2 in (whichever leaves the widest
 * cabinets, 3 in on a tie), plus whatever is left over. A 35 1/4 in gap is a B33 and 2 1/4 in,
 * not a B30 and 5 1/4 in.
 */
function fillBase(run: Run, from: number, to: number, opts: { drawerNear?: number[]; corner?: "start" | "end" | "both"; restAtStart?: boolean } = {}) {
  const len = round2(to - from);
  if (len <= 0.25) return;
  let lead = 0;
  let trail = 0;
  let split: { widths: number[]; filler: number } | undefined;
  if (opts.corner) {
    const cs = cornerSplit(len, opts.corner === "both" ? 2 : 1);
    const f = cs.f;
    split = cs.split;
    if (!f) {
      // no cabinet fits beside the corner: one filler
      add(run, { kind: "filler", x: round2(from), width: len, height: BASE_HEIGHT, depth: BASE_DEPTH, elevation: 0, doors: 0, drawers: 0, label: `F${Math.round(len)}` });
      return;
    }
    if (opts.corner !== "end") lead = f;
    if (opts.corner !== "start") trail = f;
  }
  const { widths, filler: rest } = split || fillWidths(round2(len - lead - trail));
  let filler = rest;
  if (lead && trail) {
    lead += rest / 2;
    trail += rest / 2;
    filler = 0;
  } else if (lead) {
    lead += rest;
    filler = 0;
  } else if (trail) {
    trail += rest;
    filler = 0;
  }
  const flr = (x: number, w: number) => add(run, { kind: "filler", x: round2(x), width: round2(w), height: BASE_HEIGHT, depth: BASE_DEPTH, elevation: 0, doors: 0, drawers: 0, label: `F${Math.round(w)}` });
  if (lead >= 0.5) flr(from, lead);
  let x = from + lead;
  // a leftover filler goes on the inner side when this gap ends at an open run end (the end panel goes there)
  if (opts.restAtStart && filler >= 0.5) {
    flr(x, filler);
    x += filler;
    filler = 0;
  }
  for (const w of widths) {
    const center = x + w / 2;
    const nearRange = (opts.drawerNear || []).some((r) => Math.abs(center - r) < 40);
    const kind: PieceKind = nearRange && w <= 24 ? "drawer-base" : "base";
    add(run, {
      kind,
      x: round2(x),
      width: w,
      height: BASE_HEIGHT,
      depth: BASE_DEPTH,
      elevation: 0,
      doors: kind === "drawer-base" ? 0 : w >= 24 ? 2 : 1,
      drawers: kind === "drawer-base" ? 3 : 1,
      label: baseLabel(kind, w),
    });
    x += w;
  }
  if (trail >= 0.5) flr(x, trail);
  if (filler >= 0.5) flr(x, filler);
}

/**
 * The blind corner filler for a gap of `len` that touches `n` blind corner returns: 3 in or 2 in each
 * (whichever leaves the widest cabinets, 3 in on a tie) and the cabinets beside it. f = 0: no cabinet
 * fits, so the whole gap is one filler.
 */
function cornerSplit(len: number, n: number): { f: number; split?: { widths: number[]; filler: number } } {
  let f = 0;
  let most = -1;
  let split: { widths: number[]; filler: number } | undefined;
  for (const tryF of [3, 2]) {
    if (len - tryF * n < 9) continue;
    const s = fillWidths(round2(len - tryF * n));
    const sum = s.widths.reduce((t, w) => t + w, 0);
    if (sum > most + 0.01) {
      most = sum;
      f = tryF;
      split = s;
    }
  }
  return { f, split };
}

/** The base filler widths a gap of `len` beside `n` blind corner returns ends up with (the corner fillers take the leftover). */
function cornerFillers(len: number, n: 1 | 2): number[] {
  const { f, split } = cornerSplit(len, n);
  if (!f) return [len];
  const each = f + split!.filler / n;
  return n === 2 ? [each, each] : [each];
}

/** Fill [from, to) of a run with wall cabinets from WALL_BOTTOM to `top`. */
function fillWall(run: Run, from: number, to: number, top: number) {
  const len = round2(to - from);
  if (len <= 0.25) return;
  const h = top - WALL_BOTTOM;
  const { widths, filler } = fillWidths(len);
  let x = from;
  for (const w of widths) {
    add(run, { kind: "wall", x: round2(x), width: w, height: h, depth: WALL_DEPTH, elevation: WALL_BOTTOM, doors: w >= 24 ? 2 : 1, drawers: 0, label: `W${w}${h}` });
    x += w;
  }
  if (filler >= 0.5) {
    add(run, { kind: "filler", x: round2(x), width: filler, height: h, depth: WALL_DEPTH, elevation: WALL_BOTTOM, doors: 0, drawers: 0, label: `F${Math.round(filler)}` });
  }
}

function newRun(id: string, index: number, length: number, origin: [number, number], angle: number, island = false): Run {
  return { id, index, length: round2(length), origin, angle, pieces: [], finishedEnds: [], island };
}

/** "8 ft", "6 ft 6 in", "10 in". */
function lengthWords(inches: number): string {
  const v = Math.max(0, Math.round(inches));
  const ft = Math.floor(v / 12);
  const inch = v % 12;
  if (!ft) return `${inch} in`;
  return inch ? `${ft} ft ${inch} in` : `${ft} ft`;
}

/** Nearest size in `list` (ties go to the bigger one); `dflt` when missing. */
function snapWidth(v: unknown, list: number[], dflt: number): number {
  const n = Number(v);
  if (!(n > 0) || !Number.isFinite(n)) return dflt;
  let best = list[0];
  for (const w of list) {
    const d = Math.abs(w - n);
    const bd = Math.abs(best - n);
    if (d < bd - 1e-9 || (Math.abs(d - bd) <= 1e-9 && w > best)) best = w;
  }
  return best;
}

// ---------------------------------------------------------------- kitchen geometry

type End = "lo" | "hi";

interface Corner {
  /** Run that holds the corner cabinet. */
  owner: number;
  ownerEnd: End;
  /** Run that butts into the owner's cabinet face. */
  ret: number;
  retEnd: End;
  /** Blind corner base (BBC) or lazy susan (LS). */
  type: "BBC" | "LS";
  /** Owner piece width (42 blind corner, 36 lazy susan; less on a very short run, 0 for none). */
  width: number;
  /** Piece on the return run against the owner's face: 3 in filler (blind corner) or the lazy susan's second leaf (12 in). */
  retWidth: number;
}

const CORNER_W = { BBC: 42, LS: 36 } as const;
const CORNER_RET = { BBC: 3, LS: 12 } as const;
/** A lazy susan when both walls at the corner are at least this long. */
const LS_MIN_RUN = 120;

interface TopSpec {
  length: number;
  depth: number;
  seats: boolean;
}

interface KGeo {
  k: KitchenSpec;
  shape: KitchenSpec["shape"];
  walls: number[];
  runs: Run[];
  /** Wall runs come first; the peninsula (if any) follows them. */
  nWall: number;
  main: number;
  pen?: number;
  penSpec?: TopSpec;
  island?: TopSpec;
  corners: Corner[];
  use: Array<[number, number]>;
  cornerLo: boolean[];
  cornerHi: boolean[];
  /** Open run ends where the fridge and tall units may stand, in order of preference. */
  ends: Array<{ run: number; end: End }>;
  rw: number;
  fw: number;
  /** Fridge side panel thickness (0 without wall cabinets). */
  panel: number;
  top: number;
  tallUnits: number;
}

function topSpec(t: { length: number; depth: number; seats: boolean } | undefined, minLength: number): TopSpec | undefined {
  if (!t) return undefined;
  const length = Number(t.length);
  if (!(length >= minLength)) return undefined;
  const seats = !!t.seats;
  const d = Number(t.depth);
  // missing depth: a seating top (15 in knee room) or a plain one
  const depth = d > 0 ? Math.max(BASE_DEPTH + ISLAND_FRONT, d) : seats ? 40 : 30;
  return { length, depth, seats };
}

function kitchenGeo(k: KitchenSpec): KGeo {
  const shape = (["one-wall", "L", "U", "galley"] as const).includes(k.shape) ? k.shape : "one-wall";
  const count = shape === "one-wall" ? 1 : shape === "U" ? 3 : 2;
  const walls = Array.from({ length: count }, (_, i) => Math.max(0, Number(k.walls?.[i]) || 0));
  const penSpec = shape === "one-wall" || shape === "L" ? topSpec(k.peninsula, 12) : undefined;

  const runs: Run[] = [];
  switch (shape) {
    case "L":
      runs.push(newRun("r0", 0, walls[0], [0, 0], 0), newRun("r1", 1, walls[1], [0, walls[1]], 270));
      break;
    case "U":
      runs.push(newRun("r0", 0, walls[0], [0, walls[0]], 270), newRun("r1", 1, walls[1], [0, 0], 0), newRun("r2", 2, walls[2], [walls[1], 0], 90));
      break;
    case "galley": {
      // wall to wall: a fridge face on one side still leaves 42 in to the counter across (46.5 in between counters)
      const back = FRIDGE_DEPTH + AISLE + COUNTER_DEPTH;
      const len = Math.max(walls[0], walls[1]);
      runs.push(newRun("r0", 0, walls[0], [0, 0], 0), newRun("r1", 1, walls[1], [len, back], 180));
      break;
    }
    default:
      runs.push(newRun("r0", 0, walls[0], [0, 0], 0));
  }
  const nWall = runs.length;
  const main = shape === "U" ? 1 : 0;
  let pen: number | undefined;
  if (penSpec && walls[0] >= BASE_DEPTH * 2) {
    // Like a U's right leg: starts at the main run's open end and goes down the page, cabinets facing the kitchen.
    const p = newRun(`r${runs.length}`, runs.length, BASE_DEPTH + penSpec.length, [walls[0], 0], 90, true);
    p.peninsula = true;
    pen = runs.length;
    runs.push(p);
  }

  // Corners: who holds the corner cabinet, and which kind.
  const len = runs.map((r) => r.length);
  const type = (a: number, b: number): Corner["type"] => (a >= LS_MIN_RUN && b >= LS_MIN_RUN ? "LS" : "BBC");
  const mk = (owner: number, ownerEnd: End, ret: number, retEnd: End, t: Corner["type"]): Corner => ({ owner, ownerEnd, ret, retEnd, type: t, width: CORNER_W[t], retWidth: CORNER_RET[t] });
  const corners: Corner[] = [];
  const penType = pen !== undefined ? type(len[0], len[pen]) : undefined;
  if (shape === "L") {
    const t = type(len[0], len[1]);
    const need = CORNER_W[t] + (penType ? CORNER_W[penType] : 0);
    // the main (top) run holds the corner unless it is too short and the other one is not
    if (len[0] >= need || len[1] < CORNER_W[t]) corners.push(mk(0, "lo", 1, "hi", t));
    else corners.push(mk(1, "hi", 0, "lo", t));
  } else if (shape === "U") {
    const ta = type(len[0], len[1]);
    const tb = type(len[2], len[1]);
    if (len[1] >= CORNER_W[ta] + CORNER_W[tb]) corners.push(mk(1, "lo", 0, "hi", ta), mk(1, "hi", 2, "lo", tb));
    else corners.push(mk(0, "hi", 1, "lo", ta), mk(2, "lo", 1, "hi", tb)); // a short middle run: the legs hold the corners
  }
  if (pen !== undefined && penType) corners.push(mk(0, "hi", pen, "lo", penType));
  // corner cabinets that do not fit their run (with the corners it butts into) get smaller, or none
  runs.forEach((run, r) => {
    const mine = corners.filter((c) => c.owner === r);
    const returns = corners.filter((c) => c.ret === r).reduce((s, c) => s + BASE_DEPTH + c.retWidth, 0);
    const avail = Math.max(0, run.length - returns);
    const total = mine.reduce((s, c) => s + c.width, 0);
    if (!mine.length || total <= avail) return;
    const per = Math.floor(avail / mine.length / 3) * 3;
    for (const c of mine) {
      if (c.type === "LS" && per >= CORNER_W.LS) continue;
      c.type = "BBC";
      c.width = per >= BASE_DEPTH ? Math.min(CORNER_W.BBC, per) : 0;
      c.retWidth = c.width ? CORNER_RET.BBC : 0;
    }
  });

  const cornerLo = runs.map((_, r) => corners.some((c) => (c.owner === r && c.ownerEnd === "lo") || (c.ret === r && c.retEnd === "lo")));
  const cornerHi = runs.map((_, r) => corners.some((c) => (c.owner === r && c.ownerEnd === "hi") || (c.ret === r && c.retEnd === "hi")));
  const use = useOf(runs, corners);

  const prefer: Array<{ run: number; end: End }> =
    shape === "L"
      ? [{ run: 0, end: "hi" }, { run: 1, end: "lo" }]
      : shape === "U"
        ? [{ run: 2, end: "hi" }, { run: 0, end: "lo" }]
        : shape === "galley"
          ? [{ run: 0, end: "hi" }, { run: 1, end: "hi" }, { run: 0, end: "lo" }, { run: 1, end: "lo" }]
          : [{ run: 0, end: "hi" }, { run: 0, end: "lo" }];
  const ends = prefer.filter((e) => !(e.end === "lo" ? cornerLo[e.run] : cornerHi[e.run]));

  const top = wallTop(k);
  return {
    k,
    shape,
    walls,
    runs,
    nWall,
    main,
    pen,
    penSpec: pen !== undefined ? penSpec : undefined,
    island: topSpec(k.island, 24),
    corners,
    use,
    cornerLo,
    cornerHi,
    ends,
    rw: snapWidth(k.appliances?.rangeWidth, RANGE_WIDTHS, 30),
    fw: snapWidth(k.appliances?.fridgeWidth, FRIDGE_WIDTHS, 36),
    panel: k.uppers ? PANEL_T : 0,
    top,
    tallUnits: Math.max(0, Math.min(4, Math.round(Number(k.tallUnits) || 0))),
  };
}

/** The part of each run left for appliances and cabinets once the corners take theirs. */
function useOf(runs: Run[], corners: Corner[]): Array<[number, number]> {
  return runs.map((run, r): [number, number] => {
    let lo = 0;
    let hi = run.length;
    for (const c of corners) {
      if (c.owner === r) {
        const w = c.width > 0 ? c.width : BASE_DEPTH;
        if (c.ownerEnd === "lo") lo = Math.max(lo, w);
        else hi = Math.min(hi, run.length - w);
      }
      if (c.ret === r) {
        const d = BASE_DEPTH + c.retWidth;
        if (c.retEnd === "lo") lo = Math.max(lo, d);
        else hi = Math.min(hi, run.length - d);
      }
    }
    return [round2(lo), round2(Math.max(lo, hi))];
  });
}

/** Blind corner bases come 42 and 45 in wide: the wider one takes up 3 odd inches that would be a filler. */
const BBC_WIDE = 45;
const BBC_WIDE_COST = 1;

/** Set the corner cabinet widths (a plan's choice) and what they leave of each run. */
function setCornerWidths(g: KGeo, widths: number[]) {
  g.corners.forEach((c, i) => {
    if (widths[i] !== undefined) c.width = widths[i];
  });
  g.use = useOf(g.runs, g.corners);
}

// ---------------------------------------------------------------- kitchen planning (scored search)

interface Slot {
  run: number;
  from: number;
  to: number;
}

interface KitchenPlan {
  sink?: Slot;
  dw?: Slot;
  range?: Slot;
  fridge?: Slot;
  /** Fridge side panel on the counter side (only with a deep cabinet above the fridge). */
  panel?: Slot;
  talls: Slot[];
  /** Compact appliances used in place of the full size ones (a short kitchen). */
  compact?: { dw: boolean; range: boolean };
  /** Search cost of this plan (lower is better). */
  cost: number;
  /** Corner cabinet widths the plan was made with, in KGeo.corners order (a blind corner may be 45 in). */
  cornerWidths?: number[];
}

/** What one search assumes: the dishwasher and range widths, and the island's center line (plan x) and half length. */
interface PlanOpts {
  dw: number;
  rw: number;
  island?: { cx: number; half: number };
}

interface Span {
  a: number;
  b: number;
  /** A fridge or tall unit stands at this edge (otherwise it is the counter running on, or a corner). */
  aBlock: boolean;
  bBlock: boolean;
  /** This edge is the side of the corner cabinet this run holds (no filler belongs there). */
  aCorner: boolean;
  bCorner: boolean;
  /** This edge is just past the 3 in filler in front of another run's blind corner (a small gap here joins that filler). */
  aRet?: boolean;
  bRet?: boolean;
}

interface Cand {
  run: number;
  from: number;
  to: number;
  span: Span;
  /** Nearest landing blocker (fridge, tall, counter end) on each side. */
  le: number;
  re: number;
  land: number;
  c0: number;
  /** c0 plus this candidate's own leg of the work triangle to the fridge (and its best dishwasher spot): a lower bound used to prune. */
  lb: number;
  px: number;
  py: number;
  /** Its leg of the work triangle to the fridge. */
  leg: number;
  /** What its placement changes in the span's filler and box costs (ranges: included in c0). */
  gap: number;
  /** Sinks: the dishwasher spots beside it, each with the span cost of the sink and dishwasher together and the sink landing cost with it. */
  dws?: Array<DwOpt & { gap: number; land: number }>;
  /** Ranges: the cost of a W9 over the 12 in base past the hood at an open run end, on each side. */
  hood?: [number, number];
}

interface DwOpt {
  slot?: Slot;
  c: number;
}

interface Config {
  cost: number;
  fixed: Array<Slot & { kind: "fridge" | "panel" | "tall" }>;
  fridge?: Slot;
  /** Which end of its run the fridge stands at (its counter side faces the other way). */
  fridgeEnd?: End;
  panel?: Slot;
  talls: Slot[];
}

const SINK_W_COST: Record<number, number> = { 36: 0, 33: 2, 30: 4, 24: 40 };
/** A landing that misses the guideline at all fails its check: that costs a step on top of the inches short. */
const LAND_STEP = 15;
const short = (inches: number) => (inches > 0.01 ? inches * 6 + LAND_STEP : 0);
const landSink = (l: number, r: number) => short(Math.max(0, 24 - Math.max(l, r)) + Math.max(0, 18 - Math.min(l, r)));
const landRange = (l: number, r: number) => short(Math.max(0, 15 - Math.max(l, r)) + Math.max(0, 12 - Math.min(l, r)));
const landFridge = (l: number) => short(Math.max(0, 15 - l));
/**
 * The landing the search counts on one side of a piece, `len` inches to the next blocker or the run
 * end: `fixed` inches of counter past the span (the corner it runs into), the dishwasher top `dw`
 * beside it, and the cabinets in between. A gap under 9 in holds no cabinet, only a filler, so it
 * counts no more than a normal 3 in filler would: the search never buys landing with a wide filler
 * (the checks still measure the real counter).
 */
const sideLand = (len: number, fixed = 0, dw = 0) => {
  const g = Math.max(0, len - fixed - dw);
  return fixed + dw + (g < 9 - 1e-6 ? Math.min(g, 3) : g);
};
/** A base gap too small for a cabinet makes a wide filler (3.5 to 9 in): avoided whenever a wider cabinet or a shift can take it. */
const AWKWARD = 25;
const awkward = (g: number) => (g >= 3.5 - 1e-6 && g < 9 - 1e-6 ? AWKWARD + (g - 3.5) : 0);
/** One base filler: up to 3 in is normal, a hair more is a little worse, 3.5 in or more is awkward. */
const fillerCost = (w: number) => (w <= 3 + 1e-6 ? 0 : w < 3.5 - 1e-6 ? 0.5 + (w - 3) * 0.5 : AWKWARD + (w - 3.5));
/**
 * A 9 in box at an open run end (a gap of 9 to 12 in: a B9 below, a W9 above): a wider neighbor and
 * a filler of 3 in or less read better when that costs nothing else. Kept small, so it does not
 * trade away a landing or the work triangle.
 */
const NARROW_END = 1;
/** The W9 over a 12 in base past the range at an open run end (the hood's 1 in filler leaves 11 in): 15 in there makes it a W12. */
const NARROW_HOOD = 4;
const narrowEnd = (g: number) => (g >= 9 - 1e-6 && g < 12 - 1e-6 ? NARROW_END : 0);
/**
 * Cost of one leg of the work triangle (4 to 9 ft is easiest). `soft`: a long kitchen (main run
 * over 14 ft), where a long leg is the price of a sink that faces the island.
 */
const legCost = (ft: number, soft = false) => Math.max(0, 4 - ft) * 8 + Math.max(0, ft - 9) * (soft ? 2 : 8) + (ft < 4 - 0.01 || ft > 9 + 0.01 ? 3 : 0);
/**
 * Per inch of the sink's center off the island's center line (the sink reads right across from the
 * island), and per inch more once it is no longer across from the island (within 12 in of its end).
 */
const ISLAND_SINK = 0.5;
const ISLAND_SINK_OFF = 2;
/** A range closer than 12 in to an open run end (no landing, pot handles over the end): per inch short. */
const RANGE_END = 4;
/** Using a compact dishwasher or range when a full size one was asked for. */
const COMPACT_COST = 6;
/** A dishwasher right beside the range (its door opens in front of the cook). */
const DW_BY_RANGE = 8;
/** Main run length over which triangle legs are softened (14 ft). */
const LONG_MAIN = 168;

/** Every way to stand the fridge and the tall units at the open run ends. */
function configs(g: KGeo): Config[] {
  const { k, ends } = g;
  const out: Config[] = [];
  const fridgeOpts: Array<number | undefined> = k.appliances?.fridge ? [...ends.map((_, i) => i), undefined] : [undefined];
  for (const fi of fridgeOpts) {
    for (let n = g.tallUnits; n >= 0; n--) {
      const others = ends.map((_, i) => i).filter((i) => i !== fi);
      const order = fi !== undefined ? [fi, ...others] : others;
      const placements: number[][] = [];
      if (n === 0) placements.push([]);
      else {
        for (const e of order) placements.push(Array(n).fill(e));
        if (n >= 2)
          for (let a = 0; a < order.length; a++)
            for (let b = a + 1; b < order.length; b++) placements.push([...Array(Math.ceil(n / 2)).fill(order[a]), ...Array(Math.floor(n / 2)).fill(order[b])]);
      }
      for (const pl of placements) {
        const cfg = stackConfig(g, fi, pl);
        if (!cfg) continue;
        cfg.cost += 200 * (g.tallUnits - n);
        if (k.appliances?.fridge && fi === undefined) cfg.cost += 1000;
        if (fi !== undefined) {
          cfg.cost += 3 * pl.filter((e) => e !== fi).length; // tall units read best beside the fridge
          // a fridge on the main run swings its door into the island walkway and pushes the island out;
          // at the end of a side run the island across can be its landing (NKBA: within 48 in)
          if (g.island && ends[fi].run === g.main) cfg.cost += 6;
          cfg.cost += 0.01 * fi;
        }
        out.push(cfg);
      }
    }
  }
  return out.sort((a, b) => a.cost - b.cost);
}

/** Stand the tall units (outermost) and the fridge (then its panel) at their ends. Null when they do not fit. */
function stackConfig(g: KGeo, fi: number | undefined, talls: number[]): Config | null {
  const { ends, use, fw, panel } = g;
  const cfg: Config = { cost: 0, fixed: [], talls: [] };
  const byEnd = new Map<number, Array<"tall" | "fridge">>();
  for (const e of talls) byEnd.set(e, [...(byEnd.get(e) || []), "tall"]);
  if (fi !== undefined) byEnd.set(fi, [...(byEnd.get(fi) || []), "fridge"]);
  const usedOn = new Map<number, number>();
  for (const [ei, items] of byEnd) {
    const { run, end } = ends[ei];
    const [lo, hi] = use[run];
    const fridgeHere = fi !== undefined && ends[fi].run === run;
    const free = hi - lo - (fridgeHere ? fw + panel : 0);
    const tw = free >= 180 ? 30 : 24;
    let cur = end === "lo" ? lo : hi;
    for (const it of items) {
      const parts: Array<{ kind: "tall" | "fridge" | "panel"; w: number }> = it === "tall" ? [{ kind: "tall", w: tw }] : [{ kind: "fridge", w: fw }, ...(panel ? [{ kind: "panel" as const, w: panel }] : [])];
      for (const p of parts) {
        const s: Slot = end === "lo" ? { run, from: round2(cur), to: round2(cur + p.w) } : { run, from: round2(cur - p.w), to: round2(cur) };
        cur = end === "lo" ? cur + p.w : cur - p.w;
        cfg.fixed.push({ ...s, kind: p.kind });
        if (p.kind === "tall") cfg.talls.push(s);
        if (p.kind === "fridge") {
          cfg.fridge = s;
          cfg.fridgeEnd = end;
        }
        if (p.kind === "panel") cfg.panel = s;
      }
    }
    usedOn.set(run, (usedOn.get(run) || 0) + Math.abs(cur - (end === "lo" ? lo : hi)));
  }
  for (const [run, used] of usedOn) if (used > use[run][1] - use[run][0] + 0.01) return null;
  return cfg;
}

/** Free spans of each run's usable part around the fixed pieces. */
function spansOf(g: KGeo, cfg: Config): Span[][] {
  return g.runs.map((_, r) => {
    const [lo, hi] = g.use[r];
    const ownLo = g.corners.some((c) => c.owner === r && c.ownerEnd === "lo" && c.width > 0);
    const ownHi = g.corners.some((c) => c.owner === r && c.ownerEnd === "hi" && c.width > 0);
    const retLo = g.corners.some((c) => c.ret === r && c.retEnd === "lo" && c.type === "BBC" && c.retWidth > 0);
    const retHi = g.corners.some((c) => c.ret === r && c.retEnd === "hi" && c.type === "BBC" && c.retWidth > 0);
    const fixed = cfg.fixed.filter((f) => f.run === r).sort((a, b) => a.from - b.from);
    const out: Span[] = [];
    let a = lo;
    let aBlock = false;
    for (const f of fixed) {
      if (f.from > a + 0.01) out.push({ a, b: f.from, aBlock, bBlock: true, aCorner: !aBlock && ownLo, bCorner: false, aRet: !aBlock && retLo });
      a = Math.max(a, f.to);
      aBlock = true;
    }
    if (hi > a + 0.01) out.push({ a, b: hi, aBlock, bBlock: false, aCorner: !aBlock && ownLo, bCorner: ownHi, aRet: !aBlock && retLo, bRet: retHi });
    return out;
  });
}

/**
 * Cost of a gap left at a span edge: a filler of 3.5 in or more is awkward, any filler against the
 * corner cabinet is wrong, a filler up to 3 in beside a fridge or tall unit is normal, and a 9 in box
 * at an open run end is a little worse than a wider neighbor.
 */
function edgeGap(g: number, edge: Edge): number {
  // past a blind corner's 3 in filler: the gap and the leftover inches join that filler (under 8 in no cabinet fits)
  if (edge === "ret") return cornerFillers(3 + g, 1).reduce((t, w) => t + fillerCost(w), 0);
  if (edge === "block") return g >= 9 - 1e-6 ? 0 : fillerCost(g);
  if (edge === "corner") return g > 0.25 && g < 9 - 1e-6 ? 4 + awkward(g) : 0;
  return awkward(g) + narrowEnd(g);
}
/** Each cabinet box a gap is filled with costs a little: fewer, wider cabinets read cleaner (B36 + B33, not B21 + B21 + B27). */
const BOX = 0.3;
const boxes = (g: number) => (g >= 9 - 1e-6 ? Math.ceil(g / 36 - 1e-9) : 0);
/** The odd inches of a gap filled with cabinets end up as a small filler between them and the next piece. */
const oddFiller = (g: number) => (g >= 9 - 1e-6 && g - 3 * Math.floor(g / 3 + 1e-9) >= 0.5 ? 0.2 : 0);
/** A gap at a span edge: its filler and its cabinet boxes. */
const gapCost = (g: number, edge: Edge) => edgeGap(g, edge) + BOX * boxes(g) + oddFiller(g);
type Edge = "corner" | "block" | "plain" | "ret";
const aEdge = (sp: Span): Edge => (sp.aCorner ? "corner" : sp.aBlock ? "block" : sp.aRet ? "ret" : "plain");
const bEdge = (sp: Span): Edge => (sp.bCorner ? "corner" : sp.bBlock ? "block" : sp.bRet ? "ret" : "plain");

/**
 * Spots for a piece in [a, b]: 3 in steps from the start, and near the end also 3 in steps from the
 * end (so the odd inches can sit at either end; further from the end they land in a gap with
 * cabinets in it, where they make a small filler either way).
 */
function positions(a: number, b: number, w: number): number[] {
  const out: number[] = [];
  for (let x = a; x + w <= b + 1e-6; x += 3) out.push(round2(x));
  const e = round2(b - w);
  const odd = round2((b - a - w) % 3);
  if (odd > 0.01 && Math.abs(odd - 3) > 0.01) for (let x = e; x >= a - 1e-6 && x >= e - 12 - 1e-6; x -= 3) out.push(round2(x));
  else if (e >= a - 1e-6 && !out.some((v) => Math.abs(v - e) < 0.01)) out.push(e);
  return out;
}

/** Cabinet run along the walls (each corner counted once). */
function wallRun(g: KGeo): number {
  const corners = g.corners.filter((c) => c.owner < g.nWall && c.ret < g.nWall).length;
  return g.runs.slice(0, g.nWall).reduce((s, r) => s + r.length, 0) - BASE_DEPTH * corners;
}

/**
 * The best plan, searched with the full size appliances and, under 11 ft of run, also with an
 * 18 in dishwasher and a 24 in range (used only when they make the kitchen work better).
 */
function cachedPlan(g: KGeo, island?: { cx: number; half: number }): KitchenPlan {
  const key = JSON.stringify([g.shape, g.walls, g.pen !== undefined ? g.penSpec : 0, !!g.island, g.rw, g.fw, g.panel, g.tallUnits, g.k.appliances, island ? [round2(island.cx), round2(island.half)] : null]);
  const hit = PLAN_CACHE.get(key);
  if (hit) return hit;
  const app = g.k.appliances || ({} as KitchenSpec["appliances"]);
  const opts: PlanOpts[] = [{ dw: DW_WIDTH, rw: g.rw, island }];
  if (wallRun(g) < COMPACT_RUN - 0.01) {
    const dws = app.dishwasher ? [DW_WIDTH, DW_SLIM] : [DW_WIDTH];
    const rws = app.range && g.rw > RANGE_SLIM ? [g.rw, RANGE_SLIM] : [g.rw];
    for (const dw of dws) for (const rw of rws) if (dw !== DW_WIDTH || rw !== g.rw) opts.push({ dw, rw, island });
  }
  // every blind corner at full size may also be a BBC45, when its run has the 3 in to give
  const full = g.corners.map((c) => c.width);
  const wide = g.corners
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => c.type === "BBC" && c.width === CORNER_W.BBC && g.use[c.owner][1] - g.use[c.owner][0] >= BBC_WIDE - CORNER_W.BBC + 9 - 0.01)
    .map(({ i }) => i);
  const widthSets: number[][] = [];
  for (let m = 0; m < 1 << wide.length; m++) widthSets.push(full.map((w, i) => (wide.some((j, bit) => j === i && m & (1 << bit)) ? BBC_WIDE : w)));
  let plan: KitchenPlan | undefined;
  for (const widths of widthSets) {
    setCornerWidths(g, widths);
    const nWide = widths.filter((w, i) => w !== full[i]).length;
    for (const o of opts) {
      const p = planKitchen(g, o);
      const compact = { dw: o.dw !== DW_WIDTH, range: o.rw !== g.rw };
      p.cost += COMPACT_COST * ((compact.dw ? 1 : 0) + (compact.range ? 1 : 0)) + BBC_WIDE_COST * nWide;
      if (compact.dw || compact.range) p.compact = { dw: compact.dw && !!p.dw, range: compact.range && !!p.range };
      p.cornerWidths = widths;
      if (!plan || p.cost < plan.cost - 1e-9) plan = p;
    }
  }
  setCornerWidths(g, full);
  if (PLAN_CACHE.size >= 64) PLAN_CACHE.delete(PLAN_CACHE.keys().next().value as string);
  PLAN_CACHE.set(key, plan!);
  return plan!;
}
const PLAN_CACHE = new Map<string, KitchenPlan>();

function planKitchen(g: KGeo, o: PlanOpts): KitchenPlan {
  const { k, runs, use, main, nWall } = g;
  const rw = o.rw;
  const app = k.appliances || ({} as KitchenSpec["appliances"]);
  const wantSink = !!app.sink;
  const wantDw = !!app.dishwasher;
  const wantRange = !!app.range;
  const point = (run: number, s: number) => runPoint(runs[run], s, BASE_DEPTH);
  const mid = (r: number) => (use[r][0] + use[r][1]) / 2;
  const soft = runs[main].length > LONG_MAIN + 0.01;
  const leg = (ft: number) => legCost(ft, soft);
  // a 12 in base past the range at an open run end leaves 11 in beside the hood's 1 in filler: a W9 up there
  const hoodUp = !!(k.uppers && app.hood);
  const hoodEnd = (gap: number, edge: Edge) => (hoodUp && edge === "plain" && gap >= 12 - 1e-6 && gap < 13 - 1e-6 ? NARROW_HOOD : 0);

  let best = Infinity;
  let pick: { cfg: Config; s?: Cand; d?: Slot; r?: Cand } | undefined;

  for (const cfg of configs(g)) {
    if (cfg.cost >= best) continue;
    const spans = spansOf(g, cfg);
    const blockers = (r: number) => cfg.fixed.filter((f) => f.run === r && f.kind !== "panel");
    const edges = (r: number, s: Span): [number, number] => [s.aBlock ? s.a : 0, s.bBlock ? s.b : runs[r].length];
    // longest free span on each wall run (for "the range belongs on another wall")
    const freeOn = spans.map((sp, r) => (r < nWall ? Math.max(0, ...sp.map((s) => s.b - s.a)) : 0));
    const otherFree = runs.map((_, r) => Math.max(0, ...freeOn.filter((_, i) => i !== r)));

    // fridge landing on its counter side
    let F: { run: number; dir: 1 | -1; fe: number; lim: number; fixed: number; px: number; py: number; c0: number } | undefined;
    if (cfg.fridge) {
      const fs = cfg.fridge;
      const slotFrom = Math.min(fs.from, cfg.panel?.from ?? fs.from);
      const slotTo = Math.max(fs.to, cfg.panel?.to ?? fs.to);
      const dir: 1 | -1 = cfg.fridgeEnd === "lo" ? 1 : -1;
      const fe = dir === 1 ? slotTo : slotFrom;
      const others = blockers(fs.run).filter((b) => b.kind !== "fridge");
      const lim = dir === 1 ? Math.min(runs[fs.run].length, ...others.filter((b) => b.from >= fe - 0.01).map((b) => b.from)) : Math.max(0, ...others.filter((b) => b.to <= fe + 0.01).map((b) => b.to));
      // the counter past the fridge's span (a corner it runs into) counts as it is
      const fsp = spans[fs.run].find((s) => (dir === 1 ? Math.abs(s.a - fe) < 0.01 : Math.abs(s.b - fe) < 0.01));
      const fixed = fsp ? Math.max(0, dir === 1 ? lim - fsp.b : fsp.a - lim) : Math.abs(lim - fe);
      const [px, py] = point(fs.run, (fs.from + fs.to) / 2);
      F = { run: fs.run, dir, fe, lim, fixed, px, py, c0: landFridge(sideLand(Math.abs(lim - fe), fixed)) };
    }

    // Filler gaps and cabinet boxes in every span as it is; each candidate carries the change its own
    // placement makes (gap), so the bounds below see it before the pair is tried.
    // an empty span: beside a blind corner's return its fillers take the leftover, otherwise one filler (or cabinets)
    const spanAwk = (sp: Span) =>
      sp.aRet && sp.bRet
        ? cornerFillers(sp.b - sp.a + 6, 2).reduce((t, w) => t + fillerCost(w), 0) + BOX * boxes(sp.b - sp.a)
        : gapCost(sp.b - sp.a, sp.aRet || sp.bRet ? "ret" : sp.aCorner || sp.bCorner ? "corner" : sp.aBlock || sp.bBlock ? "block" : "plain");
    const awkTotal = spans.reduce((t, sp) => t + sp.reduce((u, x) => u + spanAwk(x), 0), 0);
    const placed = (sp: Span, a: number, b: number) => gapCost(a - sp.a, aEdge(sp)) + gapCost(sp.b - b, bEdge(sp)) - spanAwk(sp);
    const legTo = (px: number, py: number) => (F ? leg(Math.hypot(px - F.px, py - F.py) / 12) : 0);
    const base0 = cfg.cost + (F ? F.c0 : 0) + awkTotal;

    // sink candidates on every run that can take one (wall runs and the peninsula)
    const sinks: Array<Cand | undefined> = [];
    if (wantSink) {
      for (let r = 0; r < runs.length; r++) {
        const short = use[r][1] - use[r][0] < 54;
        const widths = short ? [...SINK_WIDTHS, 24] : SINK_WIDTHS;
        const runCost = r === main ? 0 : r === g.pen ? 12 : 8;
        for (const sp of spans[r]) {
          const [le, re] = edges(r, sp);
          for (const w of widths) {
            for (const from of positions(sp.a, sp.b, w)) {
              const to = round2(from + w);
              const land = landSink(sideLand(from - le, Math.max(0, sp.a - le)), sideLand(re - to, Math.max(0, re - sp.b)));
              const c = (from + to) / 2;
              const [px, py] = point(r, c);
              // with an island the sink faces it: on (or near) the island's center line
              const off = o.island ? Math.abs(px - o.island.cx) : 0;
              const facing = o.island ? off * ISLAND_SINK + Math.max(0, off - (o.island.half - 12)) * ISLAND_SINK_OFF : 0;
              const c0 = land + (SINK_W_COST[w] ?? 0) + runCost + Math.abs(c - mid(r)) / (r === main ? 24 : 48) + facing;
              const cand: Cand = { run: r, from, to, span: sp, le, re, land, c0, lb: 0, px, py, leg: legTo(px, py), gap: 0 };
              // each dishwasher spot: the span cost of the pair, and the sink landing with the dishwasher top
              // counted as it is (a gap past it under 9 in is only a filler), its change carried in c
              cand.dws = dwOptions(g, cand, wantDw, o.dw).map((d) => {
                const dl = sinkLand(cand, d.slot, le, re);
                return { ...d, c: d.c + dl - land, land: dl, gap: placed(sp, d.slot ? Math.min(from, d.slot.from) : from, d.slot ? Math.max(to, d.slot.to) : to) };
              });
              cand.lb = c0 + cand.leg + Math.min(...cand.dws.map((d) => d.c + d.gap));
              sinks.push(cand);
            }
          }
        }
      }
    }
    sinks.sort((a, b) => a!.lb - b!.lb);
    sinks.push(undefined);

    // range candidates on the wall runs (never on a peninsula or island)
    const ranges: Array<Cand | undefined> = [];
    if (wantRange) {
      for (let r = 0; r < nWall; r++) {
        for (const sp of spans[r]) {
          const [le, re] = edges(r, sp);
          for (const from of positions(sp.a, sp.b, rw)) {
            const to = round2(from + rw);
            const land = landRange(sideLand(from - le, Math.max(0, sp.a - le)), sideLand(re - to, Math.max(0, re - sp.b)));
            const c = (from + to) / 2;
            const [px, py] = point(r, c);
            // never right at an open run end: 12 in of counter beyond it keeps pot handles over the counter
            const openLo = !sp.aBlock && !g.cornerLo[r] ? Math.max(0, 12 - from) : 0;
            const openHi = !sp.bBlock && !g.cornerHi[r] ? Math.max(0, 12 - (runs[r].length - to)) : 0;
            const gap = placed(sp, from, to);
            const hood: [number, number] = [hoodEnd(from - sp.a, aEdge(sp)), hoodEnd(sp.b - to, bEdge(sp))];
            const c0 = land + Math.abs(c - mid(r)) / 48 + (openLo + openHi) * RANGE_END + gap + hood[0] + hood[1];
            const lg = legTo(px, py);
            ranges.push({ run: r, from, to, span: sp, le, re, land, c0, lb: c0 + lg, px, py, leg: lg, gap, hood });
          }
        }
      }
    }
    ranges.sort((a, b) => a!.lb - b!.lb);
    ranges.push(undefined);
    const missS = wantSink ? 1000 : 0;
    const missR = wantRange ? 1000 : 0;
    const minR = ranges[0] ? ranges[0].lb : missR;

    // Branch and bound: candidates are sorted by a lower bound of their share (missing last), and
    // the terms added below only add (a sink and range sharing a span can shift the filler costs a
    // little, far less than the cost of sharing it), so a branch whose bound reaches the best is done.
    for (const S of sinks) {
      if (base0 + (S ? S.lb : missS + (wantDw ? 300 : 0)) + minR >= best) break;
      const dws = S ? S.dws! : [{ c: wantDw ? 300 : 0, gap: 0, land: 0 } as DwOpt & { gap: number; land: number }];
      for (const D of dws) {
        const base = base0 + (S ? S.c0 : missS) + D.c + D.gap;
        const sExtra = S ? S.leg : 0;
        if (base + sExtra + minR >= best) continue;
        for (const R of ranges) {
          const r0 = R ? R.c0 : missR;
          if (base + sExtra + (R ? R.lb : missR) >= best) break;
          if (R && S && R.run === S.run && R.from < S.to - 0.01 && S.from < R.to - 0.01) continue;
          if (R && D.slot && R.run === D.slot.run && R.from < D.slot.to - 0.01 && D.slot.from < R.to - 0.01) continue;
          let x = 0;
          let sGroup: [number, number] | undefined;
          if (S) sGroup = D.slot ? [Math.min(S.from, D.slot.from), Math.max(S.to, D.slot.to)] : [S.from, S.to];
          if (S && R && R.run === S.run) {
            let sle = S.le;
            let sre = S.re;
            let rle = R.le;
            let rre = R.re;
            if (R.to <= S.from + 0.01) {
              sle = Math.max(sle, R.to);
              rre = Math.min(rre, S.from);
            } else {
              sre = Math.min(sre, R.from);
              rle = Math.max(rle, S.to);
            }
            x += sinkLand(S, D.slot, sle, sre) - D.land;
            // the range's side toward the sink runs past the dishwasher when it stands between them
            const dw = D.slot ? D.slot.to - D.slot.from : 0;
            const rdl = D.slot && Math.abs(rle - S.to) < 0.01 && Math.abs(D.slot.from - S.to) < 0.01 ? dw : 0;
            const rdr = D.slot && Math.abs(rre - S.from) < 0.01 && Math.abs(D.slot.to - S.from) < 0.01 ? dw : 0;
            x += landRange(sideLand(R.from - rle, Math.max(0, R.span.a - rle), rdl), sideLand(rre - R.to, Math.max(0, rre - R.span.b), rdr)) - R.land;
            // counter between the range and the sink (a dishwasher top counts): 24 in or more reads best
            const gap = R.from >= S.to - 0.01 ? R.from - S.to : S.from - R.to;
            x += 10 + Math.max(0, 24 - gap) * 3;
            if (otherFree[S.run] >= 60) x += 40; // another wall has room for the range
            // an open dishwasher door right in front of the cook: better with a cabinet between (a filler is not one)
            if (D.slot && (Math.abs(D.slot.to - R.from) < 9 - 0.01 || Math.abs(R.to - D.slot.from) < 9 - 0.01)) x += DW_BY_RANGE;
          }
          if (F) {
            let lim = F.lim;
            let fixed = F.fixed;
            let dw = 0;
            for (const B of [S, R]) {
              if (!B || B.run !== F.run) continue;
              const edge = F.dir === 1 ? B.from : B.to;
              if (F.dir === 1 ? B.from >= F.fe - 0.01 && edge < lim + 0.01 : B.to <= F.fe + 0.01 && edge > lim - 0.01) {
                lim = edge;
                fixed = 0;
                // the dishwasher beside the sink, on the fridge's side: its top is landing
                dw = B === S && D.slot && Math.abs((F.dir === 1 ? D.slot.to : D.slot.from) - edge) < 0.01 ? D.slot.to - D.slot.from : 0;
              }
            }
            x += landFridge(sideLand(Math.abs(lim - F.fe), fixed, dw)) - F.c0;
          }
          // work triangle: every leg that exists
          if (S && F) x += S.leg;
          if (R && F) x += R.leg;
          if (S && R) {
            const l1 = Math.hypot(S.px - R.px, S.py - R.py) / 12;
            x += leg(l1);
            if (F) x += Math.max(0, l1 + Math.hypot(R.px - F.px, R.py - F.py) / 12 + Math.hypot(F.px - S.px, F.py - S.py) / 12 - 26) * (soft ? 1 : 8);
          }
          // a sink and a range in one span: the gaps around and between them, in place of each one's own
          if (S && R && R.span === S.span) {
            const sp = S.span;
            const items = [sGroup!, [R.from, R.to] as [number, number]].sort((a, b) => a[0] - b[0]);
            const between = items[1][0] - items[0][1];
            x += gapCost(items[0][0] - sp.a, aEdge(sp)) + awkward(between) + BOX * boxes(between) + oddFiller(between) + gapCost(sp.b - items[1][1], bEdge(sp)) - spanAwk(sp);
            x -= D.gap + R.gap;
            // the range's side toward the sink is no longer a run end
            x -= R.from >= sGroup![1] - 0.01 ? R.hood![0] : R.hood![1];
          }
          const total = base + r0 + x;
          if (total < best - 1e-9) {
            best = total;
            pick = { cfg, s: S, d: D.slot, r: R };
          }
        }
      }
    }
  }

  const plan: KitchenPlan = { talls: [], cost: best };
  if (!pick) return plan;
  const slot = (c?: { run: number; from: number; to: number }) => (c ? { run: c.run, from: c.from, to: c.to } : undefined);
  plan.sink = slot(pick.s);
  plan.dw = slot(pick.d);
  plan.range = slot(pick.r);
  plan.fridge = slot(pick.cfg.fridge);
  plan.panel = slot(pick.cfg.panel);
  plan.talls = pick.cfg.talls.map((t) => slot(t)!);
  return plan;
}

/**
 * The sink's landing cost with its counter running to `le` and `re` (the next blocker or run end):
 * a dishwasher beside it counts (its top is counter), a gap past it only once a cabinet fits (9 in).
 */
function sinkLand(S: Cand, d: Slot | undefined, le: number, re: number): number {
  const w = d ? d.to - d.from : 0;
  const dl = d && Math.abs(d.to - S.from) < 0.01 ? w : 0;
  const dr = d && Math.abs(d.from - S.to) < 0.01 ? w : 0;
  return landSink(sideLand(S.from - le, Math.max(0, S.span.a - le), dl), sideLand(re - S.to, Math.max(0, re - S.span.b), dr));
}

/** Dishwasher spots beside a sink: room to stand at the open door, never at an open run end. */
function dwOptions(g: KGeo, S: Cand, want: boolean, width = DW_WIDTH): DwOpt[] {
  const none: DwOpt = { c: want ? 300 : 0 };
  if (!want) return [none];
  const out: DwOpt[] = [];
  const r = S.run;
  const L = g.runs[r].length;
  const sp = S.span;
  const reach = COUNTER_DEPTH + DW_STAND; // from the corner wall to the near edge of the dishwasher
  for (const [from, to] of [
    [S.to, S.to + width],
    [S.from - width, S.from],
  ]) {
    if (from < sp.a - 0.01 || to > sp.b + 0.01) continue;
    if (g.cornerLo[r] && from < reach - 0.01) continue;
    if (g.cornerHi[r] && L - to < reach - 0.01) continue;
    if (!g.cornerLo[r] && !sp.aBlock && from - sp.a < 9 - 0.01) continue;
    if (!g.cornerHi[r] && !sp.bBlock && sp.b - to < 9 - 0.01) continue;
    const besideTall = (sp.aBlock && Math.abs(from - sp.a) < 0.01) || (sp.bBlock && Math.abs(to - sp.b) < 0.01);
    out.push({ slot: { run: r, from: round2(from), to: round2(to) }, c: besideTall ? 3 : 0 });
  }
  out.push(none);
  return out;
}

// ---------------------------------------------------------------- kitchen pieces

/**
 * With an island the plan is searched with the sink facing the island's planned center line;
 * when the island ends up elsewhere (walkways moved it) or does not fit, the kitchen is planned
 * once more around where it really is.
 */
function layKitchen(area: Area, k: KitchenSpec): AreaLayout {
  const g = kitchenGeo(k);
  if (!g.island) return buildKitchen(area, g).layout;
  const [fa, fb] = islandFrontage(g);
  const planned = { cx: (fa + fb) / 2, half: Math.min(g.island.length, Math.max(0, fb - fa)) / 2 };
  const first = buildKitchen(area, g, planned);
  const run = first.island?.run;
  const got = run ? { cx: run.origin[0] - run.length / 2, half: run.length / 2 } : undefined;
  if (got && Math.abs(got.cx - planned.cx) <= 3 && Math.abs(got.half - planned.half) <= 3) return first.layout;
  return buildKitchen(area, kitchenGeo(k), got).layout;
}

function buildKitchen(area: Area, g: KGeo, planned?: { cx: number; half: number }): { layout: AreaLayout; island?: IslandFit } {
  const k = g.k;
  const plan = cachedPlan(g, planned);
  if (plan.cornerWidths) setCornerWidths(g, plan.cornerWidths);
  const { runs } = g;
  const ceiling = k.ceiling || 96;

  runs.forEach((run, r) => buildBase(g, plan, run, r));
  if (k.uppers) runs.forEach((run, r) => r < g.nWall && buildUppers(g, plan, run, r));
  runs.forEach(mergeFillers);

  // Counters and finished ends.
  runs.forEach((run, r) => {
    const L = run.length;
    if (r === g.pen) {
      if (run.pieces.length && L > COUNTER_DEPTH + 1) run.counter = { from: COUNTER_DEPTH, to: L, depth: g.penSpec!.depth };
      run.finishedEnds = run.pieces.length ? ["end"] : [];
      return;
    }
    const parts = run.pieces.filter((p) => p.elevation < 1 && !["fridge", "tall", "end-panel"].includes(p.kind));
    if (parts.length) {
      run.counter = { from: Math.min(...parts.map((p) => p.x)), to: round2(Math.max(...parts.map((p) => p.x + p.width))), depth: COUNTER_DEPTH };
      // the counter of a return run runs on into the corner
      if (g.corners.some((c) => c.ret === r && c.retEnd === "lo")) run.counter.from = 0;
      if (g.corners.some((c) => c.ret === r && c.retEnd === "hi")) run.counter.to = L;
    }
    const ends: Array<"start" | "end"> = [];
    if (!g.cornerLo[r]) ends.push("start");
    // with a peninsula the main run's corner cabinet shows its side to the seating side
    if (!g.cornerHi[r] || (g.pen !== undefined && r === g.main)) ends.push("end");
    run.finishedEnds = run.pieces.length ? ends : [];
  });

  let island: IslandFit | undefined;
  if (g.island) {
    island = placeIsland(g, runs);
    if (island.run) runs.push(island.run);
  }

  const layout: AreaLayout = { areaId: area.id, kind: "kitchen", runs, ceiling, bounds: boundsOf(runs), checks: [] };
  layout.checks = nkbaChecks(g, layout, plan, island);
  return { layout, island };
}

function buildBase(g: KGeo, plan: KitchenPlan, run: Run, r: number) {
  const L = run.length;
  interface Item {
    from: number;
    to: number;
    p: Omit<Piece, "id" | "x" | "width">;
  }
  const items: Item[] = [];
  const base = (kind: PieceKind, label: string, doors: number, drawers: number): Omit<Piece, "id" | "x" | "width"> => ({ kind, height: BASE_HEIGHT, depth: BASE_DEPTH, elevation: 0, doors, drawers, label });
  // cabinetry runs from cs to ce: a return run stops at the face of the cabinet that holds the corner
  const cs = g.corners.some((c) => c.ret === r && c.retEnd === "lo") ? Math.min(L, BASE_DEPTH) : 0;
  const ce = g.corners.some((c) => c.ret === r && c.retEnd === "hi") ? Math.max(cs, L - BASE_DEPTH) : L;
  let retLoEnd = cs;
  // Blind corner on the other run: a filler of 3 in (2 in at the least, and it takes the remainder)
  // keeps this run's doors and pulls clear of the corner cabinet's door. It is laid with the fill below.
  let fillLo = false;
  let fillHi = false;
  for (const c of [...g.corners].sort((a, b) => (a.retEnd === "lo" ? 0 : 1) - (b.retEnd === "lo" ? 0 : 1))) {
    if (c.owner === r && c.width > 0) {
      const from = c.ownerEnd === "lo" ? 0 : L - c.width;
      items.push({ from, to: from + c.width, p: base("corner-base", `${c.type}${c.width}`, 1, c.type === "LS" ? 0 : 1) });
    }
    if (c.ret === r && c.retWidth > 0) {
      if (c.type === "BBC") {
        if (c.retEnd === "lo") fillLo = true;
        else fillHi = true;
        continue;
      }
      // lazy susan: its second leaf
      const from = c.retEnd === "lo" ? cs : Math.max(retLoEnd, ce - c.retWidth);
      const to = c.retEnd === "lo" ? Math.min(ce, cs + c.retWidth) : ce;
      if (c.retEnd === "lo") retLoEnd = to;
      if (to > from + 0.25) items.push({ from, to, p: base("base", `LS${c.width}`, 1, 0) });
    }
  }
  const on = (s?: Slot) => !!s && s.run === r;
  if (on(plan.sink)) items.push({ from: plan.sink!.from, to: plan.sink!.to, p: base("sink-base", `SB${Math.round(plan.sink!.to - plan.sink!.from)}`, 2, 0) });
  if (on(plan.dw)) items.push({ from: plan.dw!.from, to: plan.dw!.to, p: { ...base("dishwasher", `DW${Math.round(plan.dw!.to - plan.dw!.from)}`, 0, 0), appliance: true } });
  if (on(plan.range)) {
    const w = Math.round(plan.range!.to - plan.range!.from);
    items.push({ from: plan.range!.from, to: plan.range!.to, p: { kind: "range", height: COUNTER_HEIGHT, depth: 25, elevation: 0, doors: 0, drawers: 0, label: `R${w}`, appliance: true } });
  }
  if (on(plan.fridge)) {
    const w = Math.round(plan.fridge!.to - plan.fridge!.from);
    items.push({ from: plan.fridge!.from, to: plan.fridge!.to, p: { kind: "fridge", height: 70, depth: FRIDGE_DEPTH, elevation: 0, doors: 0, drawers: 0, label: `REF${w}`, appliance: true } });
  }
  if (on(plan.panel)) {
    // full-height panel on the counter side: it carries the deep cabinet over the fridge
    items.push({ from: plan.panel!.from, to: plan.panel!.to, p: { kind: "end-panel", height: g.top, depth: BASE_DEPTH, elevation: 0, doors: 0, drawers: 0, label: `REP${BASE_DEPTH}${Math.round(g.top)}` } });
  }
  for (const t of plan.talls) {
    if (t.run !== r) continue;
    const w = Math.round(t.to - t.from);
    items.push({ from: t.from, to: t.to, p: { kind: "tall", height: g.top, depth: BASE_DEPTH, elevation: 0, doors: g.top > 84 ? 4 : 2, drawers: 0, label: `TP${w}${BASE_DEPTH}${Math.round(g.top)}` } });
  }
  items.sort((a, b) => a.from - b.from);

  const drawerNear = on(plan.range) ? [(plan.range!.from + plan.range!.to) / 2] : [];
  const corner = (a: number, b: number) => {
    const lo = fillLo && Math.abs(a - cs) < 0.01;
    const hi = fillHi && Math.abs(b - ce) < 0.01;
    return lo && hi ? "both" : lo ? "start" : hi ? "end" : undefined;
  };
  let x = cs;
  for (const it of items) {
    if (it.from > x + 0.25) fillBase(run, x, it.from, { drawerNear, corner: corner(x, it.from) });
    add(run, { ...it.p, x: round2(it.from), width: round2(it.to - it.from) });
    x = Math.max(x, it.to);
  }
  if (ce > x + 0.25) fillBase(run, x, ce, { drawerNear, corner: corner(x, ce), restAtStart: !g.cornerHi[r] && x > cs + 0.25 });
}

/** Two fillers side by side become one (a remainder next to a corner or hood filler). */
function mergeFillers(run: Run) {
  const fillers = run.pieces.filter((p) => p.kind === "filler").sort((a, b) => a.elevation - b.elevation || a.x - b.x);
  const drop = new Set<Piece>();
  for (let i = 0; i < fillers.length; i++) {
    const a = fillers[i];
    if (drop.has(a)) continue;
    for (let j = i + 1; j < fillers.length; j++) {
      const b = fillers[j];
      if (drop.has(b) || b.elevation !== a.elevation || b.height !== a.height || b.depth !== a.depth) continue;
      if (Math.abs(a.x + a.width - b.x) < 0.01) {
        a.width = round2(a.width + b.width);
        a.label = `F${Math.round(a.width)}`;
        drop.add(b);
      }
    }
  }
  if (drop.size) run.pieces = run.pieces.filter((p) => !drop.has(p));
}

function buildUppers(g: KGeo, plan: KitchenPlan, run: Run, r: number) {
  const L = run.length;
  const top = g.top;
  const h = round2(top - WALL_BOTTOM);
  if (h <= 0 || L <= 0) return;
  type B = { from: number; to: number; kind: "corner" | "filler" | "hood" | "skip" | "fridge" };
  const blocks: B[] = [];
  let ws = 0;
  let we = L;
  const retLo = g.corners.some((c) => c.ret === r && c.retEnd === "lo");
  const retHi = g.corners.some((c) => c.ret === r && c.retEnd === "hi");
  if (retLo) ws = Math.min(L, WALL_DEPTH);
  if (retHi) we = Math.max(ws, L - WALL_DEPTH);
  // a 3 in filler where a return run's wall cabinets meet the corner one, when a cabinet still fits beside it
  const fill3 = we - ws >= (retLo ? 3 : 0) + (retHi ? 3 : 0) + 9;
  if (retLo && fill3) blocks.push({ from: ws, to: ws + 3, kind: "filler" });
  if (retHi && fill3) blocks.push({ from: we - 3, to: we, kind: "filler" });
  for (const c of g.corners) {
    if (c.ret === g.pen) continue; // no wall cabinets on or toward a peninsula
    if (c.owner === r && L >= 24) blocks.push(c.ownerEnd === "lo" ? { from: 0, to: 24, kind: "corner" } : { from: L - 24, to: L, kind: "corner" });
  }
  const on = (s?: Slot) => !!s && s.run === r;
  for (const t of plan.talls) if (t.run === r) blocks.push({ from: t.from, to: t.to, kind: "skip" });
  if (on(plan.panel)) blocks.push({ from: plan.panel!.from, to: plan.panel!.to, kind: "skip" });
  if (on(plan.fridge)) blocks.push({ from: plan.fridge!.from, to: plan.fridge!.to, kind: "fridge" });
  if (on(plan.range)) {
    const { from, to } = plan.range!;
    if (g.k.appliances?.hood) {
      blocks.push({ from, to, kind: "hood" });
      // 1 in filler each side so the wall cabinet doors clear the hood
      for (const f of [
        { from: from - 1, to: from },
        { from: to, to: to + 1 },
      ]) {
        if (f.from < ws - 0.01 || f.to > we + 0.01) continue;
        if (blocks.some((b) => b.from < f.to - 0.01 && f.from < b.to - 0.01)) continue;
        blocks.push({ ...f, kind: "filler" });
      }
    } else blocks.push({ from, to, kind: "skip" });
  }
  blocks.sort((a, b) => a.from - b.from);
  // the corner fillers are 3 in, or 2 in when that leaves wider cabinets beside them (a W27 and 2 in, not a W24 and 5 in)
  const cornerFill = (f: B, room: number, atStart: boolean) => {
    if (room - 3 < 9 - 0.01) return;
    const sum = (len: number) => fillWidths(round2(len)).widths.reduce((t, w) => t + w, 0);
    if (sum(room - 2) > sum(room - 3) + 0.01) {
      if (atStart) f.to = f.from + 2;
      else f.from = f.to - 2;
    }
  };
  if (retLo && fill3) {
    const f = blocks.find((b) => b.kind === "filler" && Math.abs(b.from - ws) < 0.01)!;
    const next = blocks.filter((b) => b !== f && b.from >= f.to - 0.01).reduce((m, b) => Math.min(m, b.from), we);
    cornerFill(f, next - ws, true);
  }
  if (retHi && fill3) {
    const f = blocks.find((b) => b.kind === "filler" && Math.abs(b.to - we) < 0.01)!;
    const prev = blocks.filter((b) => b !== f && b.to <= f.from + 0.01).reduce((m, b) => Math.max(m, b.to), ws);
    cornerFill(f, we - prev, false);
  }
  let wx = ws;
  for (const b of blocks) {
    const from = Math.max(b.from, ws);
    const to = Math.min(b.to, we);
    if (to <= from + 0.01) continue;
    if (from > wx + 0.25) fillWall(run, wx, from, top);
    const w = round2(to - from);
    switch (b.kind) {
      case "corner":
        add(run, { kind: "corner-wall", x: round2(from), width: w, height: h, depth: WALL_DEPTH, elevation: WALL_BOTTOM, doors: 1, drawers: 0, label: `WBC${Math.round(w)}${Math.round(h)}` });
        break;
      case "filler":
        add(run, { kind: "filler", x: round2(from), width: w, height: h, depth: WALL_DEPTH, elevation: WALL_BOTTOM, doors: 0, drawers: 0, label: `F${Math.round(w)}` });
        break;
      case "hood":
        add(run, { kind: "hood", x: round2(from), width: w, height: top - 66, depth: 20, elevation: 66, doors: 0, drawers: 0, label: `HOOD${Math.round(w)}`, appliance: true });
        break;
      case "fridge": {
        const fh = Math.max(12, top - 72);
        add(run, { kind: "wall", x: round2(from), width: w, height: fh, depth: BASE_DEPTH, elevation: top - fh, doors: 2, drawers: 0, label: `W${Math.round(w)}${Math.round(fh)}24` });
        break;
      }
      default:
        break;
    }
    wx = Math.max(wx, to);
  }
  if (we > wx + 0.25) fillWall(run, wx, we, top);
}

// ---------------------------------------------------------------- islands and walkways

interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function runRect(run: Run, s0: number, s1: number, z0: number, z1: number): Rect {
  const pts = [runPoint(run, s0, z0), runPoint(run, s1, z0), runPoint(run, s0, z1), runPoint(run, s1, z1)];
  return {
    x0: Math.min(...pts.map((p) => p[0])),
    y0: Math.min(...pts.map((p) => p[1])),
    x1: Math.max(...pts.map((p) => p[0])),
    y1: Math.max(...pts.map((p) => p[1])),
  };
}

/** What a walkway is measured to: counter edges and the faces of floor pieces (a fridge stands 30 in out). */
function faceRects(run: Run): Rect[] {
  const out: Rect[] = [];
  const c = run.counter;
  if (c && c.to > c.from) {
    const z1 = run.island ? BASE_DEPTH + ISLAND_FRONT : c.depth;
    const z0 = run.island ? z1 - c.depth : 0;
    out.push(runRect(run, c.from, c.to, z0, z1));
  }
  for (const p of run.pieces) if (p.elevation < 1 && p.width > 0) out.push(runRect(run, p.x, p.x + p.width, 0, p.depth));
  return out;
}

function rectGap(a: Rect, b: Rect): number {
  const dx = Math.max(0, b.x0 - a.x1, a.x0 - b.x1);
  const dy = Math.max(0, b.y0 - a.y1, a.y0 - b.y1);
  return Math.hypot(dx, dy);
}

interface IslandFit {
  run?: Run;
  asked: number;
  got: number;
}

/** Remove the open interval (a, b) from a list of closed intervals. */
function cut(list: Array<[number, number]>, a: number, b: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const [p, q] of list) {
    if (b <= p || a >= q) out.push([p, q]);
    else {
      if (a >= p) out.push([p, a]);
      if (b <= q) out.push([b, q]);
    }
  }
  return out;
}

/** The main run runs along +x at y = 0 in every shape; its open frontage sits between the runs at its ends. */
function islandFrontage(g: KGeo): [number, number] {
  const mainRun = g.runs[g.main];
  const fa = g.cornerLo[g.main] ? COUNTER_DEPTH : 0;
  const fb = g.cornerHi[g.main] ? mainRun.length - (g.pen !== undefined ? BASE_DEPTH + ISLAND_FRONT : COUNTER_DEPTH) : mainRun.length;
  return [fa, fb];
}

/**
 * Put the island in front of the main run with at least 42 in from its top to every
 * counter edge and appliance face, as close to the middle of the main run as it can.
 * Too long: it gets 6 in shorter at a time (down to 36 in), or it is left out.
 */
function placeIsland(g: KGeo, runs: Run[]): IslandFit {
  const isl = g.island!;
  const asked = Math.round(isl.length);
  const D = isl.depth;
  const obs = runs.flatMap(faceRects);
  const [fa, fb] = islandFrontage(g);
  const ideal = (fa + fb) / 2;
  const y0min = COUNTER_DEPTH + AISLE;
  const lengths: number[] = [];
  for (let L = asked; L >= Math.min(asked, ISLAND_MIN) - 1e-6; L -= 6) lengths.push(L);
  for (const L of lengths) {
    let best: { x0: number; y0: number; cost: number } | undefined;
    for (let y0 = y0min; y0 <= y0min + 12 + 1e-6; y0 += 1.5) {
      // the island's middle stays in front of the main run
      let allowed: Array<[number, number]> = [[fa - L / 2, fb - L / 2]];
      if (allowed[0][1] < allowed[0][0]) break;
      for (const o of obs) {
        const dy = Math.max(0, o.y0 - (y0 + D), y0 - o.y1);
        if (dy >= AISLE) continue;
        const need = Math.sqrt(AISLE * AISLE - dy * dy);
        allowed = cut(allowed, o.x0 - need - L, o.x1 + need);
        if (!allowed.length) break;
      }
      const target = ideal - L / 2;
      for (const [a, b] of allowed) {
        const x0 = Math.min(b, Math.max(a, target));
        const cost = Math.abs(x0 - target) + (y0 - y0min) * 3;
        if (!best || cost < best.cost - 1e-9) best = { x0, y0, cost };
      }
    }
    if (!best) continue;
    const run = newRun(`r${runs.length}`, runs.length, L, [round2(best.x0 + L), round2(best.y0 + BASE_DEPTH + ISLAND_FRONT)], 180, true);
    fillBase(run, 0, L);
    // Island tops: depth is the whole top; 1 in overhangs the cabinet side, the rest (seating) overhangs behind.
    run.counter = { from: 0, to: L, depth: D };
    run.finishedEnds = ["start", "end"];
    return { run, asked, got: L };
  }
  return { asked, got: 0 };
}

/** The tightest walkway between runs that face each other (not two runs meeting in a corner). */
function tightestWalkway(g: KGeo, runs: Run[]): number | undefined {
  return walkway(runs, (a, b) => g.corners.some((c) => (c.owner === a && c.ret === b) || (c.owner === b && c.ret === a)));
}

function walkway(runs: Run[], share: (a: number, b: number) => boolean): number | undefined {
  const rects = runs.map(faceRects);
  let min: number | undefined;
  for (let a = 0; a < runs.length; a++) {
    for (let b = a + 1; b < runs.length; b++) {
      if (share(a, b) || !rects[a].length || !rects[b].length) continue;
      for (const p of rects[a]) for (const q of rects[b]) min = Math.min(min ?? Infinity, rectGap(p, q));
    }
  }
  return min;
}

/** True when the floor cabinets of two different runs take up the same floor. */
function runsOverlap(runs: Run[]): boolean {
  const boxes = runs.map((run) => run.pieces.filter((p) => p.elevation < 1 && p.width > 0).map((p) => runRect(run, p.x, p.x + p.width, 0, p.depth)));
  for (let a = 0; a < runs.length; a++)
    for (let b = a + 1; b < runs.length; b++)
      for (const p of boxes[a])
        for (const q of boxes[b]) {
          const ox = Math.min(p.x1, q.x1) - Math.max(p.x0, q.x0);
          const oy = Math.min(p.y1, q.y1) - Math.max(p.y0, q.y0);
          if (ox > 0.01 && oy > 0.01) return true;
        }
  return false;
}

/**
 * Sizes that cannot work together: cabinets of two runs on the same floor, or a walkway under
 * `min`. Only a failed check is returned (most layouts fit and the customer needs no line for it).
 */
function fitCheck(runs: Run[], gap: number | undefined, min: number): NkbaCheck | undefined {
  const text = "The sizes fit together";
  if (runsOverlap(runs)) return { id: "fit", ok: false, text, why: "Some sizes do not fit together: the cabinets on two walls would run into each other. Please check the sizes." };
  if (gap !== undefined && gap < min - 0.01) return { id: "fit", ok: false, text, why: `Some sizes do not fit together: the walkway would be ${Math.max(0, Math.floor(gap + 0.01))} in. Please check the sizes.` };
  return undefined;
}

// ---------------------------------------------------------------- NKBA checks

function runPoint(run: Run, s: number, inward: number): [number, number] {
  const a = (run.angle * Math.PI) / 180;
  const dx = Math.cos(a);
  const dy = Math.sin(a);
  return [run.origin[0] + dx * s + -dy * inward, run.origin[1] + dy * s + dx * inward];
}

function landing(run: Run, p: Piece): [number, number] {
  // counter on each side of a piece, until a tall / fridge / range / sink or the counter's end
  const blockers = run.pieces.filter((q) => q.elevation === 0 && (q.kind === "fridge" || q.kind === "tall" || q.kind === "range" || q.kind === "sink-base") && q.id !== p.id);
  const c = run.counter;
  if (!c) return [0, 0];
  // a fridge's side panel is part of the fridge here
  const panels = run.pieces.filter((q) => q.kind === "end-panel" && q.elevation === 0);
  let a = p.x;
  let b = p.x + p.width;
  for (const q of panels) {
    if (Math.abs(q.x + q.width - a) < 0.01) a = q.x;
    if (Math.abs(q.x - b) < 0.01) b = q.x + q.width;
  }
  // a peninsula top runs on into the main run's top
  const from = run.peninsula ? 0 : c.from;
  const leftEdge = Math.max(from, ...blockers.filter((q) => q.x + q.width <= a + 0.01).map((q) => q.x + q.width));
  const rightEdge = Math.min(c.to, ...blockers.filter((q) => q.x >= b - 0.01).map((q) => q.x));
  return [Math.max(0, a - leftEdge), Math.max(0, rightEdge - b)];
}

function nkbaChecks(g: KGeo, layout: AreaLayout, plan: KitchenPlan, island: IslandFit | undefined): NkbaCheck[] {
  const k = g.k;
  const app = k.appliances || ({} as KitchenSpec["appliances"]);
  const checks: NkbaCheck[] = [];
  const find = (kind: PieceKind) => {
    for (const run of layout.runs) for (const p of run.pieces) if (p.kind === kind) return { run, p };
    return undefined;
  };
  const sink = find("sink-base");
  const range = find("range");
  const fridge = find("fridge");
  const dw = find("dishwasher");
  if (app.sink) {
    if (!sink) checks.push({ id: "sink", ok: false, text: "Room for the sink", why: "The cabinet runs are too short for a sink cabinet." });
    else {
      const [l, r] = landing(sink.run, sink.p);
      const ok = Math.max(l, r) >= 24 - 0.01 && Math.min(l, r) >= 18 - 0.01;
      checks.push({ id: "sink-landing", ok, text: "Counter space on both sides of the sink", why: ok ? undefined : `There is ${Math.round(l)} in on one side and ${Math.round(r)} in on the other; 24 in and 18 in is better.` });
      if (sink.p.width < 30) checks.push({ id: "sink-size", ok: false, text: "A full size sink cabinet", why: `Only a ${Math.round(sink.p.width)} in sink cabinet fits; 30 in or more is better.` });
    }
  }
  if (app.dishwasher) {
    const ok = !!dw && !!sink && dw.run.id === sink.run.id && (Math.abs(dw.p.x - (sink.p.x + sink.p.width)) < 37 || Math.abs(sink.p.x - (dw.p.x + dw.p.width)) < 37);
    checks.push({
      id: "dw",
      ok,
      text: "Dishwasher right next to the sink",
      why: ok ? undefined : sink ? "There was no spot beside the sink with room to stand at the open door and cabinets on both sides." : "There was no sink to put the dishwasher next to.",
    });
  }
  if (app.range) {
    if (!range) checks.push({ id: "range", ok: false, text: "Room for the range", why: "No run had enough space for the range." });
    else {
      const [l, r] = landing(range.run, range.p);
      const ok = Math.max(l, r) >= 15 - 0.01 && Math.min(l, r) >= 12 - 0.01;
      checks.push({ id: "range-landing", ok, text: "Counter space on both sides of the range", why: ok ? undefined : `There is ${Math.round(l)} in and ${Math.round(r)} in; 15 in and 12 in is the guideline.` });
    }
  }
  if (app.fridge) {
    if (!fridge) checks.push({ id: "fridge", ok: false, text: "Room for the fridge", why: "No open run end was long enough for the fridge." });
    else {
      const [l, r] = landing(fridge.run, fridge.p);
      const face = runRect(fridge.run, fridge.p.x, fridge.p.x + fridge.p.width, 0, fridge.p.depth);
      const across = layout.runs.some((run) => run.island && run !== fridge.run && faceRects(run).some((q) => rectGap(face, q) <= 48 + 0.01));
      const ok = Math.max(l, r) >= 15 - 0.01 || across;
      checks.push({ id: "fridge-landing", ok, text: "A spot to set things down next to the fridge", why: ok ? undefined : "There is less than 15 in of counter beside the fridge." });
    }
  }
  if (g.tallUnits > 0 && plan.talls.length < g.tallUnits) {
    checks.push({
      id: "tall",
      ok: false,
      text: "Room for the tall cabinets",
      why: plan.talls.length ? `Only ${plan.talls.length} of the ${g.tallUnits} tall cabinets fit with the appliances.` : g.tallUnits === 1 ? "There was no room for the tall cabinet." : "There was no room for the tall cabinets.",
    });
  }
  if (sink && range && fridge) {
    const c = (x: { run: Run; p: Piece }) => runPoint(x.run, x.p.x + x.p.width / 2, BASE_DEPTH);
    const pts = [c(sink), c(range), c(fridge)];
    const leg = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]) / 12;
    const legs = [leg(pts[0], pts[1]), leg(pts[1], pts[2]), leg(pts[2], pts[0])];
    const total = legs.reduce((s, v) => s + v, 0);
    const ok = legs.every((v) => v >= 4 - 0.01 && v <= 9 + 0.01) && total <= 26 + 0.01;
    checks.push({
      id: "triangle",
      ok,
      text: "Sink, range and fridge are a comfortable walk apart",
      why: ok ? undefined : `The walk between them is ${legs.map((v) => v.toFixed(1)).join(", ")} ft; 4 to 9 ft each is easiest.`,
    });
  }
  // counter frontage, without the range opening (no counter there)
  const counter = layout.runs.reduce((s, r) => {
    if (!r.counter) return s;
    const c = r.counter;
    const ranges = r.pieces.filter((p) => p.kind === "range").reduce((t, p) => t + Math.max(0, Math.min(c.to, p.x + p.width) - Math.max(c.from, p.x)), 0);
    return s + Math.max(0, c.to - c.from - ranges);
  }, 0);
  checks.push({
    id: "counter",
    ok: counter >= 158 - 0.01,
    text: "Plenty of counter space",
    why: counter >= 158 - 0.01 ? undefined : `About ${Math.floor(counter / 12)} ft of counter; a full kitchen works best with 13 ft or more.`,
  });
  if (g.island && island) {
    const ok = island.got >= island.asked - 0.01;
    checks.push({
      id: "island",
      ok,
      text: "Room for the island with a comfortable walkway",
      why: ok
        ? undefined
        : island.got > 0
          ? `The island is ${lengthWords(island.asked)} but only ${lengthWords(island.got)} fits with a comfortable walkway.`
          : `The island is ${lengthWords(island.asked)} but there is no room for one with a 42 in walkway around it, so we left it out.`,
    });
  }
  if (k.peninsula && (g.shape === "one-wall" || g.shape === "L") && g.pen === undefined) {
    checks.push({ id: "peninsula", ok: false, text: "Room for the peninsula", why: "The wall the peninsula starts from is too short, so we left it out." });
  }
  const gap = tightestWalkway(g, layout.runs);
  if (gap !== undefined) {
    const ok = gap >= AISLE - 0.01;
    checks.push({ id: "aisle", ok, text: "42 in walkway between counters", why: ok ? undefined : `The tightest walkway is ${Math.max(0, Math.floor(gap + 0.01))} in; 42 in is comfortable.` });
  }
  const fit = fitCheck(layout.runs, gap, FIT_MIN);
  if (fit) checks.push(fit);
  if (plan.compact && (plan.compact.dw || plan.compact.range)) {
    const parts = [plan.compact.dw ? `an ${DW_SLIM} in dishwasher` : "", plan.compact.range ? `a ${RANGE_SLIM} in range` : ""].filter(Boolean);
    checks.push({ id: "compact", ok: true, text: `Room for everything with ${parts.join(" and ")}` });
  }
  const islandRun = island?.run;
  if (islandRun && g.island!.seats) {
    const knee = g.island!.depth - BASE_DEPTH - ISLAND_FRONT;
    const ok = knee >= KNEE - 0.01;
    checks.push({ id: "seating", ok, text: "Knee room at the island seats", why: ok ? undefined : `The top hangs over ${Math.round(knee)} in on the seating side; ${KNEE} in is comfortable for knees.` });
  }
  if (g.pen !== undefined && g.penSpec!.seats) {
    const knee = g.penSpec!.depth - BASE_DEPTH - ISLAND_FRONT;
    const ok = knee >= KNEE - 0.01;
    checks.push({ id: "seating-peninsula", ok, text: "Knee room at the peninsula seats", why: ok ? undefined : `The top hangs over ${Math.round(knee)} in on the seating side; ${KNEE} in is comfortable for knees.` });
  }
  if (k.uppers) checks.push({ id: "uppers", ok: true, text: "Wall cabinets 18 in above the counter" });
  if (app.hood && range) checks.push({ id: "hood", ok: true, text: "Hood 30 in above the range" });
  return checks;
}

// ---------------------------------------------------------------- other areas

function layVanity(area: Area, v: VanitySpec): AreaLayout {
  const W = Math.max(12, v.width || 30);
  const D = Math.max(12, v.depth || 21);
  const floating = v.mount === "floating";
  const h = v.height || (floating ? 20 : BASE_HEIGHT);
  const elevation = floating ? COUNTER_HEIGHT - 1.5 - h : 0;
  const run = newRun("r0", 0, W, [0, 0], 0);
  const bays = Math.max(1, Math.round(W / 30));
  const bw = round2(W / bays);
  for (let i = 0; i < bays; i++) {
    add(run, {
      kind: "vanity",
      x: round2(i * bw),
      width: bw,
      height: h,
      depth: D,
      elevation,
      doors: floating ? 0 : 2,
      drawers: floating ? 2 : 1,
      label: `V${Math.round(bw)}${floating ? "F" : ""}`,
    });
  }
  run.counter = { from: 0, to: W, depth: D + 0.5 };
  run.finishedEnds = floating ? ["start", "end"] : [];
  run.sinks = v.sinks === 2 && W >= 48 ? [round2(W / 4), round2((W * 3) / 4)] : [round2(W / 2)];
  return { areaId: area.id, kind: "vanity", runs: [run], ceiling: 96, bounds: { w: W, d: D }, checks: [], variant: v.mount };
}

/** Corner shelves on the run that holds a closet corner: the 22 in hidden behind the other run's units, plus 2. */
const CLOSET_CORNER = 24;
/** The other leg of the L-shaped corner shelves, on the run that butts into the corner. */
const CLOSET_LEAF = 12;
/** Narrowest drawer section (a drawer section gets narrower only to keep half the closet hanging). */
const CLOSET_DRAWER_MIN = 18;
/** Double hanging needs two rods about 40 in apart. */
const DOUBLE_HANG_MIN = 78;

interface CSlot {
  run: Run;
  x: number;
  w: number;
  corner: boolean;
  /** The corner shelves' leaf on the run that butts into the corner (it may hang instead in a small closet). */
  leaf?: boolean;
  /** On the main wall (the back wall of a walk-in, the only wall of a reach-in). */
  main: boolean;
  /** Position of the slot's center in its run's open (non-corner) stretch, 0 = middle. */
  off: number;
  kind?: PieceKind;
  hang?: "single" | "double";
}

/** `len` in `n` sections of 3 in steps up to `max`, and what is left. */
function evenSplit(len: number, n: number, max: number): { widths: number[]; rest: number } {
  const base = Math.min(max, Math.floor(len / n / 3) * 3);
  const widths = Array.from({ length: n }, () => base);
  let rest = len - base * n;
  for (let i = 0; rest >= 3 - 1e-9 && widths.some((w) => w + 3 <= max); i = (i + 1) % n) {
    if (widths[i] + 3 <= max) {
      widths[i] += 3;
      rest -= 3;
    }
  }
  return { widths, rest: round2(rest) };
}

/**
 * The sections of one closet run: corner shelves at a corner end (24 in on the run that holds the
 * corner, a 12 in leaf on the run that butts into it), open sections of up to 36 in between. The
 * corner shelves take the odd inches; a run without corners ends with a small filler instead.
 */
function closetSlots(run: Run, from: number, to: number, ends: { lo?: "own" | "leaf"; hi?: "own" | "leaf" }, main: boolean): { run: Run; slots: CSlot[]; filler?: { x: number; w: number } } {
  const len = round2(to - from);
  if (len < 9) return { run, slots: [] };
  const cw = (e?: "own" | "leaf") => (e === "own" ? CLOSET_CORNER : e === "leaf" ? CLOSET_LEAF : 0);
  let lead = cw(ends.lo);
  let trail = cw(ends.hi);
  const corners = (lead ? 1 : 0) + (trail ? 1 : 0);
  const mid = len - lead - trail;
  let widths: number[] = [];
  let rest = 0;
  if (corners && mid < CLOSET_DRAWER_MIN) rest = mid; // too short for an open section: the corner shelves take it
  else if (!corners) {
    const f = fillWidths(len, 36);
    widths = f.widths;
    rest = f.filler;
  } else {
    const n = Math.max(1, Math.ceil(mid / 36 - 1e-9));
    let sp = evenSplit(mid, n, 36);
    // one section fewer when the corner shelves can take what is left (38 in is a 36 and a wider corner, not two 18s)
    if (n > 1) {
      const fewer = evenSplit(mid, n - 1, 36);
      if (fewer.rest <= 6 + 1e-9) sp = fewer;
    }
    widths = sp.widths;
    rest = sp.rest;
  }
  if (lead && trail) {
    lead += rest / 2;
    trail += rest / 2;
    rest = 0;
  } else if (lead) {
    lead += rest;
    rest = 0;
  } else if (trail) {
    trail += rest;
    rest = 0;
  }
  const slots: CSlot[] = [];
  let x = from;
  const openFrom = from + lead;
  const openTo = openFrom + widths.reduce((t, w) => t + w, 0);
  const push = (w: number, corner: boolean, leaf = false) => {
    if (w <= 0.25) return;
    slots.push({ run, x: round2(x), w: round2(w), corner, leaf, main, off: corner ? 0 : Math.abs(x + w / 2 - (openFrom + openTo) / 2) });
    x += w;
  };
  push(lead, true, ends.lo === "leaf");
  for (const w of widths) push(w, false);
  push(trail, true, ends.hi === "leaf");
  return { run, slots, filler: rest >= 0.5 ? { x: round2(x), w: round2(rest) } : undefined };
}

/**
 * What each closet section holds, over the whole closet: corner sections are shelves, at least
 * half the length hangs (long hang and double hang), and one section has drawers (on the main
 * wall, near its middle, narrowed to 18 in if that is what keeps half the closet hanging).
 */
function assignCloset(slots: CSlot[], height: number) {
  const total = slots.reduce((t, s) => t + s.w, 0);
  const open = slots.filter((s) => !s.corner);
  for (const s of slots) s.kind = s.corner ? "closet-shelves" : "closet-hang";
  if (!open.length) {
    // a closet made only of corners: its widest section hangs
    const widest = [...slots].sort((a, b) => b.w - a.w)[0];
    if (widest && widest.w >= CLOSET_DRAWER_MIN) widest.kind = "closet-hang";
  }
  const hangLen = () => slots.reduce((t, s) => t + (s.kind === "closet-hang" ? s.w : 0), 0);
  const half = total / 2 - 0.01;
  if (open.length >= 2) {
    // main wall first, nearest its middle; on a tie the later one, so a two-section closet reads hanging, then drawers
    const order = [...open].sort((a, b) => (a.main === b.main ? 0 : a.main ? -1 : 1) || a.off - b.off || a.run.index - b.run.index || b.x - a.x);
    let pick = order.find((s) => hangLen() - s.w >= half);
    if (!pick) {
      // narrow the drawers and widen the hanging beside them
      const nextTo = (s: CSlot) => open.find((t) => t !== s && t.run === s.run && (Math.abs(t.x - (s.x + s.w)) < 0.01 || Math.abs(t.x + t.w - s.x) < 0.01));
      pick = order.find((s) => nextTo(s) && s.w > CLOSET_DRAWER_MIN + 0.01) || order[0];
      const n = nextTo(pick);
      if (n) {
        const need = half - (hangLen() - pick.w);
        const shift = Math.min(pick.w - CLOSET_DRAWER_MIN, Math.ceil((need - 1e-6) / 3) * 3);
        if (shift > 0) {
          if (n.x > pick.x) n.x = round2(n.x - shift);
          else pick.x = round2(pick.x + shift);
          pick.w = round2(pick.w - shift);
          n.w = round2(n.w + shift);
        }
      }
    }
    pick.kind = "closet-drawers";
  }
  // a small closet whose corners take too much: the side runs hang right into the corner
  for (const leaf of slots.filter((s) => s.leaf)) {
    if (hangLen() >= half) break;
    const h = slots.find((t) => t.run === leaf.run && t.kind === "closet-hang" && (Math.abs(t.x - (leaf.x + leaf.w)) < 0.01 || Math.abs(t.x + t.w - leaf.x) < 0.01));
    if (!h) continue;
    h.x = Math.min(h.x, leaf.x);
    h.w = round2(h.w + leaf.w);
    slots.splice(slots.indexOf(leaf), 1);
  }
  // long hang (single rod) for about a quarter of the hanging, on the main wall first; the rest double
  const hangs = slots.filter((s) => s.kind === "closet-hang");
  if (height < DOUBLE_HANG_MIN || hangs.length === 0) {
    for (const s of hangs) s.hang = "single";
    return;
  }
  for (const s of hangs) s.hang = "double";
  if (hangs.length === 1) return;
  const all = hangs.reduce((t, s) => t + s.w, 0);
  let single = 0;
  for (const s of [...hangs].sort((a, b) => (a.main === b.main ? 0 : a.main ? -1 : 1) || b.w - a.w || a.off - b.off)) {
    if (single >= all / 4 - 0.01) break;
    s.hang = "single";
    single += s.w;
  }
}

function layCloset(area: Area, c: ClosetSpec): AreaLayout {
  const walls = (c.walls || []).filter((v) => v > 0).slice(0, 3);
  const H = Math.max(48, c.height || 84);
  const D = c.type === "walk-in" ? 22 : 24;
  const runs: Run[] = [];
  const parts: Array<ReturnType<typeof closetSlots>> = [];
  if (walls.length <= 1 || c.type === "reach-in") {
    const r = newRun("r0", 0, walls[0] || 72, [0, 0], 0);
    parts.push(closetSlots(r, 0, r.length, {}, true));
    runs.push(r);
  } else if (walls.length === 2) {
    // L: top owns the corner, left run stops at the top run's face
    const top = newRun("r0", 0, walls[0], [0, 0], 0);
    const left = newRun("r1", 1, walls[1], [0, walls[1]], 270);
    parts.push(closetSlots(top, 0, top.length, { lo: "own" }, true), closetSlots(left, 0, left.length - D, { hi: "leaf" }, false));
    runs.push(top, left);
  } else {
    const left = newRun("r0", 0, walls[0], [0, walls[0]], 270);
    const top = newRun("r1", 1, walls[1], [0, 0], 0);
    const right = newRun("r2", 2, walls[2], [walls[1], 0], 90);
    parts.push(closetSlots(left, 0, left.length - D, { hi: "leaf" }, false), closetSlots(top, 0, top.length, { lo: "own", hi: "own" }, true), closetSlots(right, D, right.length, { lo: "leaf" }, false));
    runs.push(left, top, right);
  }
  const slots = parts.flatMap((p) => p.slots);
  assignCloset(slots, H);
  for (const s of slots) {
    const kind = s.kind!;
    add(s.run, {
      kind,
      x: s.x,
      width: s.w,
      height: H,
      depth: D,
      elevation: 0,
      doors: c.doors ? (s.w >= 24 ? 2 : 1) : 0,
      drawers: kind === "closet-drawers" ? 4 : 0,
      label: `CL${kind === "closet-hang" ? "H" : kind === "closet-drawers" ? "D" : "S"}${Math.round(s.w)}`,
      ...(s.hang ? { hang: s.hang } : {}),
    });
  }
  for (const p of parts) if (p.filler) add(p.run, { kind: "filler", x: p.filler.x, width: p.filler.w, height: H, depth: D, elevation: 0, doors: 0, drawers: 0, label: `F${Math.round(p.filler.w)}` });
  for (const r of runs) {
    r.pieces.sort((a, b) => a.x - b.x);
    r.finishedEnds = [];
  }
  const checks: NkbaCheck[] = [];
  if (runs.length === 3) {
    const fit = fitCheck(runs, walkway(runs, (a, b) => Math.abs(a - b) === 1), CLOSET_FIT_MIN);
    if (fit) checks.push(fit);
  }
  return { areaId: area.id, kind: "closet", runs, ceiling: Math.max(96, H + 6), bounds: boundsOf(runs), checks, variant: c.type === "walk-in" && walls.length > 1 ? "walk-in" : "reach-in" };
}

function layPaneling(area: Area, p: PanelingSpec): AreaLayout {
  const L = Math.max(12, p.length || 96);
  const H = Math.max(12, p.height || 96);
  const run = newRun("r0", 0, L, [0, 0], 0);
  const target = p.style === "fluted" ? 24 : 30;
  const n = Math.max(1, Math.round(L / target));
  const w = round2(L / n);
  for (let i = 0; i < n; i++) add(run, { kind: "panel", x: round2(i * w), width: w, height: H, depth: 0.75, elevation: 0, doors: 0, drawers: 0, label: `P${i + 1}` });
  return { areaId: area.id, kind: "paneling", runs: [run], ceiling: Math.max(96, H), bounds: { w: L, d: 1 }, checks: [], variant: p.style || "flat" };
}

function layBuiltin(area: Area, b: BuiltinSpec): AreaLayout {
  const L = Math.max(12, b.length || 96);
  const run = newRun("r0", 0, L, [0, 0], 0);
  const type = b.type || "bookcase";
  if (type === "bench") {
    const { widths } = fillWidths(L, 36);
    let x = 0;
    for (const w of widths) {
      add(run, { kind: "bench", x, width: w, height: b.height || 18, depth: b.depth || 18, elevation: 0, doors: 0, drawers: 1, label: `BN${w}` });
      x += w;
    }
  } else if (type === "desk") {
    const { widths } = fillWidths(L, 36);
    let x = 0;
    widths.forEach((w, i) => {
      const drawers = i === 0 || i === widths.length - 1 ? 3 : 0;
      add(run, { kind: drawers ? "drawer-base" : "desk", x, width: w, height: 29.25, depth: b.depth || 24, elevation: 0, doors: 0, drawers: drawers || 1, label: drawers ? `DD${w}` : `DK${w}` });
      x += w;
    });
  } else if (type === "pantry") {
    const { widths } = fillWidths(L, 30);
    let x = 0;
    for (const w of widths) {
      add(run, { kind: "tall", x, width: w, height: b.height || 90, depth: b.depth || 24, elevation: 0, doors: (b.height || 90) > 84 ? 4 : 2, drawers: 0, label: `TP${w}` });
      x += w;
    }
  } else {
    // bookcase, media, mudroom: lower cabinets with doors, open shelves above
    const H = b.height || 90;
    const lowerH = type === "mudroom" ? 18 : 30;
    const { widths } = fillWidths(L, 36);
    let x = 0;
    for (const w of widths) {
      add(run, { kind: type === "mudroom" ? "bench" : "base", x, width: w, height: lowerH, depth: b.depth || 16, elevation: 0, doors: type === "mudroom" ? 0 : w >= 24 ? 2 : 1, drawers: type === "mudroom" ? 1 : 0, label: `${type === "mudroom" ? "BN" : "LB"}${w}` });
      add(run, { kind: "bookcase", x, width: w, height: H - lowerH, depth: Math.min(12, b.depth || 12), elevation: lowerH, doors: 0, drawers: 0, label: `BK${w}` });
      x += w;
    }
  }
  return { areaId: area.id, kind: "builtin", runs: [run], ceiling: Math.max(96, b.height || 90), bounds: { w: L, d: b.depth || 16 }, checks: [], variant: type };
}

function layBar(area: Area, b: BarSpec): AreaLayout {
  const L = Math.max(36, b.length || 96);
  const runs: Run[] = [];
  // Bar die: free-standing, guests on the far side.
  const front = newRun("r0", 0, L, [L, 84], 180, true);
  fillBase(front, 0, L);
  for (const p of front.pieces) {
    p.height = 40.5;
    p.label = p.label.replace(/^(B|DB)/, "BR");
  }
  // like an island: 1 in over the cabinet side, guests' knee overhang (12 in) behind
  front.counter = { from: 0, to: L, depth: b.seats ? 37 : 27 };
  front.finishedEnds = ["start", "end"];
  runs.push(front);
  if (b.backBar) {
    const back = newRun("r1", 1, L, [0, 0], 0);
    fillBase(back, 0, L);
    back.counter = { from: 0, to: L, depth: COUNTER_DEPTH };
    // open shelves above the back bar
    const { widths } = fillWidths(L, 36);
    let x = 0;
    for (const w of widths) {
      add(back, { kind: "bookcase", x, width: w, height: 30, depth: 10, elevation: 52, doors: 0, drawers: 0, label: `SH${w}` });
      x += w;
    }
    back.finishedEnds = ["start", "end"];
    runs.push(back);
  }
  return { areaId: area.id, kind: "bar", runs, ceiling: 108, bounds: boundsOf(runs), checks: [] };
}

// ---------------------------------------------------------------- shared

function boundsOf(runs: Run[]): { w: number; d: number } {
  let minX = 0,
    minY = 0,
    maxX = 1,
    maxY = 1;
  for (const r of runs) {
    // islands and peninsulas: the top reaches 1 in past the cabinets and overhangs behind them
    const fwd = r.island ? Math.max(BASE_DEPTH, ...r.pieces.map((p) => p.depth), r.counter ? BASE_DEPTH + ISLAND_FRONT : 0) : Math.max(BASE_DEPTH, ...r.pieces.map((p) => p.depth), r.counter?.depth || 0);
    const back = r.island && r.counter ? Math.min(0, BASE_DEPTH + ISLAND_FRONT - r.counter.depth) : 0;
    const pts = [runPoint(r, 0, back), runPoint(r, r.length, back), runPoint(r, 0, fwd), runPoint(r, r.length, fwd)];
    for (const [x, y] of pts) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  return { w: round2(maxX - minX), d: round2(maxY - minY) };
}

/** Plan point of a run position: `s` inches along the run, `inward` inches out from the wall into the room. */
export function planPoint(run: Run, s: number, inward: number): [number, number] {
  return runPoint(run, s, inward);
}

/** Lay out one area. Missing specs fall back to sensible defaults so the UI can show something right away. */
export function layoutArea(area: Area): AreaLayout {
  seq = 0;
  switch (area.kind) {
    case "kitchen":
      return layKitchen(area, area.kitchen || defaultKitchen());
    case "vanity":
      return layVanity(area, area.vanity || { width: 36, depth: 21, sinks: 1, mount: "floating" });
    case "closet":
      return layCloset(area, area.closet || { type: "reach-in", walls: [72], height: 84, doors: true });
    case "paneling":
      return layPaneling(area, area.paneling || { length: 120, height: 96, style: "flat" });
    case "builtin":
      return layBuiltin(area, area.builtin || { type: "bookcase", length: 96, height: 90, depth: 14 });
    case "bar":
      return layBar(area, area.bar || { length: 96, backBar: false, seats: true });
  }
}

export function defaultKitchen(): KitchenSpec {
  return {
    shape: "L",
    walls: [144, 108],
    uppers: true,
    upperHeight: 36,
    ceiling: 96,
    tallUnits: 0,
    appliances: { sink: true, dishwasher: true, range: true, rangeWidth: 30, fridge: true, fridgeWidth: 36, hood: true },
  };
}

/** Every cabinet piece (not appliances) of a layout. */
export function cabinetPieces(layout: AreaLayout): Array<{ run: Run; piece: Piece }> {
  const out: Array<{ run: Run; piece: Piece }> = [];
  for (const run of layout.runs) for (const piece of run.pieces) if (!piece.appliance) out.push({ run, piece });
  return out;
}
