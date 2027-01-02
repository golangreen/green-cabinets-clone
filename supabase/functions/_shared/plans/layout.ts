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
// sink with 21 in of standing room to a corner and (when there is room) not at
// an open run end, range landing 15 in and 12 in (on another wall than the sink when one has
// room), fridge at an open run end with 15 in of landing, a short work
// triangle. Corners get a blind corner base (BBC42, with a 3 in filler on the
// return run) or a lazy susan (LS36) when both walls are long. In a tight room
// the corner is closed instead: counter on top, no cabinet, 27 in of each wall.
// Wall cabinets sit 18 in above the counter and line up with the cabinets below,
// the hood is as wide as the range with the same filler (1 to 3 in) each side.
// A window keeps its wall free above the counter and the sink centers on it. An
// end against a side wall gets a filler in place of the end panel. Islands and peninsulas keep a 42 in walkway to every
// counter and appliance face; with an island the sink faces it (on the island's
// center line). In a long kitchen (main run over 14 ft) a triangle leg over 9 ft
// costs less in the search, so the sink can face the island. Under 11 ft of run
// an 18 in dishwasher and a 24 in range may be used, and a smaller fridge when
// the sink, stove and fridge do not fit any other way (a check says so). Sizes
// that cannot work together (counters closer than 30 in, or cabinets of two runs
// overlapping) fail the "fit" check. The checks are reported in plain words,
// honestly, failed ones say why.

import type {
  Area,
  AreaLayout,
  BarSpec,
  BuiltinSpec,
  ClosetSpec,
  IslandAdvice,
  KitchenSpec,
  LeftOut,
  NkbaCheck,
  PanelingSpec,
  Piece,
  PieceKind,
  Run,
  VanitySpec,
} from "./types.ts";
import { layDrawn, usesDrawn } from "./drawn.ts";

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
/** The finished panel beside a fridge is as deep as the cabinet over it: the fridge's doors stand in front of it, so they can open. */
export const FRIDGE_PANEL_DEPTH = BASE_DEPTH;
/** Finished panel thickness. */
export const PANEL_T = 0.75;
/** Range and fridge widths the layout knows; other sizes snap to the nearest. */
export const RANGE_WIDTHS = [24, 30, 36, 48];
export const FRIDGE_WIDTHS = [24, 30, 36, 42, 48];
/** A fridge needs its own width plus this much to slide in. */
export const FRIDGE_GAP = 0.5;
/** Counters hang over a finished end this much (drawings, 3D and walkways all count it). */
export const END_OVERHANG = 1.5;
/** Filler against a side wall, so the last door and drawer can open. */
export const STOP_FILLER = 1.5;
/** Sink base widths. A 24 in sink base is used only on a very short run, and then a check fails. */
export const SINK_WIDTHS = [36, 33, 30];
/** NKBA: 21 in of standing room between an open dishwasher door and a counter at a right angle. */
export const DW_STAND = 21;
/** The least we take when the sink and the dishwasher find no better place: tight, and the customer is told. */
export const DW_STAND_TIGHT = 18;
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
/** Room behind an island without seats (with seats: AISLE). */
export const ISLAND_BACK = 36;
/** A window over the counter: sill and top, above the floor. */
export const WINDOW_SILL = 42;
export const WINDOW_HEAD = 84;
/** Above this the wall cabinets stop well short of the ceiling (8 ft 6 in). */
export const TALL_CEILING = 102;
/** Two vanity sinks need at least this much cabinet. */
export const TWO_SINKS = 60;
/** The narrowest walkway a walk-in closet can have between its facing units. */
export const CLOSET_FIT_MIN = 24;

/** Split a length into standard cabinet widths (multiples of 3, 9 to 36) plus a small filler. */
export function fillWidths(length: number, max = 36): { widths: number[]; filler: number } {
  // the planner asks for the same few gaps thousands of times
  const key = length * 64 + max;
  let hit = FILLS.get(key);
  if (!hit) {
    hit = splitWidths(length, max);
    if (FILLS.size >= 4000) FILLS.clear();
    FILLS.set(key, hit);
  }
  return { widths: [...hit.widths], filler: hit.filler };
}
const FILLS = new Map<number, { widths: number[]; filler: number }>();

function splitWidths(length: number, max: number): { widths: number[]; filler: number } {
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
 * Filler at a run end beside a blind corner cabinet: 3 in, or 2 in when that leaves wider cabinets
 * (3 in on a tie). 1.5 in only when no cabinet fits beside it otherwise.
 */
const RET_FILL = [3, 2];
const FILL_LAST = 1.5;
/** Filler at a run end against a side wall. */
const STOP_FILL = [STOP_FILLER];

/**
 * Fill [from, to) of a run with base cabinets. Drawer bases next to the range. `lead` and `trail`
 * are the filler sizes a corner or a side wall needs at that end; it also takes whatever is left
 * over. A 35 1/4 in gap is a B33 and 2 1/4 in, not a B30 and 5 1/4 in.
 */
function fillBase(run: Run, from: number, to: number, opts: { drawerNear?: number[]; lead?: number[]; trail?: number[]; restAtStart?: boolean; equal?: boolean } = {}) {
  const len = round2(to - from);
  if (len <= 0.25) return;
  const flr = (x: number, w: number) => add(run, { kind: "filler", x: round2(x), width: round2(w), height: BASE_HEIGHT, depth: BASE_DEPTH, elevation: 0, doors: 0, drawers: 0, label: `F${Math.round(w)}` });
  const split = endSplit(len, opts.lead, opts.trail);
  if (!split) {
    // no cabinet fits beside the corner: one filler
    flr(from, len);
    return;
  }
  const { lead, trail } = split;
  let { widths, filler } = split;
  if (opts.equal) {
    // free-standing: nothing to meet at its ends, so every cabinet is the same width and there is no filler
    widths = equalWidths(len, 36);
    filler = 0;
  }
  if (lead >= 0.5) flr(from, lead);
  let x = from + lead;
  // a leftover filler goes on the inner side when this gap ends at an open run end (the end panel goes there)
  if ((opts.restAtStart || trail) && filler >= 0.5) {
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
      label: baseLabel(kind, Math.round(w * 100) / 100),
    });
    x += w;
  }
  if (trail >= 0.5) flr(x, trail);
  if (filler >= 0.5) flr(x, filler);
}

interface EndSplit {
  lead: number;
  trail: number;
  widths: number[];
  /** Left over and not in an end filler. */
  filler: number;
}

/** An end filler never grows past this: what is left goes to the other side of the cabinets. */
const END_FILL_MAX = 3.5;

/**
 * Cabinets for a gap of `len` with the fillers its ends need (whichever sizes leave the widest
 * cabinets). The end fillers take the leftover up to 3 1/2 in. Undefined: an end needs a filler and
 * no cabinet fits beside it, so the whole gap is one filler.
 */
function endSplit(len: number, lead?: number[], trail?: number[]): EndSplit | undefined {
  if (!lead && !trail) return { lead: 0, trail: 0, ...fillWidths(len) };
  const pairs: Array<[number, number]> = [];
  for (let i = 0; i < Math.max(lead?.length || 0, trail?.length || 0); i++) pairs.push([lead ? lead[Math.min(i, lead.length - 1)] : 0, trail ? trail[Math.min(i, trail.length - 1)] : 0]);
  pairs.push([lead ? FILL_LAST : 0, trail ? FILL_LAST : 0]);
  let best: EndSplit | undefined;
  let most = -1;
  pairs.forEach(([a, b], i) => {
    if (len - a - b < 9 - 1e-6 || (best && i === pairs.length - 1)) return;
    const { widths, filler } = fillWidths(round2(len - a - b));
    const sum = widths.reduce((t, w) => t + w, 0);
    if (sum <= most + 0.01) return;
    most = sum;
    if (!(lead && trail) && a + b + filler > END_FILL_MAX + 1e-6) best = { lead: a, trail: b, widths, filler };
    else {
      const share = lead && trail ? filler / 2 : filler;
      best = { lead: lead ? a + share : 0, trail: trail ? b + share : 0, widths, filler: 0 };
    }
  });
  return best;
}

/** The base filler widths a gap of `len` ends up with at its corner or wall ends. */
function endFillers(len: number, lead?: number[], trail?: number[]): number[] {
  const s = endSplit(len, lead, trail);
  return s ? [s.lead, s.trail, s.filler].filter((w) => w > 0) : [len];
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
  /** A closed corner: no cabinet in it, only counter on top. Both runs stop at the corner square with a filler. */
  closed?: boolean;
}

const CORNER_W = { BBC: 42, LS: 36 } as const;
const CORNER_RET = { BBC: 3, LS: 12 } as const;
/** The smallest blind corner cabinet: less than this leaves no useful door, so the corner is closed. */
const BBC_MIN = 36;
const closeCorner = (c: Corner): Corner => ({ ...c, type: "BBC", width: 0, retWidth: CORNER_RET.BBC, closed: true });
/** True when run `r` stops at the corner square at that end: it butts into the corner cabinet, or the corner is closed. */
const butts = (corners: Corner[], r: number, end: End) => corners.some((c) => (c.ret === r && c.retEnd === end) || (!!c.closed && c.owner === r && c.ownerEnd === end));
/** The same, with a filler there (not a lazy susan's second leaf). */
const buttFill = (corners: Corner[], r: number, end: End) => corners.some((c) => c.type === "BBC" && c.retWidth > 0 && ((c.ret === r && c.retEnd === end) || (!!c.closed && c.owner === r && c.ownerEnd === end)));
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
  /** Run ends against a side wall (KitchenSpec.stops). */
  stopLo: boolean[];
  stopHi: boolean[];
  /** Open run ends where the fridge and tall units may stand, in order of preference. */
  ends: Array<{ run: number; end: End }>;
  rw: number;
  /** Fridge width, and the opening it stands in. */
  fridge: number;
  fw: number;
  /** The window above the counter of a run. */
  window?: { run: number; width: number };
  /** Room depth, main wall to the wall across, when the customer measured it. */
  across?: number;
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
  const across = Number(k.across) > 0 ? Number(k.across) : undefined;

  const runs: Run[] = [];
  switch (shape) {
    case "L":
      runs.push(newRun("r0", 0, walls[0], [0, 0], 0), newRun("r1", 1, walls[1], [0, walls[1]], 270));
      break;
    case "U":
      runs.push(newRun("r0", 0, walls[0], [0, walls[0]], 270), newRun("r1", 1, walls[1], [0, 0], 0), newRun("r2", 2, walls[2], [walls[1], 0], 90));
      break;
    case "galley": {
      // not measured: a fridge face on one side still leaves 42 in to the counter across (46.5 in between counters)
      const back = across ?? FRIDGE_DEPTH + AISLE + COUNTER_DEPTH;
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
    if (penSpec.seats) p.seats = true;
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
      if (per < BBC_MIN && c.ret !== pen) {
        Object.assign(c, closeCorner(c));
        continue;
      }
      c.type = "BBC";
      c.width = per >= BASE_DEPTH ? Math.min(CORNER_W.BBC, per) : 0;
      c.retWidth = c.width ? CORNER_RET.BBC : 0;
    }
  });

  const cornerLo = runs.map((_, r) => corners.some((c) => (c.owner === r && c.ownerEnd === "lo") || (c.ret === r && c.retEnd === "lo")));
  const cornerHi = runs.map((_, r) => corners.some((c) => (c.owner === r && c.ownerEnd === "hi") || (c.ret === r && c.retEnd === "hi")));
  const { stopLo, stopHi } = stopEnds(k, shape, runs, nWall, pen);
  const use = useOf(runs, corners, stopLo, stopHi);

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
  const fridge = snapWidth(k.appliances?.fridgeWidth, FRIDGE_WIDTHS, 36);
  const winRun = Math.round(Number(k.window?.wall));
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
    stopLo,
    stopHi,
    ends,
    rw: snapWidth(k.appliances?.rangeWidth, RANGE_WIDTHS, 30),
    fridge,
    fw: fridge + FRIDGE_GAP,
    window: k.window && winRun >= 0 && winRun < nWall && Number(k.window.width) > 0 ? { run: winRun, width: Number(k.window.width) } : undefined,
    across,
    panel: k.uppers ? PANEL_T : 0,
    top,
    tallUnits: Math.max(0, Math.min(4, Math.round(Number(k.tallUnits) || 0))),
  };
}

/**
 * Run ends that stand against a side wall. "left" and "right" are the two ends of the cabinets as
 * you face the main wall: the ends of the legs of an L or U, and both sides of a galley.
 */
function stopEnds(k: KitchenSpec, shape: KitchenSpec["shape"], runs: Run[], nWall: number, pen: number | undefined) {
  const stopLo = runs.map(() => false);
  const stopHi = runs.map(() => false);
  const last = nWall - 1;
  if (k.stops?.left) {
    if (shape === "L") stopLo[1] = true;
    else stopLo[0] = true;
    if (shape === "galley" && runs[1].length >= runs[0].length) stopHi[1] = true;
  }
  if (k.stops?.right && pen === undefined) {
    stopHi[shape === "U" ? last : 0] = true;
    if (shape === "galley") {
      stopLo[1] = true;
      if (runs[0].length < runs[1].length) stopHi[0] = false;
    }
  }
  return { stopLo, stopHi };
}

/** The part of each run left for appliances and cabinets once the corners and the side walls take theirs. */
function useOf(runs: Run[], corners: Corner[], stopLo: boolean[], stopHi: boolean[]): Array<[number, number]> {
  return runs.map((run, r): [number, number] => {
    let lo = stopLo[r] ? STOP_FILLER : 0;
    let hi = run.length - (stopHi[r] ? STOP_FILLER : 0);
    for (const c of corners) {
      const stop = BASE_DEPTH + c.retWidth;
      if (c.owner === r) {
        const w = c.closed ? stop : c.width > 0 ? c.width : BASE_DEPTH;
        if (c.ownerEnd === "lo") lo = Math.max(lo, w);
        else hi = Math.min(hi, run.length - w);
      }
      if (c.ret === r) {
        if (c.retEnd === "lo") lo = Math.max(lo, stop);
        else hi = Math.min(hi, run.length - stop);
      }
    }
    return [round2(lo), round2(Math.max(lo, hi))];
  });
}

/** Blind corner bases come 42 and 45 in wide: the wider one takes up 3 odd inches that would be a filler. */
const BBC_WIDE = 45;
const BBC_WIDE_COST = 1;
/** Giving up a corner cabinet: only when the room works a good deal better without it. */
const CLOSED_COST = 30;
/** With 10 ft or more on both walls there is room to work around a corner cabinet: it stays. */
const CLOSED_ROOMY = 90;

/** Use these corners (a plan's choice) and what they leave of each run. */
function setCorners(g: KGeo, corners: Corner[]) {
  g.corners = corners;
  g.use = useOf(g.runs, corners, g.stopLo, g.stopHi);
}

/** Every way to do the corners, cheapest first: as they are, a wider blind corner, or a closed one. */
function cornerChoices(g: KGeo): Array<{ corners: Corner[]; cost: number }> {
  let out: Array<{ corners: Corner[]; cost: number }> = [{ corners: [], cost: 0 }];
  for (const c of g.corners) {
    const opts = [{ c, cost: 0 }];
    if (c.type === "BBC" && c.width === CORNER_W.BBC && g.use[c.owner][1] - g.use[c.owner][0] >= BBC_WIDE - CORNER_W.BBC - 0.01) opts.push({ c: { ...c, width: BBC_WIDE }, cost: BBC_WIDE_COST });
    if (!c.closed && c.ret !== g.pen) opts.push({ c: closeCorner(c), cost: c.type === "LS" ? CLOSED_ROOMY : CLOSED_COST });
    out = opts.flatMap((o) => out.map((x) => ({ corners: [...x.corners, o.c], cost: x.cost + o.cost })));
  }
  // two wide corners on one wall have to fit it together
  const fits = (corners: Corner[]) =>
    g.runs.every((run, r) => {
      const mine = corners.filter((c) => c.owner === r);
      if (mine.length < 2 || !mine.some((c) => c.width === BBC_WIDE)) return true;
      return mine.reduce((t, c) => t + (c.closed ? BASE_DEPTH + c.retWidth : c.width || BASE_DEPTH), 0) <= run.length + 0.01;
    });
  return out.filter((o) => fits(o.corners)).sort((a, b) => a.cost - b.cost);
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
  /** Drawn kitchens: bare floor with no wall cabinets over it. */
  bare?: Slot[];
  /** Smaller appliances used in place of the ones asked for (a short kitchen): their widths. */
  compact?: { dw?: number; range?: number; fridge?: number };
  /** Width of the fridge itself (its slot is the opening). */
  fridgeWidth?: number;
  /** Search cost of this plan (lower is better). */
  cost: number;
  /** The corners the plan was made with (a blind corner may be 45 in, or closed). */
  corners?: Corner[];
}

/** What one search assumes: the dishwasher and range widths, and the island's center line (plan x) and half length. */
interface PlanOpts {
  dw: number;
  rw: number;
  /** A smaller fridge than the one asked for, tried only when the sink, stove and fridge do not all fit. */
  fridge?: number;
  /** A 24 in sink cabinet may go on any run (the same last resort). */
  smallSink?: boolean;
  /** The dishwasher may stand nearer to a corner than the guideline (the same last resort). */
  tightDw?: boolean;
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
  /** This edge is just past the filler at a corner or a side wall: its filler sizes (a small gap here joins that filler). */
  aFill?: number[];
  bFill?: number[];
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
  fixed: Array<Slot & { kind: "fridge" | "panel" | "tall" | "filler" }>;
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
/** A range closer than 12 in to the other wall's cabinets in an inside corner: per inch short. Only a tie breaker, when nothing else gets worse. */
const RANGE_CORNER = 0.09;
/** A range right against a side wall: pots, heat and grease on the wall. Only when nothing else fits. */
const RANGE_WALL = 60;
const RANGE_WALL_GAP = 6;
/** The oven or dishwasher door opens into the side of a fridge on the next wall. */
const DOOR_BLOCKED = 60;
/** Floor an open oven or dishwasher door takes in front of the cabinets. */
const DOOR_OUT = 20;
/** Using a compact dishwasher or range when a full size one was asked for. */
const COMPACT_COST = 6;
/** A dishwasher right beside the range (its door opens in front of the cook). */
const DW_BY_RANGE = 8;
/** A dishwasher at an open run end (only its end panel holds the counter there): better than none. */
const DW_AT_END = 20;
/** ... or nearer to a corner than the guideline: better than a 24 in sink cabinet, worse than a 30 in one. */
const DW_CLOSE = 15;
/** A smaller fridge than the one asked for, per size down. */
const SMALL_FRIDGE = 10;
/** A sink or dishwasher with only a filler between it and an open run end: it should stand right at the end. */
const END_FILLER = 20;
/** The sink on another wall than the window, and a window that cannot center on the sink. */
const WINDOW_AWAY = 300;
const WINDOW_OFF = 30;
/** The stove (and its hood) in front of the window. */
const WINDOW_HIT = 200;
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
        if (g.island) cfg.cost += islandCost(g, cfg);
        out.push(cfg);
      }
    }
  }
  return out.sort((a, b) => a.cost - b.cost);
}

/**
 * The island the customer asked for has no room, or is an inch shorter, because of where the fridge
 * and the tall units stand. An island goes before a pantry (200 each): one never pushes it out.
 */
const ISLAND_GONE = 250;
const ISLAND_SHORT = 0.5;
/** What standing the fridge and the tall units here takes from the island (the counters are the same wherever they stand). */
function islandCost(g: KGeo, cfg: Config): number {
  const obs: Rect[] = [];
  g.runs.forEach((run, r) => {
    if (r === g.pen) return void obs.push(runRect(run, COUNTER_DEPTH, run.length + END_OVERHANG, BASE_DEPTH + ISLAND_FRONT - g.penSpec!.depth, BASE_DEPTH + ISLAND_FRONT));
    const deep = cfg.fixed.filter((f) => f.run === r && f.kind !== "filler");
    for (const f of deep) obs.push(runRect(run, f.from, f.to, 0, f.kind === "fridge" ? FRIDGE_DEPTH : BASE_DEPTH));
    const open = (from: boolean) => (!(from ? g.cornerLo : g.cornerHi)[r] && !(from ? g.stopLo : g.stopHi)[r] ? END_OVERHANG : 0);
    const mid = run.length / 2;
    const a = Math.max(-open(true), ...deep.filter((f) => f.to <= mid).map((f) => f.to));
    const b = Math.min(run.length + open(false), ...deep.filter((f) => f.from >= mid).map((f) => f.from));
    if (b > a) obs.push(runRect(run, a, b, 0, COUNTER_DEPTH));
  });
  const spot = islandSpot(g, obs);
  return spot ? (Math.round(g.island!.length) - spot.L) * ISLAND_SHORT : ISLAND_GONE;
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
    // against a side wall the fridge door needs twice the filler to open
    if (items[0] === "fridge" && (end === "lo" ? g.stopLo : g.stopHi)[run]) {
      const s: Slot = end === "lo" ? { run, from: cur, to: cur + STOP_FILLER } : { run, from: cur - STOP_FILLER, to: cur };
      cur += end === "lo" ? STOP_FILLER : -STOP_FILLER;
      cfg.fixed.push({ ...s, kind: "filler" });
    }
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
    const fillLo = buttFill(g.corners, r, "lo") ? RET_FILL : g.stopLo[r] ? STOP_FILL : undefined;
    const fillHi = buttFill(g.corners, r, "hi") ? RET_FILL : g.stopHi[r] ? STOP_FILL : undefined;
    const fixed = cfg.fixed.filter((f) => f.run === r).sort((a, b) => a.from - b.from);
    const out: Span[] = [];
    let a = lo;
    let aBlock = false;
    for (const f of fixed) {
      if (f.from > a + 0.01) out.push({ a, b: f.from, aBlock, bBlock: true, aCorner: !aBlock && ownLo, bCorner: false, aFill: aBlock ? undefined : fillLo });
      a = Math.max(a, f.to);
      aBlock = true;
    }
    if (hi > a + 0.01) out.push({ a, b: hi, aBlock, bBlock: false, aCorner: !aBlock && ownLo, bCorner: ownHi, aFill: aBlock ? undefined : fillLo, bFill: fillHi });
    return out;
  });
}

/**
 * Cost of a gap left at a span edge: a filler of 3.5 in or more is awkward, any filler against the
 * corner cabinet is wrong, a filler up to 3 in beside a fridge or tall unit is normal, and a 9 in box
 * at an open run end is a little worse than a wider neighbor.
 */
function edgeGap(g: number, edge: Edge): number {
  // past the filler at a corner or a side wall: the gap and the leftover inches join that filler (under 8 in no cabinet fits)
  if (typeof edge !== "string") {
    const list = endFillers(edge[0] + g, edge);
    return fillersCost(list) + (list.length > 1 ? 0.6 : 0);
  }
  if (edge === "block") return g >= 9 - 1e-6 ? 0 : fillerCost(g);
  if (edge === "corner") return g > 0.25 && g < 9 - 1e-6 ? 4 + awkward(g) : 0;
  return awkward(g) + narrowEnd(g);
}
const fillersCost = (list: number[]) => list.reduce((t, w) => t + fillerCost(w), 0);
/** Each cabinet box a gap is filled with costs a little: fewer, wider cabinets read cleaner (B36 + B33, not B21 + B21 + B27). */
const BOX = 0.3;
const boxes = (g: number) => (g >= 9 - 1e-6 ? Math.ceil(g / 36 - 1e-9) : 0);
/** The odd inches of a gap filled with cabinets end up as a small filler between them and the next piece. */
const oddFiller = (g: number) => (g >= 9 - 1e-6 && g - 3 * Math.floor(g / 3 + 1e-9) >= 0.5 ? 0.2 : 0);
/** A gap at a span edge: its filler and its cabinet boxes (a side wall's filler takes the odd inches). */
function gapCost(g: number, edge: Edge): number {
  // the planner asks for the same few gaps thousands of times
  let of = GAPS.get(edge);
  if (!of) GAPS.set(edge, (of = new Map()));
  let hit = of.get(g);
  if (hit === undefined) {
    hit = edgeGap(g, edge) + BOX * boxes(g) + (edge === STOP_FILL ? 0 : oddFiller(g));
    if (of.size >= 4000) of.clear();
    of.set(g, hit);
  }
  return hit;
}
/** By what the gap ends at (the filler lists are constants, so there are only a few). */
const GAPS = new Map<Edge, Map<number, number>>();
/** What a gap ends at: a corner cabinet, a fridge or tall unit, nothing special, or an end that needs one of these fillers. */
type Edge = "corner" | "block" | "plain" | number[];
const aEdge = (sp: Span): Edge => (sp.aCorner ? "corner" : sp.aBlock ? "block" : sp.aFill || "plain");
const bEdge = (sp: Span): Edge => (sp.bCorner ? "corner" : sp.bBlock ? "block" : sp.bFill || "plain");

/**
 * Spots for a piece in [a, b]: 3 in steps from the start, and near the end also 3 in steps from the
 * end (so the odd inches can sit at either end; further from the end they land in a gap with
 * cabinets in it, where they make a small filler either way). `all`: from the end over the whole
 * stretch, so a side wall's filler can take the odd inches.
 */
function positions(a: number, b: number, w: number, all = false): number[] {
  const out: number[] = [];
  for (let x = a; x + w <= b + 1e-6; x += 3) out.push(round2(x));
  const e = round2(b - w);
  const odd = round2((b - a - w) % 3);
  if (odd > 0.01 && Math.abs(odd - 3) > 0.01) for (let x = e; x >= a - 1e-6 && (all || x >= e - 12 - 1e-6); x -= 3) out.push(round2(x));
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
 * 18 in dishwasher and a 24 in range (used only when they make the kitchen work better). When
 * something still does not fit, a smaller sink and stove may do it, and a smaller fridge when the
 * sink, stove or fridge itself is missing.
 */
function cachedPlan(g: KGeo, island?: { cx: number; half: number }): KitchenPlan {
  const app = g.k.appliances || ({} as KitchenSpec["appliances"]);
  const key = JSON.stringify([g.shape, g.walls, g.pen !== undefined ? g.penSpec : 0, g.island ?? 0, g.rw, g.fw, g.panel, g.tallUnits, app, g.stopLo, g.stopHi, g.window, g.across, island ? [round2(island.cx), round2(island.half)] : null]);
  const hit = PLAN_CACHE.get(key);
  if (hit) return hit;
  const asked = { corners: g.corners, fw: g.fw };
  const choices = cornerChoices(g);
  let plan: KitchenPlan | undefined;
  const search = (opts: PlanOpts[]) => {
    for (const { corners, cost } of choices) {
      if (plan && cost >= plan.cost) break;
      setCorners(g, corners);
      for (const o of opts) {
        const compact = { dw: o.dw !== DW_WIDTH, range: o.rw !== g.rw };
        const extra = cost + COMPACT_COST * ((compact.dw ? 1 : 0) + (compact.range ? 1 : 0)) + SMALL_FRIDGE * (o.fridge ? FRIDGE_WIDTHS.indexOf(g.fridge) - FRIDGE_WIDTHS.indexOf(o.fridge) : 0);
        g.fw = o.fridge ? o.fridge + FRIDGE_GAP : asked.fw;
        const p = planKitchen(g, o, plan ? plan.cost - extra : Infinity);
        if (!p) continue;
        plan = {
          ...p,
          cost: p.cost + extra,
          corners,
          fridgeWidth: o.fridge || g.fridge,
          compact: { dw: compact.dw && p.dw ? o.dw : undefined, range: compact.range && p.range ? o.rw : undefined, fridge: p.fridge ? o.fridge : undefined },
        };
      }
    }
  };
  const opts: PlanOpts[] = [];
  const small = wallRun(g) < COMPACT_RUN - 0.01;
  const dws = app.dishwasher ? [DW_WIDTH, DW_SLIM] : [DW_WIDTH];
  for (const dw of small ? dws : [DW_WIDTH]) for (const rw of small && app.range && g.rw > RANGE_SLIM ? [g.rw, RANGE_SLIM] : [g.rw]) opts.push({ dw, rw, island });
  search(opts);
  const missing = (p = plan) => [app.sink && !p?.sink, app.range && !p?.range, app.fridge && !p?.fridge].filter(Boolean).length;
  const count = (p = plan) => missing(p) + (app.dishwasher && !p?.dw ? 1 : 0);
  if (count()) {
    const before = plan;
    const all = !missing();
    const smaller = (list: number[], w: number) => list.filter((v) => v < w && v <= 30).reverse();
    const fridges = [undefined, ...(app.fridge && !all ? smaller(FRIDGE_WIDTHS, g.fridge) : [])];
    const ranges = [g.rw, ...(app.range ? smaller(RANGE_WIDTHS, g.rw) : [])];
    search(fridges.flatMap((fridge) => ranges.flatMap((rw) => dws.map((dw) => ({ dw, rw, fridge, smallSink: true, tightDw: true, island })))));
    if (count() >= count(before) && missing() >= missing(before)) plan = before; // smaller pieces that gain nothing
  }
  g.fw = asked.fw;
  setCorners(g, asked.corners);
  if (PLAN_CACHE.size >= 256) PLAN_CACHE.delete(PLAN_CACHE.keys().next().value as string);
  PLAN_CACHE.set(key, plan!);
  return plan!;
}
const PLAN_CACHE = new Map<string, KitchenPlan>();

/** The best plan that costs less than `limit`, if there is one. */
function planKitchen(g: KGeo, o: PlanOpts, limit: number): KitchenPlan | undefined {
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

  let best = limit;
  let pick: { cfg: Config; s?: Cand; d?: Slot; r?: Cand } | undefined;

  for (const cfg of configs(g)) {
    if (cfg.cost >= best) continue;
    const spans = spansOf(g, cfg);
    const blockers = (r: number) => cfg.fixed.filter((f) => f.run === r && (f.kind === "fridge" || f.kind === "tall"));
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
      // the fridge stands at the outer side of its opening
      const [px, py] = point(fs.run, dir === 1 ? fs.from + g.fw / 2 - FRIDGE_GAP / 2 : fs.to - g.fw / 2 + FRIDGE_GAP / 2);
      F = { run: fs.run, dir, fe, lim, fixed, px, py, c0: landFridge(sideLand(Math.abs(lim - fe), fixed)) };
    }

    // the fridge stands 30 in out: on the next wall it can stop an oven or dishwasher door
    const fridgeBox = cfg.fridge && runRect(runs[cfg.fridge.run], cfg.fridge.from, cfg.fridge.to, 0, FRIDGE_DEPTH);
    const blocked = (r: number, from: number, to: number) => {
      if (!fridgeBox || r === cfg.fridge!.run) return 0;
      const d = runRect(runs[r], from + 0.5, to - 0.5, BASE_DEPTH + 1.5, BASE_DEPTH + DOOR_OUT);
      return d.x0 < fridgeBox.x1 && fridgeBox.x0 < d.x1 && d.y0 < fridgeBox.y1 && fridgeBox.y0 < d.y1 ? DOOR_BLOCKED : 0;
    };

    // Filler gaps and cabinet boxes in every span as it is; each candidate carries the change its own
    // placement makes (gap), so the bounds below see it before the pair is tried.
    // an empty span: beside a blind corner's return its fillers take the leftover, otherwise one filler (or cabinets)
    const spanAwk = (sp: Span) =>
      sp.aFill && sp.bFill
        ? fillersCost(endFillers(sp.b - sp.a + sp.aFill[0] + sp.bFill[0], sp.aFill, sp.bFill)) + BOX * boxes(sp.b - sp.a)
        : gapCost(sp.b - sp.a, sp.aFill || sp.bFill || (sp.aCorner || sp.bCorner ? "corner" : sp.aBlock || sp.bBlock ? "block" : "plain"));
    const awkTotal = spans.reduce((t, sp) => t + sp.reduce((u, x) => u + spanAwk(x), 0), 0);
    const placed = (sp: Span, a: number, b: number) => gapCost(a - sp.a, aEdge(sp)) + gapCost(sp.b - b, bEdge(sp)) - spanAwk(sp);
    const legTo = (px: number, py: number) => (F ? leg(Math.hypot(px - F.px, py - F.py) / 12) : 0);
    const base0 = cfg.cost + (F ? F.c0 : 0) + awkTotal;

    // sink candidates on every run that can take one (wall runs and the peninsula)
    const sinks: Array<Cand | undefined> = [];
    if (wantSink) {
      for (let r = 0; r < runs.length; r++) {
        const short = use[r][1] - use[r][0] < 54;
        const widths = short || o.smallSink ? [...SINK_WIDTHS, 24] : SINK_WIDTHS;
        const runCost = r === main ? 0 : r === g.pen ? 12 : 8;
        for (const sp of spans[r]) {
          const [le, re] = edges(r, sp);
          for (const w of widths) {
            for (const from of positions(sp.a, sp.b, w, g.stopLo[r] || g.stopHi[r])) {
              const to = round2(from + w);
              const land = landSink(sideLand(from - le, Math.max(0, sp.a - le)), sideLand(re - to, Math.max(0, re - sp.b)));
              const c = (from + to) / 2;
              const [px, py] = point(r, c);
              // with an island the sink faces it: on (or near) the island's center line
              const off = o.island ? Math.abs(px - o.island.cx) : 0;
              const facing = o.island ? off * ISLAND_SINK + Math.max(0, off - (o.island.half - 12)) * ISLAND_SINK_OFF : 0;
              const c0 = land + (SINK_W_COST[w] ?? 0) + runCost + Math.abs(c - mid(r)) / (r === main ? 24 : 48) + facing + windowCost(g, r, sp, c);
              const cand: Cand = { run: r, from, to, span: sp, le, re, land, c0, lb: 0, px, py, leg: legTo(px, py), gap: 0 };
              // each dishwasher spot: the span cost of the pair, and the sink landing with the dishwasher top
              // counted as it is (a gap past it under 9 in is only a filler), its change carried in c
              cand.dws = dwOptions(g, cand, wantDw, o.dw, o.tightDw).map((d) => {
                const dl = sinkLand(cand, d.slot, le, re);
                const a = d.slot ? Math.min(from, d.slot.from) : from;
                const b = d.slot ? Math.max(to, d.slot.to) : to;
                const sliver = (gap: number) => (gap >= 0.5 && gap < 9 - 1e-6 ? END_FILLER : 0);
                const atEnd = (aEdge(sp) === "plain" && !g.cornerLo[r] ? sliver(a - sp.a) : 0) + (bEdge(sp) === "plain" && !g.cornerHi[r] ? sliver(sp.b - b) : 0);
                return { ...d, c: d.c + dl - land + atEnd + (d.slot ? blocked(r, d.slot.from, d.slot.to) : 0), land: dl, gap: placed(sp, a, b) };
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
          for (const from of positions(sp.a, sp.b, rw, g.stopLo[r] || g.stopHi[r])) {
            const to = round2(from + rw);
            const land = landRange(sideLand(from - le, Math.max(0, sp.a - le)), sideLand(re - to, Math.max(0, re - sp.b)));
            const c = (from + to) / 2;
            const [px, py] = point(r, c);
            // never right at an open run end: 12 in of counter beyond it keeps pot handles over the counter
            const openLo = !sp.aBlock && !g.cornerLo[r] ? Math.max(0, 12 - from) : 0;
            const openHi = !sp.bBlock && !g.cornerHi[r] ? Math.max(0, 12 - (runs[r].length - to)) : 0;
            const corner = (g.cornerLo[r] ? Math.max(0, 12 - (from - BASE_DEPTH)) : 0) + (g.cornerHi[r] ? Math.max(0, 12 - (runs[r].length - to - BASE_DEPTH)) : 0);
            const wall = (!sp.aBlock && g.stopLo[r] && from < RANGE_WALL_GAP) || (!sp.bBlock && g.stopHi[r] && runs[r].length - to < RANGE_WALL_GAP) ? RANGE_WALL : 0;
            const gap = placed(sp, from, to);
            const hood: [number, number] = [hoodEnd(from - sp.a, aEdge(sp)), hoodEnd(sp.b - to, bEdge(sp))];
            const c0 = land + Math.abs(c - mid(r)) / 48 + (openLo + openHi) * RANGE_END + corner * RANGE_CORNER + wall + blocked(r, from, to) + gap + hood[0] + hood[1];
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
            const win = windowAt(g, S.run, S.span, (S.from + S.to) / 2);
            if (win && win.from < R.to - 0.01 && R.from < win.to - 0.01) x += WINDOW_HIT;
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

  if (!pick) return undefined;
  const plan: KitchenPlan = { talls: [], cost: best };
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

/**
 * Where a window centered on `c` can go on run `r`: clear of the corner wall cabinets and of a
 * fridge or tall unit beside the span. `off` is how far it ends up from `c`; undefined when the
 * window is on another run or there is none.
 */
function windowAt(g: KGeo, r: number, sp: Span, c: number): { from: number; to: number; off: number } | undefined {
  if (!g.window || g.window.run !== r) return undefined;
  const w = g.window.width;
  const own = (end: End) => g.corners.some((x) => x.owner === r && x.ownerEnd === end && x.ret !== g.pen);
  const lo = sp.aBlock ? sp.a : g.cornerLo[r] ? (own("lo") ? BASE_DEPTH : WALL_DEPTH) : 0;
  const penHere = g.pen !== undefined && r === g.main; // no wall cabinets at a peninsula
  const hi = sp.bBlock ? sp.b : g.runs[r].length - (g.cornerHi[r] && !penHere ? (own("hi") ? BASE_DEPTH : WALL_DEPTH) : 0);
  const room = hi - lo;
  if (w > room) return { from: round2(lo), to: round2(hi), off: w };
  const from = Math.min(hi - w, Math.max(lo, c - w / 2));
  return { from: round2(from), to: round2(from + w), off: round2(Math.abs(from + w / 2 - c)) };
}

/** What a sink centered on `c` of run `r` costs with the window: on its wall, under its middle. */
function windowCost(g: KGeo, r: number, sp: Span, c: number): number {
  if (!g.window) return 0;
  const at = windowAt(g, r, sp, c);
  if (!at) return WINDOW_AWAY;
  return at.off > 0.01 ? WINDOW_OFF + at.off * 3 : 0;
}

/** Dishwasher spots beside a sink: room to stand at the open door, and away from an open run end when it can. */
function dwOptions(g: KGeo, S: Cand, want: boolean, width = DW_WIDTH, tight = false): DwOpt[] {
  const none: DwOpt = { c: want ? 300 : 0 };
  if (!want) return [none];
  const out: DwOpt[] = [];
  const r = S.run;
  const L = g.runs[r].length;
  const sp = S.span;
  // from the corner wall to the near edge of the dishwasher
  const good = COUNTER_DEPTH + DW_STAND;
  const reach = tight ? COUNTER_DEPTH + DW_STAND_TIGHT : good;
  for (const [from, to] of [
    [S.to, S.to + width],
    [S.from - width, S.from],
  ]) {
    if (from < sp.a - 0.01 || to > sp.b + 0.01) continue;
    if (g.cornerLo[r] && from < reach - 0.01) continue;
    if (g.cornerHi[r] && L - to < reach - 0.01) continue;
    const atEnd = (!g.cornerLo[r] && !g.stopLo[r] && !sp.aBlock && from - sp.a < 9 - 0.01) || (!g.cornerHi[r] && !g.stopHi[r] && !sp.bBlock && sp.b - to < 9 - 0.01);
    const close = (g.cornerLo[r] && from < good - 0.01) || (g.cornerHi[r] && L - to < good - 0.01);
    const besideTall = (sp.aBlock && Math.abs(from - sp.a) < 0.01) || (sp.bBlock && Math.abs(to - sp.b) < 0.01);
    out.push({ slot: { run: r, from: round2(from), to: round2(to) }, c: (besideTall ? 3 : 0) + (atEnd ? DW_AT_END : 0) + (close ? DW_CLOSE : 0) });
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
  if (plan.corners) setCorners(g, plan.corners);
  const { runs } = g;
  const ceiling = k.ceiling || 96;
  const spot = windowSpot(g, plan);

  runs.forEach((run, r) => buildBase(g, plan, run, r));
  if (k.uppers) runs.forEach((run, r) => r < g.nWall && buildUppers(g, plan, run, r, spot?.run === r ? spot : undefined));
  runs.forEach(mergeFillers);

  // Counters and finished ends.
  runs.forEach((run, r) => {
    const L = run.length;
    if (r === g.pen) {
      if (run.pieces.length && L > COUNTER_DEPTH + 1) run.counter = { from: COUNTER_DEPTH, to: L, depth: g.penSpec!.depth };
      run.finishedEnds = run.pieces.length ? ["end"] : [];
      return;
    }
    const parts = run.pieces.filter((p) => p.elevation < 1 && !["fridge", "tall", "end-panel"].includes(p.kind) && !(p.kind === "filler" && p.height > BASE_HEIGHT));
    if (parts.length) {
      run.counter = { from: Math.min(...parts.map((p) => p.x)), to: round2(Math.max(...parts.map((p) => p.x + p.width))), depth: COUNTER_DEPTH };
      // the counter of a run that stops at the corner square runs on into the corner
      if (butts(g.corners, r, "lo")) run.counter.from = 0;
      if (butts(g.corners, r, "hi")) run.counter.to = L;
    }
    const ends: Array<"start" | "end"> = [];
    if (!g.cornerLo[r] && !g.stopLo[r]) ends.push("start");
    // with a peninsula the main run's corner cabinet shows its side to the seating side
    if ((!g.cornerHi[r] && !g.stopHi[r]) || (g.pen !== undefined && r === g.main)) ends.push("end");
    run.finishedEnds = run.pieces.length ? ends : [];
  });

  let island: IslandFit | undefined;
  if (g.island) {
    island = placeIsland(g, runs);
    if (island.run) runs.push(island.run);
  }

  const layout: AreaLayout = { areaId: area.id, kind: "kitchen", runs, ceiling, bounds: boundsOf(runs), checks: [] };
  if (spot) layout.window = { run: spot.run, from: spot.from, to: spot.to, sill: WINDOW_SILL, head: Math.max(WINDOW_SILL + 12, Math.min(WINDOW_HEAD, ceiling - 6)) };
  if (g.across) layout.across = g.across;
  if (k.stops) layout.stops = { left: !!k.stops.left, right: !!k.stops.right };
  const out = leftOut(g, plan, island);
  if (out.length) layout.leftOut = out;
  layout.checks = nkbaChecks(g, layout, plan, island, spot);
  return { layout, island };
}

/** What was asked for and is not in the plan. */
function leftOut(g: KGeo, plan: KitchenPlan, island: IslandFit | undefined): LeftOut[] {
  const app = g.k.appliances || ({} as KitchenSpec["appliances"]);
  const out: LeftOut[] = [];
  if (app.sink && !plan.sink) out.push("sink");
  if (app.dishwasher && !plan.dw) out.push("dishwasher");
  if (app.range && !plan.range) out.push("range");
  if (app.fridge && !plan.fridge) out.push("fridge");
  if (plan.talls.length < g.tallUnits) out.push("tall");
  if (island && !island.run) out.push("island");
  if (noPeninsula(g)) out.push("peninsula");
  return out;
}

/** A peninsula was asked for, on a shape that can have one, and its wall is too short. */
const noPeninsula = (g: KGeo) => !!g.k.peninsula && (g.shape === "one-wall" || g.shape === "L") && g.pen === undefined;

interface WindowSpot {
  run: number;
  from: number;
  to: number;
  /** How far its middle is from the sink's (undefined: the sink is on another wall, or there is none). */
  off?: number;
  /** The stove stands in front of it. */
  hit: boolean;
}

/** Where the window is: over the middle of the sink when the sink is on its wall, else near the middle of the wall. */
function windowSpot(g: KGeo, plan: KitchenPlan): WindowSpot | undefined {
  if (!g.window) return undefined;
  const r = g.window.run;
  const on = [plan.fridge, plan.panel, ...plan.talls].filter((s): s is Slot => !!s && s.run === r).sort((a, b) => a.from - b.from);
  const mid = g.runs[r].length / 2;
  const sink = plan.sink?.run === r ? (plan.sink.from + plan.sink.to) / 2 : undefined;
  const c = sink ?? mid;
  // the open stretch between tall pieces that holds the sink, or the longest one
  const spans: Span[] = [];
  let a = 0;
  for (const s of [...on, { from: g.runs[r].length, to: g.runs[r].length }]) {
    if (s.from > a + 0.01) spans.push({ a, b: s.from, aBlock: a > 0, bBlock: s.from < g.runs[r].length, aCorner: false, bCorner: false });
    a = Math.max(a, s.to);
  }
  const sp = spans.find((x) => sink !== undefined && x.a <= sink && x.b >= sink) || [...spans].sort((x, y) => y.b - y.a - (x.b - x.a))[0];
  const at = sp && windowAt(g, r, sp, c);
  if (!at || at.to - at.from < 6) return undefined;
  const R = plan.range;
  return { run: r, from: at.from, to: at.to, off: sink === undefined ? undefined : at.off, hit: !!R && R.run === r && at.from < R.to - 0.01 && R.from < at.to - 0.01 };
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
  // cabinetry runs from cs to ce: a run that butts into a corner stops at the corner square
  const cs = butts(g.corners, r, "lo") ? Math.min(L, BASE_DEPTH) : 0;
  const ce = butts(g.corners, r, "hi") ? Math.max(cs, L - BASE_DEPTH) : L;
  let retLoEnd = cs;
  // Beside a blind or closed corner: a filler of 3 in (2 in at the least, and it takes the remainder) keeps this
  // run's doors and pulls clear of the other run. At a side wall: 1.5 in. They are laid with the fill below.
  const fillLo = buttFill(g.corners, r, "lo") ? RET_FILL : g.stopLo[r] ? STOP_FILL : undefined;
  const fillHi = buttFill(g.corners, r, "hi") ? RET_FILL : g.stopHi[r] ? STOP_FILL : undefined;
  for (const c of [...g.corners].sort((a, b) => (a.retEnd === "lo" ? 0 : 1) - (b.retEnd === "lo" ? 0 : 1))) {
    if (c.owner === r && c.width > 0) {
      const from = c.ownerEnd === "lo" ? 0 : L - c.width;
      items.push({ from, to: from + c.width, p: base("corner-base", `${c.type}${c.width}`, 1, c.type === "LS" ? 0 : 1) });
    }
    if (c.ret === r && c.type === "LS") {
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
    items.push({ from: plan.fridge!.from, to: plan.fridge!.to, p: { kind: "fridge", height: 70, depth: FRIDGE_DEPTH, elevation: 0, doors: 0, drawers: 0, label: `REF${plan.fridgeWidth || g.fridge}`, appliance: true } });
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
  // the fillers a gap needs at an end of the run
  const ends = (a: number, b: number) => ({ lead: Math.abs(a - cs) < 0.01 ? fillLo : undefined, trail: Math.abs(b - ce) < 0.01 ? fillHi : undefined });
  // a tall piece against a side wall: the filler runs the full height
  const tallFiller = (from: number, to: number) => add(run, { kind: "filler", x: round2(from), width: round2(to - from), height: g.top, depth: BASE_DEPTH, elevation: 0, doors: 0, drawers: 0, label: `F${Math.round(to - from)}` });
  const isTall = (it?: Item) => !!it && (it.p.kind === "fridge" || it.p.kind === "tall");
  let x = cs;
  let prev: Item | undefined;
  for (const it of items) {
    if (it.from > x + 0.25) {
      if (!prev && g.stopLo[r] && isTall(it)) tallFiller(x, it.from);
      else fillBase(run, x, it.from, { drawerNear, ...ends(x, it.from) });
    }
    add(run, { ...it.p, x: round2(it.from), width: round2(it.to - it.from) });
    x = Math.max(x, it.to);
    prev = it;
  }
  if (ce > x + 0.25) {
    if (g.stopHi[r] && isTall(prev)) tallFiller(x, ce);
    else fillBase(run, x, ce, { drawerNear, ...ends(x, ce), restAtStart: !g.cornerHi[r] && !g.stopHi[r] && x > cs + 0.25 });
  }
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

/** What a stretch of wall cabinets ends at. "gap": a window or a stove without a hood, where odd inches just leave the gap wider. */
type UpEdge = "open" | "block" | "corner" | "ret" | "stop" | "hood" | "gap";

/** The hood has the same filler on both sides, 1 in at least so the cabinet doors clear it. */
const HOOD_FILL_MIN = 1;
const HOOD_FILL_MAX = 3;

interface UpFill {
  cost: number;
  lead: number;
  widths: number[];
  trail: number;
}

/** Cost of `extra` leftover inches put at an edge that already has a filler of `own` inches. */
function upFillerCost(edge: UpEdge, own: number, extra: number): number {
  const w = own + extra;
  if (edge === "gap" || w < 0.01) return 0;
  if (edge === "ret" || edge === "stop") return w <= 3 + 1e-6 ? 0 : 0.4 + (w - 3) * 0.6;
  if (extra < 0.01) return 0;
  return (edge === "open" ? 4 : edge === "hood" ? 1.5 + extra * 0.25 + Math.max(0, w - HOOD_FILL_MAX) : 0.3) + extra * 0.05;
}

/**
 * Wall cabinets for [from, to): 9 to 36 in wide in 3 in steps, as few as look right, with their
 * joints over the joints of the base cabinets (`seams`) where that costs no extra narrow box, and
 * hardly ever over the middle of the sink. When nothing fits, a cabinet may stand tight to the hood
 * (or closer to the corner): better than a wide board there.
 */
function splitUppers(from: number, to: number, left: UpEdge, right: UpEdge, hood: number, seams: number[], sink?: Slot): UpFill {
  const len = round2(to - from);
  const own = (e: UpEdge, last = false) => (e === "ret" ? (last ? [FILL_LAST] : RET_FILL) : e === "stop" ? STOP_FILL : e === "hood" && !last ? [hood] : [0]);
  let best: UpFill | undefined;
  for (const last of [false, true]) {
    if (best) break;
    for (const a of own(left, last)) {
      for (const b of own(right, last)) {
        const room = round2(len - a - b);
        if (room < 9 - 1e-6) continue;
        const sum = 3 * Math.floor(room / 3 + 1e-6);
        const rest = round2(room - sum);
        for (const share of rest > 0.01 ? [0, 1, 0.5] : [0]) {
          if (share === 0.5 && ![left, right].every((e) => e === "ret" || e === "stop")) continue;
          const lead = a + rest * (1 - share);
          const trail = b + rest * share;
          const boxes = splitBoxes(from + lead, sum, seams, sink);
          const tight = last && (left === "hood" || right === "hood") ? 4 : 0;
          const cost = boxes.cost + tight + upFillerCost(left, a, lead - a) + upFillerCost(right, b, trail - b);
          if (!best || cost < best.cost - 1e-9) best = { cost, lead: round2(lead), widths: boxes.widths, trail: round2(trail) };
        }
      }
    }
  }
  // no cabinet fits: one filler, or just wall at an open run end, a window or a stove without a hood
  const bare = [left, right].some((e) => e === "gap" || e === "open");
  return best || { cost: 6, lead: bare ? 0 : len, widths: [], trail: 0 };
}

/** The cheapest way to cut `sum` inches starting at `x0` into wall cabinets. */
function splitBoxes(x0: number, sum: number, seams: number[], sink?: Slot): { cost: number; widths: number[] } {
  const n = Math.round(sum / 3);
  // the cheapest cost up to each 3 in, and the last cabinet there
  const costs = [0];
  const last = [0];
  for (let i = 1; i <= n; i++) {
    let low = Infinity;
    let pick = 0;
    const joint = x0 + i * 3;
    const overSink = !!sink && joint > sink.from && joint < sink.to;
    const off = i < n && !seams.some((v) => Math.abs(v - joint) <= 1.5 + 0.01) ? (overSink ? 1.8 : 0.9) : 0;
    for (let w = Math.min(12, i); w >= 3; w--) {
      const inches = w * 3;
      // a box costs 1, a narrow one more; the last term keeps equal boxes equal
      const cost = costs[i - w] + 1 + (inches < 12 ? 1.6 : inches < 15 ? 0.5 : 0) + off + inches * inches * 0.0004;
      if (cost < low - 1e-9) {
        low = cost;
        pick = inches;
      }
    }
    costs.push(low);
    last.push(pick);
  }
  const widths: number[] = [];
  for (let i = n; i > 0 && last[i] > 0; i -= last[i] / 3) widths.unshift(last[i]);
  return { cost: costs[n], widths };
}

function buildUppers(g: KGeo, plan: KitchenPlan, run: Run, r: number, spot?: WindowSpot) {
  const L = run.length;
  const top = g.top;
  const h = round2(top - WALL_BOTTOM);
  if (h <= 0 || L <= 0) return;
  const retLo = g.corners.some((c) => c.ret === r && c.retEnd === "lo");
  const retHi = g.corners.some((c) => c.ret === r && c.retEnd === "hi");
  const ws = retLo ? Math.min(L, WALL_DEPTH) : 0;
  const we = retHi ? Math.max(ws, L - WALL_DEPTH) : L;
  // what stands between the stretches of wall cabinets
  type Block = { from: number; to: number; edge: UpEdge; add?: () => void };
  const blocks: Block[] = [];
  const upper = (kind: PieceKind, x: number, width: number, label: string, doors: number, over: Partial<Piece> = {}) =>
    add(run, { kind, x: round2(x), width: round2(width), height: h, depth: WALL_DEPTH, elevation: WALL_BOTTOM, doors, drawers: 0, label, ...over });
  const filler = (x: number, w: number, over: Partial<Piece> = {}) => {
    if (w >= 0.5 - 1e-6) upper("filler", x, w, `F${Math.round(w)}`, 0, over);
  };
  for (const c of g.corners) {
    if (c.ret === g.pen || c.owner !== r || L < BASE_DEPTH) continue; // no wall cabinets on or toward a peninsula
    const from = c.ownerEnd === "lo" ? 0 : L - BASE_DEPTH;
    blocks.push({ from, to: from + BASE_DEPTH, edge: "corner", add: () => upper("corner-wall", from, BASE_DEPTH, `WBC${BASE_DEPTH}${Math.round(h)}`, 1) });
  }
  const on = (s?: Slot): s is Slot => !!s && s.run === r;
  for (const t of [...plan.talls, plan.panel]) if (on(t)) blocks.push({ from: t.from, to: t.to, edge: "block" });
  if (on(plan.fridge)) {
    const { from, to } = plan.fridge;
    const w = plan.fridgeWidth || g.fridge;
    const fh = Math.max(12, top - 72);
    const over = { height: fh, depth: BASE_DEPTH, elevation: top - fh };
    // the opening is a little wider than the fridge: a filler beside the side panel takes it
    const atStart = on(plan.panel) && plan.panel.to <= from + 0.01;
    blocks.push({
      from,
      to,
      edge: "block",
      add: () => {
        filler(atStart ? from : from + w, to - from - w, over);
        upper("wall", atStart ? to - w : from, w, `W${w}${Math.round(fh)}24`, 2, over);
      },
    });
  }
  if (on(plan.range)) {
    const { from, to } = plan.range;
    const w = round2(to - from);
    if (!g.k.appliances?.hood) blocks.push({ from, to, edge: "gap" });
    else blocks.push({ from, to, edge: "hood", add: () => upper("hood", from, w, `HOOD${Math.round(w)}`, 0, { height: top - 66, depth: 20, elevation: 66, appliance: true }) });
  }
  if (spot) blocks.push({ from: spot.from, to: spot.to, edge: "gap" });
  for (const s of plan.bare || []) if (on(s)) blocks.push({ from: s.from, to: s.to, edge: "gap" });
  blocks.sort((a, b) => a.from - b.from);
  // against a side wall: the tall filler beside a fridge or tall unit already reaches the top
  const sideWall = (b: Block | undefined, end: End) => (end === "lo" ? g.stopLo[r] : g.stopHi[r]) && !!b && b.edge === "block";
  const startEdge: UpEdge = retLo ? "ret" : g.stopLo[r] ? "stop" : "open";
  const endEdge: UpEdge = retHi ? "ret" : g.stopHi[r] ? "stop" : "open";

  // the open stretches, and the best cabinets for each with every hood filler size
  const seams = run.pieces.filter((p) => p.elevation < 1).flatMap((p) => [p.x, p.x + p.width]);
  const gaps: Array<{ from: number; to: number; left: UpEdge; right: UpEdge }> = [];
  let x = ws;
  let left: UpEdge = startEdge;
  for (const b of blocks) {
    const from = Math.max(b.from, ws);
    if (from > x + 0.25 && !(x === ws && sideWall(b, "lo"))) gaps.push({ from: x, to: from, left, right: b.edge });
    if (b.to > x) {
      x = Math.min(b.to, we);
      left = b.edge;
    }
  }
  if (we > x + 0.25 && !sideWall(blocks[blocks.length - 1], "hi")) gaps.push({ from: x, to: we, left, right: endEdge });
  const sizes = new Set([HOOD_FILL_MIN, 1.5, 2, 2.5, HOOD_FILL_MAX]);
  for (const s of gaps) if (s.left === "hood" || s.right === "hood") for (const own of [0, ...STOP_FILL, ...RET_FILL]) for (let v = round2((s.to - s.from - own) % 3); v <= HOOD_FILL_MAX; v += 3) if (v >= HOOD_FILL_MIN) sizes.add(round2(v));
  let best: { cost: number; fills: UpFill[] } | undefined;
  for (const hood of [...sizes].sort((a, b) => a - b)) {
    const fills = gaps.map((s) => splitUppers(s.from, s.to, s.left, s.right, hood, seams, on(plan.sink) ? plan.sink : undefined));
    const cost = fills.reduce((t, f) => t + f.cost, 0) + hood * 0.02;
    if (!best || cost < best.cost - 1e-9) best = { cost, fills };
  }

  gaps.forEach((s, i) => {
    const f = best!.fills[i];
    if (s.left !== "gap") filler(s.from, f.lead);
    let at = s.from + f.lead;
    for (const w of f.widths) {
      upper("wall", at, w, `W${w}${Math.round(h)}`, w >= 24 ? 2 : 1);
      at += w;
    }
    if (s.right !== "gap") filler(at, f.trail);
  });
  for (const b of blocks) b.add?.();
  run.pieces.sort((a, b) => (a.elevation < 1 ? 0 : 1) - (b.elevation < 1 ? 0 : 1) || a.x - b.x);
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

/** What a walkway is measured to: counter edges (they hang over finished ends) and the faces of floor pieces (a fridge stands 30 in out). */
export function faceRects(run: Run): Rect[] {
  const out: Rect[] = [];
  const c = run.counter;
  if (c && c.to > c.from) {
    const z1 = run.island ? BASE_DEPTH + ISLAND_FRONT : c.depth;
    const z0 = run.island ? z1 - c.depth : 0;
    const over = (end: "start" | "end", near: boolean) => (near && run.finishedEnds.includes(end) ? END_OVERHANG : 0);
    out.push(runRect(run, c.from - over("start", c.from <= 0.01), c.to + over("end", c.to >= run.length - 0.01), z0, z1));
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

/** Free floor an island needs behind it, up to the wall across. */
const behindIsland = (isl: TopSpec) => (isl.seats ? AISLE : ISLAND_BACK);

/**
 * Put the island in front of the main run with at least 42 in from its top to every
 * counter edge and appliance face, as close to the middle of the main run as it can, and
 * with room behind it when the customer measured the wall across.
 * Too long: it gets 6 in shorter at a time (down to 36 in), or it is left out.
 */
function placeIsland(g: KGeo, runs: Run[]): IslandFit {
  const asked = Math.round(g.island!.length);
  const spot = islandSpot(g, runs.flatMap(faceRects));
  if (!spot) return { asked, got: 0 };
  const { L } = spot;
  const run = newRun(`r${runs.length}`, runs.length, L, [round2(spot.x0 + L), round2(spot.y0 + BASE_DEPTH + ISLAND_FRONT)], 180, true);
  fillBase(run, 0, L, { equal: true });
  // Island tops: depth is the whole top; 1 in overhangs the cabinet side, the rest (seating) overhangs behind.
  run.counter = { from: 0, to: L, depth: g.island!.depth };
  if (g.island!.seats) run.seats = true;
  run.finishedEnds = ["start", "end"];
  return { run, asked, got: L };
}

/** The longest island up to the one asked for that clears these floor pieces by 42 in, and where its top goes. */
function islandSpot(g: KGeo, obs: Rect[]): { L: number; x0: number; y0: number } | undefined {
  const isl = g.island!;
  const asked = Math.round(isl.length);
  const D = isl.depth;
  const [fa, fb] = islandFrontage(g);
  const ideal = (fa + fb) / 2;
  const y0min = COUNTER_DEPTH + AISLE;
  const y0max = Math.min(y0min + 12, g.across !== undefined ? g.across - behindIsland(isl) - D : Infinity);
  for (let L = asked; L >= Math.min(asked, ISLAND_MIN) - 1e-6; L -= 6) {
    let best: { x0: number; y0: number; cost: number } | undefined;
    for (let y0 = y0min; y0 <= y0max + 1e-6; y0 += 1.5) {
      // the island's middle stays in front of the main run
      let allowed: Array<[number, number]> = [[fa - L / 2, fb - L / 2]];
      if (allowed[0][1] < allowed[0][0]) break;
      for (const o of obs) {
        const dy = Math.max(0, o.y0 - (y0 + D), y0 - o.y1);
        if (dy >= AISLE) continue;
        const need = Math.sqrt(AISLE * AISLE - dy * dy);
        allowed = cut(allowed, o.x0 - need - L - END_OVERHANG, o.x1 + need + END_OVERHANG);
        if (!allowed.length) break;
      }
      const target = ideal - L / 2;
      for (const [a, b] of allowed) {
        const x0 = Math.min(b, Math.max(a, target));
        const cost = Math.abs(x0 - target) + (y0 - y0min) * 3;
        if (!best || cost < best.cost - 1e-9) best = { x0, y0, cost };
      }
    }
    if (best) return { L, x0: best.x0, y0: best.y0 };
  }
  return undefined;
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

/** Free floor in front of the main run (or behind its island), up to the wall across, when it was measured. */
function acrossGap(g: KGeo, runs: Run[]): number | undefined {
  if (g.across === undefined || g.shape === "galley") return undefined;
  const island = runs.find((r) => r.island && !r.peninsula);
  const faces = faceRects(island || runs[g.main]).map((q) => q.y1);
  return faces.length ? g.across - Math.max(...faces) : undefined;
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

/** Standing room beside an open dishwasher, up to the counter of the next wall. Infinity where there is no corner. */
function dwStand(g: KGeo, run: Run, p: Piece): number {
  const r = g.runs.findIndex((q) => q.id === run.id);
  const lo = g.cornerLo[r] ? p.x - COUNTER_DEPTH : Infinity;
  const hi = g.cornerHi[r] ? run.length - p.x - p.width - COUNTER_DEPTH : Infinity;
  return Math.min(lo, hi);
}

function nkbaChecks(g: KGeo, layout: AreaLayout, plan: KitchenPlan, island: IslandFit | undefined, spot: WindowSpot | undefined): NkbaCheck[] {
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
      why: ok ? undefined : sink ? "There was no room for a dishwasher beside the sink." : "There was no sink to put the dishwasher next to.",
    });
    const stand = dw ? dwStand(g, dw.run, dw.p) : Infinity;
    if (stand < DW_STAND - 0.01) checks.push({ id: "dw-stand", ok: false, text: "Room to stand at the open dishwasher", why: `There is ${Math.max(0, Math.round(stand))} in between its open door and the next counter; ${DW_STAND} in is better.` });
  }
  if (app.range) {
    if (!range) checks.push({ id: "range", ok: false, text: "Room for the stove", why: "No wall had enough space for the stove." });
    else {
      const [l, r] = landing(range.run, range.p);
      const ok = Math.max(l, r) >= 15 - 0.01 && Math.min(l, r) >= 12 - 0.01;
      checks.push({ id: "range-landing", ok, text: "Counter space on both sides of the stove", why: ok ? undefined : `There is ${Math.round(l)} in and ${Math.round(r)} in; 15 in and 12 in is the guideline.` });
    }
  }
  if (app.fridge) {
    if (!fridge) checks.push({ id: "fridge", ok: false, text: "Room for the fridge", why: "There was no end of the cabinets long enough for the fridge." });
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
      text: "Sink, stove and fridge are a comfortable walk apart",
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
    // without the room depth nobody knows what is behind it: say nothing
    if (!ok || g.across !== undefined) checks.push({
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
  if (noPeninsula(g)) {
    checks.push({ id: "peninsula", ok: false, text: "Room for the peninsula", why: "The wall the peninsula starts from is too short, so we left it out." });
  }
  const facing = tightestWalkway(g, layout.runs);
  const behind = acrossGap(g, layout.runs);
  const gaps = [facing, behind].filter((v): v is number => v !== undefined);
  const gap = gaps.length ? Math.min(...gaps) : undefined;
  if (gap !== undefined) {
    const inches = Math.max(0, Math.floor(gap + 0.01));
    const needBehind = g.island && island?.run ? behindIsland(g.island) : AISLE;
    const ok = (facing ?? Infinity) >= AISLE - 0.01 && (behind ?? Infinity) >= needBehind - 0.01;
    // the floor between two facing walls, or around an island, is only known when the room was measured
    const known = g.across !== undefined || (g.shape !== "galley" && !island?.run);
    if (!ok || known) checks.push({ id: "aisle", ok, text: `Walkways are ${ok ? inches : AISLE} in or wider`, why: ok ? undefined : `The tightest walkway is ${inches} in; ${AISLE} in is comfortable.`, value: round2(gap) });
  }
  const fit = fitCheck(layout.runs, gap, FIT_MIN);
  if (fit) checks.push(fit);
  const legs = g.across === undefined || g.shape === "one-wall" || g.shape === "galley" ? [] : g.runs.filter((_, r) => r < g.nWall && r !== g.main);
  const leg = Math.max(0, ...legs.map((r) => r.length));
  if (leg > (g.across ?? 0) + 1) checks.push({ id: "depth", ok: false, text: "The cabinets fit the depth of the room", why: `The side wall has ${lengthWords(leg)} of cabinets, but the room is ${lengthWords(g.across!)} deep. Please check the sizes.` });
  const c = plan.compact;
  if (c && (c.dw || c.range || c.fridge)) {
    const parts = [c.dw ? `an ${c.dw} in dishwasher` : "", c.range ? `a ${c.range} in stove` : "", c.fridge ? `a ${c.fridge} in fridge` : ""].filter(Boolean);
    const words = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0];
    checks.push({ id: "compact", ok: true, text: layout.leftOut ? `Smaller appliances: ${words}` : `Room for everything with ${words}` });
  }
  if (g.window) {
    const ok = !!spot && !spot.hit && spot.off !== undefined && spot.off <= 1.5;
    if (ok || app.sink || !spot || spot.hit)
      checks.push({
        id: "window",
        ok,
        text: "Sink under the middle of the window",
        why: ok ? undefined : !spot ? "There is no room for the window beside the tall cabinets." : spot.hit ? "The stove ended up in front of the window." : spot.off === undefined ? "The sink did not fit on the wall with the window." : "The sink could not go right under the middle of the window.",
      });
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
  if (app.hood && range) checks.push({ id: "hood", ok: true, text: "Hood 30 in above the stove" });
  if (k.uppers && layout.ceiling > TALL_CEILING) checks.push({ id: "ceiling", ok: true, text: "We will show you options up to the ceiling.", value: round2(layout.ceiling - g.top) });
  return checks;
}

/**
 * Does the island in this kitchen fit, and if not, what is in the way and the biggest one that
 * does fit. Undefined without an island.
 */
export function islandAdvice(k: KitchenSpec): IslandAdvice | undefined {
  const fits = (spec: KitchenSpec) => {
    const l = layKitchen({ id: "island", kind: "kitchen", name: "" }, spec);
    const run = l.runs.find((r) => r.island && !r.peninsula);
    return { ok: !l.checks.some((c) => c.id === "island" && !c.ok), length: run?.length || 0 };
  };
  const asked = topSpec(k.island, 24);
  if (!asked) return undefined;
  if (usesDrawn(k)) return { ok: true }; // it stands where the plan has it
  const first = fits(k);
  if (first.ok) return { ok: true };
  const galley = k.shape === "galley";
  const reason = galley ? (k.across ? "across" : "facing") : k.across && fits({ ...k, across: undefined }).ok ? "across" : "sides";
  // the size asked for, shorter; then shallower ones without seats
  const tries = [asked, ...[30, 25].filter((d) => d < asked.depth).map((depth) => ({ ...asked, depth, seats: false }))];
  for (const t of tries) {
    for (let length = t === asked ? first.length : asked.length; length >= ISLAND_MIN; ) {
      const got = fits({ ...k, island: { ...t, length } });
      if (got.ok) return { ok: false, reason, fits: { length, depth: t.depth, seats: t.seats } };
      length = Math.min(got.length, length - 6);
    }
  }
  return { ok: false, reason };
}

/** One change to a kitchen that removes planning misses. Only ever a suggestion: nothing is changed until the customer taps it. */
export interface KitchenFix {
  id: "fridge" | "range" | "dishwasher";
  /** Words for the button: "Use a 30 in fridge". */
  button: string;
  /** The kitchen with that one change. */
  kitchen: KitchenSpec;
  /** How many planning misses go away, and how many stay. */
  removes: number;
  left: number;
}

/** Up to this much cabinet run (inches, each corner once) a 24 in stove, a 24 in fridge or no dishwasher is a fair trade. */
const SMALL_RUN = 168;

/**
 * The change a designer says first when a kitchen is tight: a smaller fridge, a smaller stove, no
 * dishwasher. The one that removes the most planning misses and adds none; on a tie the one that
 * takes the least away. Undefined when nothing is wrong or nothing helps.
 */
export function suggestFix(area: Area): KitchenFix | undefined {
  const k = area.kitchen;
  if (area.kind !== "kitchen" || !k) return undefined;
  const missing = (spec: KitchenSpec) => layoutArea({ ...area, kitchen: spec }).checks.filter((c) => !c.ok).map((c) => c.id);
  const was = missing(k);
  if (!was.length) return undefined;
  const app = k.appliances || ({} as KitchenSpec["appliances"]);
  const walls = (k.walls || []).slice(0, k.shape === "one-wall" ? 1 : k.shape === "U" ? 3 : 2);
  const small = walls.reduce((t, w) => t + w, 0) - 24 * (k.shape === "L" ? 1 : k.shape === "U" ? 2 : 0) <= SMALL_RUN;
  const fridge = app.fridge ? snapWidth(app.fridgeWidth, FRIDGE_WIDTHS, 36) : 0;
  const range = app.range ? snapWidth(app.rangeWidth, RANGE_WIDTHS, 30) : 0;
  const tries: Array<Pick<KitchenFix, "id" | "button"> & { change: Partial<KitchenSpec["appliances"]> }> = [];
  for (const w of [36, 30]) if (fridge > w) tries.push({ id: "fridge", button: `Use a ${w} in fridge`, change: { fridgeWidth: w } });
  if (range > 30) tries.push({ id: "range", button: "Use a 30 in stove", change: { rangeWidth: 30 } });
  if (small) {
    if (range > 24) tries.push({ id: "range", button: "Use a 24 in stove", change: { rangeWidth: 24 } });
    if (fridge > 24) tries.push({ id: "fridge", button: "Use a 24 in fridge", change: { fridgeWidth: 24 } });
    if (app.dishwasher) tries.push({ id: "dishwasher", button: "Leave out the dishwasher", change: { dishwasher: false } });
  }
  let best: KitchenFix | undefined;
  for (const { id, button, change } of tries) {
    const kitchen: KitchenSpec = { ...k, appliances: { ...app, ...change } };
    const now = missing(kitchen);
    if (now.some((m) => !was.includes(m))) continue;
    const removes = was.length - now.length;
    // giving up the dishwasher only so that nobody asks where it is helps nobody
    if (id === "dishwasher" && !was.some((m) => m !== "dw" && !now.includes(m))) continue;
    if (removes > (best?.removes ?? 0)) best = { id, button, kitchen, removes, left: now.length };
  }
  return best;
}

// ---------------------------------------------------------------- other areas

function layVanity(area: Area, v: VanitySpec): AreaLayout {
  const W = Math.max(12, v.width || 30);
  const D = Math.max(12, v.depth || 21);
  const floating = v.mount === "floating";
  const h = v.height || (floating ? 20 : BASE_HEIGHT);
  const elevation = floating ? COUNTER_HEIGHT - 1.5 - h : 0;
  const run = newRun("r0", 0, W, [0, 0], 0);
  const two = v.sinks === 2 && W >= TWO_SINKS;
  const bays = vanityBays(W, two);
  let x = 0;
  run.sinks = [];
  for (const b of bays) {
    add(run, {
      kind: "vanity",
      x: round2(x),
      width: b.w,
      height: h,
      depth: D,
      elevation,
      // a sink bay keeps doors under the sink, with a fixed front over them where the bowl hangs
      // (wall hung: two drawers around the pipes), a bay beside it is drawers
      doors: floating || !b.sink ? 0 : b.w >= 24 ? 2 : 1,
      drawers: floating ? 2 : b.sink ? 0 : 3,
      label: `V${Math.round(b.w)}${floating ? "F" : ""}`,
      ...(b.sink && !floating ? { fixedFront: true } : {}),
    });
    if (b.sink) run.sinks.push(round2(x + b.w / 2));
    x += b.w;
  }
  run.counter = { from: 0, to: W, depth: D + 0.5 };
  run.finishedEnds = floating ? ["start", "end"] : [];
  const layout: AreaLayout = { areaId: area.id, kind: "vanity", runs: [run], ceiling: 96, bounds: { w: W, d: D }, checks: [], variant: v.mount };
  if (v.sinks === 2 && !two) {
    layout.leftOut = ["sink"];
    layout.checks.push({ id: "vanity-sinks", ok: false, text: "Room for two sinks", why: `Two sinks need a vanity ${lengthWords(TWO_SINKS)} wide or more, so we drew one.` });
  }
  return layout;
}

/** Vanity cabinets, left to right, each sink in the middle of its own cabinet and drawers beside it. */
function vanityBays(W: number, two: boolean): Array<{ w: number; sink?: boolean }> {
  const side = (w: number) => {
    const n = Math.ceil(w / 36 - 1e-9);
    return Array.from({ length: n }, (_, i) => ({ w: i < n - 1 ? round2(w / n) : round2(w - round2(w / n) * (n - 1)) }));
  };
  if (two) {
    if (W < 72) return [{ w: round2(W / 2), sink: true }, { w: round2(W - round2(W / 2)), sink: true }];
    const sink = W >= 96 ? 36 : 30;
    return [{ w: sink, sink: true }, ...side(round2(W - sink * 2)), { w: sink, sink: true }];
  }
  if (W < 45) return [{ w: W, sink: true }];
  // drawers of 12 in or more on both sides of the sink
  const sink = W < 48 ? W - 24 : Math.min(36, Math.max(24, 3 * Math.round(W / 6)));
  const each = round2((W - sink) / 2);
  return [...side(each), { w: round2(W - each * 2), sink: true }, ...side(each)];
}

/** Depth of the units on a walk-in closet's walls, inches. */
const WALKIN_DEPTH = 22;
/**
 * A closet corner belongs to one wall: its first section runs into the corner, open, and at least
 * this much of it stays free beside the other wall's units to reach in. The other wall starts after
 * that wall's depth, so no door and no drawer ever sits behind another unit.
 */
const CLOSET_REACH = 12;
/** Open sections narrower than this hold shelves. */
const CLOSET_NARROW = 18;
/** Narrowest drawer section (a drawer section gets narrower only to keep half the closet hanging). */
const CLOSET_DRAWER_MIN = 18;
/** A longer rod sags: the section is split in two. */
const CLOSET_ROD_MAX = 36;
/** Double hanging needs two rods about 40 in apart. */
const DOUBLE_HANG_MIN = 78;

interface CSlot {
  run: Run;
  x: number;
  w: number;
  /** Runs into a corner behind the other wall's units: always open, never doors or drawers. */
  corner: boolean;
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
 * The sections of one closet run, up to 36 in each. A corner end is one open section: the other
 * wall's depth and 12 in or a little more to reach in. What is left over goes to the corners first,
 * then it is a small filler (`side`: the end where the other wall's units stand).
 */
function closetSlots(run: Run, from: number, to: number, corner: { lo?: boolean; hi?: boolean; side?: "lo" | "hi" }, main: boolean): { run: Run; slots: CSlot[]; filler?: { x: number; w: number } } {
  const len = round2(to - from);
  if (len < 9) return { run, slots: [] };
  const corners = (corner.lo ? 1 : 0) + (corner.hi ? 1 : 0);
  let cw = WALKIN_DEPTH + CLOSET_REACH;
  let mid = len - cw * corners;
  let widths: number[] = [];
  let rest = 0;
  if (!corners) {
    // beside a corner a 3 in filler is fine: 38 in is one 36 in section, not two of 18
    const wide = evenSplit(len, Math.max(1, Math.floor(len / 36)), 36);
    const f = corner.side && len >= 36 && wide.rest <= 3 ? { widths: wide.widths, filler: wide.rest } : fillWidths(len, 36);
    widths = f.widths;
    rest = f.filler;
  } else if (mid < 9) {
    // no room for a section beside them: the corners take it, a rod's length each
    cw = Math.min(CLOSET_ROD_MAX, len / corners);
    rest = round2(len - cw * corners);
  } else {
    const spare = corners * (CLOSET_ROD_MAX - cw);
    const n = Math.max(1, Math.ceil(mid / 36 - 1e-9));
    const fewer = evenSplit(mid, Math.max(1, n - 1), 36);
    const sp = fewer.rest <= spare + 1e-9 ? fewer : evenSplit(mid, n, 36);
    widths = sp.widths;
    const take = Math.min(sp.rest, spare);
    cw += take / corners;
    mid -= take;
    rest = round2(sp.rest - take);
    if (rest < 1 && widths[widths.length - 1] + rest <= 36) {
      widths[widths.length - 1] = round2(widths[widths.length - 1] + rest);
      rest = 0;
    }
  }
  const slots: CSlot[] = [];
  // the filler stands on the side of the corner, else at the end
  const first = corner.side === "lo" ? rest : 0;
  let x = from + first;
  const openFrom = x + (corner.lo ? cw : 0);
  const openTo = openFrom + widths.reduce((t, w) => t + w, 0);
  const push = (w: number, c: boolean) => {
    slots.push({ run, x: round2(x), w: round2(w), corner: c, main, off: c ? 0 : Math.abs(x + w / 2 - (openFrom + openTo) / 2) });
    x += w;
  };
  if (corner.lo) push(cw, true);
  for (const w of widths) push(w, false);
  const filler = rest >= 0.5 ? { x: round2(first ? from : x), w: round2(rest) } : undefined;
  x += rest;
  if (corner.hi) push(cw, true);
  return { run, slots, filler };
}

/**
 * What each closet section holds, over the whole closet: at least half the length hangs (long hang
 * and double hang), and one section has drawers (on the main wall, near its middle, narrowed to
 * 18 in if that is what keeps half the closet hanging). The corners hold shelves; in a small closet
 * they hang, so the drawers still find a place.
 */
function assignCloset(slots: CSlot[], height: number) {
  const total = slots.reduce((t, s) => t + s.w, 0);
  const open = slots.filter((s) => !s.corner && s.w >= CLOSET_NARROW);
  for (const s of slots) s.kind = open.includes(s) ? "closet-hang" : "closet-shelves";
  const hangLen = () => slots.reduce((t, s) => t + (s.kind === "closet-hang" ? s.w : 0), 0);
  const half = total / 2 - 0.01;
  // corners that can hang, the widest first
  const corners = slots.filter((s) => s.corner && s.w <= CLOSET_ROD_MAX + 0.01).sort((a, b) => b.w - a.w);
  const hangCorner = () => {
    const c = corners.shift();
    if (c) c.kind = "closet-hang";
    return !!c;
  };
  while (hangLen() < half && hangCorner());
  if (!hangLen()) {
    // no section hangs at all: the widest one does
    const widest = [...slots].sort((a, b) => b.w - a.w)[0];
    if (widest && widest.w >= CLOSET_NARROW) widest.kind = "closet-hang";
  }
  if (open.length >= 2 || (open.length && hangLen() > open[0].w)) {
    // main wall first, nearest its middle; on a tie the later one, so a two-section closet reads hanging, then drawers
    const order = [...open].sort((a, b) => (a.main === b.main ? 0 : a.main ? -1 : 1) || a.off - b.off || a.run.index - b.run.index || b.x - a.x);
    const nextTo = (s: CSlot) => open.find((t) => t !== s && t.run === s.run && (Math.abs(t.x - (s.x + s.w)) < 0.01 || Math.abs(t.x + t.w - s.x) < 0.01));
    const roomy = () => order.find((s) => hangLen() - s.w >= half);
    /** Narrower drawers, and the hanging beside them wider: how much has to move, if that is enough. */
    const shiftOf = (s: CSlot) => {
      if (!nextTo(s) || s.w <= CLOSET_DRAWER_MIN + 0.01) return 0;
      const shift = Math.ceil((half - (hangLen() - s.w) - 1e-6) / 3) * 3;
      return s.w - shift >= CLOSET_DRAWER_MIN - 0.01 ? shift : 0;
    };
    let pick = roomy();
    let shift = 0;
    while (!pick) {
      pick = order.find((s) => shiftOf(s) > 0);
      if (pick) shift = shiftOf(pick);
      else if (hangCorner()) pick = roomy();
      else break;
    }
    if (pick && shift) {
      const n = nextTo(pick)!;
      if (n.x > pick.x) n.x = round2(n.x - shift);
      else pick.x = round2(pick.x + shift);
      pick.w = round2(pick.w - shift);
      n.w = round2(n.w + shift);
    }
    if (pick) pick.kind = "closet-drawers";
  }
  // no rod over 36 in: a longer section gets a divider in its middle
  for (const s of slots.filter((t) => t.kind === "closet-hang" && t.w > CLOSET_ROD_MAX + 0.01)) {
    const w = round2(s.w / 2);
    slots.push({ ...s, x: round2(s.x + w), w: round2(s.w - w) });
    s.w = w;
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
  const D = c.type === "walk-in" ? WALKIN_DEPTH : 24;
  const runs: Run[] = [];
  const parts: Array<ReturnType<typeof closetSlots>> = [];
  if (walls.length <= 1 || c.type === "reach-in") {
    const r = newRun("r0", 0, walls[0] || 72, [0, 0], 0);
    parts.push(closetSlots(r, 0, r.length, {}, true));
    runs.push(r);
  } else if (walls.length === 2) {
    // L: the first wall holds the corner; when it is too short to reach past the other one's units, the other wall does
    const top = newRun("r0", 0, walls[0], [0, 0], 0);
    const left = newRun("r1", 1, walls[1], [0, walls[1]], 270);
    const swap = top.length < D + CLOSET_REACH && left.length > top.length;
    if (swap) parts.push(closetSlots(top, D, top.length, { side: "lo" }, false), closetSlots(left, 0, left.length, { hi: true }, true));
    else parts.push(closetSlots(top, 0, top.length, { lo: true }, true), closetSlots(left, 0, left.length - D, { side: "hi" }, false));
    runs.push(top, left);
  } else {
    const left = newRun("r0", 0, walls[0], [0, walls[0]], 270);
    const top = newRun("r1", 1, walls[1], [0, 0], 0);
    const right = newRun("r2", 2, walls[2], [walls[1], 0], 90);
    parts.push(closetSlots(left, 0, left.length - D, { side: "hi" }, false), closetSlots(top, 0, top.length, { lo: true, hi: true }, true), closetSlots(right, D, right.length, { side: "lo" }, false));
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
      doors: c.doors && !s.corner ? (s.w >= 24 ? 2 : 1) : 0,
      drawers: kind === "closet-drawers" ? 4 : 0,
      label: `CL${kind === "closet-hang" ? "H" : kind === "closet-drawers" ? "D" : "S"}${Math.round(s.w)}`,
      ...(s.hang ? { hang: s.hang } : {}),
      ...closetInside(kind, s.hang, H),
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

/** Underside of the shelves that divide `from` to `to` in openings of about `pitch`, inches above the piece's bottom. */
function shelvesIn(from: number, to: number, pitch: number, least = 1): number[] {
  const rows = Math.max(least, Math.round((to - from) / pitch));
  return Array.from({ length: rows - 1 }, (_, i) => round2(from + ((to - from) * (i + 1)) / rows));
}
/** Thickness of a shelf, a top or a side panel. */
const BOARD = 0.75;
/** Closet sections stand on a 3 in toe kick; four drawers of 8 1/2 in end here. */
const CLOSET_TOE = 3;
const CLOSET_DRAWERS_TOP = CLOSET_TOE + 4 * 8.5;

/** What is inside a closet section of this height: rods about 40 and 80 in up (two) or 66 in (one), and every shelf. */
function closetInside(kind: PieceKind, hang: CSlot["hang"], H: number): Pick<Piece, "rods" | "shelves"> {
  const top = H - BOARD;
  if (kind === "closet-shelves") return { shelves: shelvesIn(CLOSET_TOE, top, 12, 3) };
  if (kind === "closet-drawers") return { shelves: top - CLOSET_DRAWERS_TOP < 9 ? [CLOSET_DRAWERS_TOP] : [CLOSET_DRAWERS_TOP, ...shelvesIn(CLOSET_DRAWERS_TOP, top, 13)] };
  const rod = Math.min(hang === "double" ? 80 : 66, H - 4);
  // a shelf over the hangers, where something still fits on it
  const over = rod + 2.5;
  return { rods: hang === "double" ? [rod, rod / 2] : [rod], shelves: top - over - BOARD < 8 ? [] : [over, ...shelvesIn(over, top, 14)] };
}

/** Inches of a closet wall covered at each end by the units of the walls beside it (facing the wall: lo is the left end). */
export function closetSide(layout: AreaLayout, run: Run): { lo: number; hi: number } {
  const at = (s: number, end: "start" | "end") => {
    const [x, y] = runPoint(run, s, 0);
    for (const r of layout.runs) {
      if (r === run || !r.pieces.length) continue;
      const [cx, cy] = runPoint(r, end === "start" ? r.length : 0, 0);
      if (Math.abs(cx - x) > 0.5 || Math.abs(cy - y) > 0.5) continue;
      // it has to come up to this wall's units, not hold the corner itself
      const near = Math.min(...r.pieces.map((p) => (end === "start" ? r.length - p.x - p.width : p.x)));
      if (near > 1) return Math.max(...r.pieces.map((p) => p.depth));
    }
    return 0;
  };
  if (layout.kind !== "closet" || !run.pieces.length) return { lo: 0, hi: 0 };
  return { lo: at(0, "start"), hi: at(run.length, "end") };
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

/**
 * The height a built-in is really made at, floor to top: a desk is always 30 in, a bench is a seat
 * (older drafts carry the 90 in of the other built-ins), the rest as asked.
 */
export function builtinHeight(b: Pick<BuiltinSpec, "type" | "height">): number {
  const h = Number(b.height) || 0;
  if (b.type === "desk") return DESK_HEIGHT;
  if (b.type === "bench") return h > 0 && h <= 30 ? h : 18;
  return h > 0 ? Math.max(b.type === "pantry" ? 30 : builtinLower(b.type) + 12, h) : 90;
}
const DESK_HEIGHT = 30;
/** The closed lower part under the open shelves (a mudroom bench is lower). */
const builtinLower = (type: BuiltinSpec["type"]) => (type === "mudroom" ? 18 : 30);

/** `L` in equal pieces of `max` or less. */
function equalWidths(L: number, max: number): number[] {
  const n = Math.max(1, Math.ceil(L / max - 1e-9));
  const w = round2(L / n);
  return Array.from({ length: n }, (_, i) => (i < n - 1 ? w : round2(L - w * (n - 1))));
}

/** Usual screens, large to small: inches across, and outside width and height. */
const SCREENS: Array<[number, number, number]> = [[75, 65.5, 37], [65, 57, 32.5], [55, 48.5, 28], [50, 44, 25.5], [43, 38, 22], [32, 28.5, 17], [24, 21.5, 13]];
/** The narrowest wall that has shelves beside the TV: a place for a 55 in screen and 12 in on both sides. */
const MEDIA_SIDES = 78;

/** A media wall: the TV's place in the middle, 54 in or wider, and the same shelves on both sides. A short wall is all TV. */
function mediaParts(L: number): { side: number[]; center: number } {
  if (L < MEDIA_SIDES) return { side: [], center: L };
  const center = Math.min(78, Math.max(54, 6 * Math.round((L * 0.6) / 6)));
  return { side: equalWidths(round2((L - center) / 2), 36), center };
}

/** The open bay for the TV: the screen that fits, and a shelf over it in line with the shelves beside it. */
function tvBay(w: number, h: number, shelves: number[]): Pick<Piece, "tv" | "shelves" | "dividers"> {
  const fit = SCREENS.find(([, sw, sh]) => sw <= w - 3 && sh <= h - 6);
  if (!fit) return { shelves: [] };
  const [inches, sw, sh] = fit;
  const over = shelves.filter((z) => z >= sh + 6);
  const room = over.length ? over[0] : h - BOARD;
  const bays = equalWidths(w, 36);
  return {
    tv: { inches, w: sw, h: sh, z: round2(Math.min(8, (room - sh) / 2)) },
    shelves: over,
    ...(over.length && bays.length > 1 ? { dividers: bays.slice(1).map((_, i) => round2(bays[0] * (i + 1))) } : {}),
  };
}

/** A mudroom's shelves start here: a coat hangs under them and a person sits. Inches above the floor. */
const COAT_TOP = 66;
/** Coat hooks, inches above the floor. */
const COAT_HOOK = 60;

/** What is over a mudroom bench: an open back with hooks, then one or two shelves. Heights from the seat. */
function mudroomOver(w: number, seat: number, H: number): Pick<Piece, "hooks" | "shelves"> {
  const over = H - COAT_TOP;
  const shelf = COAT_TOP - seat;
  return {
    ...(H >= 48 ? { hooks: { at: Math.min(COAT_HOOK, H - 6) - seat, count: Math.max(2, Math.round(w / 9)) } } : {}),
    shelves: over < 11 ? [] : [shelf, ...(over >= 20 ? [round2(shelf + (over - BOARD) / 2)] : [])],
  };
}

/** Knee room a desk always keeps open. */
const DESK_KNEE = 24;

/** Desk parts, left to right: drawer stacks at the ends, an open place to sit between them (24 in or more). */
function deskParts(L: number): Array<{ w: number; drawers?: boolean }> {
  if (L < 15 + DESK_KNEE + 3) return [{ w: L }];
  if (L < 66) {
    const stack = L < 45 ? 15 : 18;
    return [{ w: stack, drawers: true }, { w: round2(L - stack) }];
  }
  if (L <= 72) return [{ w: 18, drawers: true }, { w: round2(L - 36) }, { w: 18, drawers: true }];
  const widths = equalWidths(L, 36);
  return widths.map((w, i) => ({ w, drawers: i === 0 || i === widths.length - 1 }));
}

/** A single door hinges on the side away from the middle of its wall, so its handle is the near one. */
export function hingeSide(run: Pick<Run, "length">, p: Pick<Piece, "x" | "width">): "left" | "right" {
  return p.x + p.width / 2 < run.length / 2 ? "left" : "right";
}

/** Left edge of every 3/4 in side panel under a desk's top: where a knee bay ends the desk or meets another knee bay. */
export function deskLegs(run: Run): number[] {
  const bays = run.pieces.filter((p) => p.elevation < 1).sort((a, b) => a.x - b.x);
  const open = (i: number) => bays[i]?.kind === "desk";
  const out: number[] = [];
  for (let i = 0; i <= bays.length; i++) {
    if (!open(i - 1) && !open(i)) continue;
    if (i === 0) out.push(bays[0].x);
    else if (i === bays.length) out.push(bays[i - 1].x + bays[i - 1].width - 0.75);
    else if (open(i - 1) && open(i)) out.push(bays[i].x - 0.375);
  }
  return out.map(round2);
}

function layBuiltin(area: Area, b: BuiltinSpec): AreaLayout {
  const L = Math.max(12, b.length || 96);
  const run = newRun("r0", 0, L, [0, 0], 0);
  const type = b.type || "bookcase";
  const H = builtinHeight({ type, height: b.height });
  let x = 0;
  const put = (w: number, p: Omit<Piece, "id" | "x" | "width" | "elevation">, over?: Omit<Piece, "id" | "x" | "width">) => {
    add(run, { ...p, x: round2(x), width: w, elevation: 0 });
    if (over) add(run, { ...over, x: round2(x), width: w });
    x += w;
  };
  if (type === "bench") {
    for (const w of equalWidths(L, 36)) put(w, { kind: "bench", height: H, depth: b.depth || 18, doors: 0, drawers: 1, label: `BN${Math.round(w)}` });
  } else if (type === "desk") {
    for (const { w, drawers } of deskParts(L)) put(w, { kind: drawers ? "drawer-base" : "desk", height: H - 0.75, depth: b.depth || 24, doors: 0, drawers: drawers ? 3 : 1, label: `${drawers ? "DD" : "DK"}${Math.round(w)}` });
  } else if (type === "pantry") {
    for (const w of equalWidths(L, 30)) put(w, { kind: "tall", height: H, depth: b.depth || 24, doors: H > 84 ? 4 : 2, drawers: 0, label: `TP${Math.round(w)}` });
  } else {
    // bookcase, media, mudroom: lower cabinets with doors (a mudroom: a bench), open above
    const lower = builtinLower(type);
    const mud = type === "mudroom";
    const up = H - lower;
    const shelves = shelvesIn(0, up - BOARD, 13);
    const under = (w: number): Omit<Piece, "id" | "x" | "width" | "elevation"> => ({ kind: mud ? "bench" : "base", height: lower, depth: b.depth || 16, doors: mud ? 0 : w >= 24 ? 2 : 1, drawers: mud ? 1 : 0, label: `${mud ? "BN" : "LB"}${Math.round(w)}` });
    const over = (w: number): Omit<Piece, "id" | "x" | "width"> => ({ kind: "bookcase", height: up, depth: Math.min(12, b.depth || 12), elevation: lower, doors: 0, drawers: 0, label: `BK${Math.round(w)}`, ...(mud ? mudroomOver(w, lower, H) : { shelves }) });
    if (type === "media") {
      const { side, center } = mediaParts(L);
      for (const w of side) put(w, under(w), over(w));
      add(run, { ...over(center), ...tvBay(center, up, shelves), x: round2(x), width: center, label: `TV${Math.round(center)}` });
      for (const w of equalWidths(center, 36)) put(w, under(w));
      for (const w of side) put(w, under(w), over(w));
    } else for (const w of equalWidths(L, 36)) put(w, under(w), over(w));
  }
  return { areaId: area.id, kind: "builtin", runs: [run], ceiling: Math.max(96, H), bounds: { w: L, d: b.depth || 16 }, checks: [], variant: type };
}

function layBar(area: Area, b: BarSpec): AreaLayout {
  const L = Math.max(36, b.length || 96);
  const runs: Run[] = [];
  // Bar die: free-standing, guests on the far side.
  const front = newRun("r0", 0, L, [L, 84], 180, true);
  fillBase(front, 0, L, { equal: true });
  for (const p of front.pieces) {
    p.height = 40.5;
    p.label = p.label.replace(/^(B|DB)/, "BR");
  }
  // like an island: 1 in over the cabinet side, guests' knee overhang (12 in) behind
  front.counter = { from: 0, to: L, depth: b.seats ? 37 : 27 };
  if (b.seats) front.seats = true;
  front.finishedEnds = ["start", "end"];
  runs.push(front);
  if (b.backBar) {
    const back = newRun("r1", 1, L, [0, 0], 0);
    fillBase(back, 0, L, { equal: true });
    back.counter = { from: 0, to: L, depth: COUNTER_DEPTH };
    // open shelves above the back bar
    let x = 0;
    for (const w of equalWidths(L, 36)) {
      add(back, { kind: "bookcase", x: round2(x), width: w, height: 30, depth: 10, elevation: 52, doors: 0, drawers: 0, label: `SH${Math.round(w)}`, shelves: [2, 16.5] });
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
      // a plan that says what stands where is followed piece by piece (drawn.ts)
      if (usesDrawn(area.kitchen)) return layDrawn(area, area.kitchen!);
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

// The parts of the planner a drawn kitchen is built with too (drawn.ts).
export { boundsOf, buildBase, buildUppers, butts, END_FILL_MAX, fillBase, kitchenGeo, mergeFillers, nkbaChecks, placeIsland, runPoint, setCorners, topSpec, windowSpot };
export type { Corner, IslandFit, KGeo, KitchenPlan, Slot, WindowSpot };
