// Price my plans: quantities for every area (no money in here).
//
// Pure TypeScript (browser and Deno). Sizes come in inches; lines come out in
// feet, sq ft, each and hours. Installation (yes unless ProjectSpec.install is false) is
// one line per area: the feet of wall its cabinets cover. The same lines feed the customer's price (via
// the sell table) and the owner's cost report (via rates.ts on the server).

import { bringsIt } from "./area.ts";
import type { Area, AreaLayout, CabinetCode, DoorStyle, Line, LineKey, Materials, Piece, ProjectSpec, Run } from "./types.ts";
import { BASE_DEPTH, builtinHeight, ISLAND_FRONT, layoutArea, planPoint } from "./layout.ts";
import { hasCounter, resolveMaterials, tierOf } from "./catalog.ts";
import { codeFronts, isCornerBase, isSinkBase } from "./codes.ts";
import { openSides, stoveAt, tops } from "./spans.ts";
import { BACKSPLASH_IN, runSplashArea, splashShown, type SplashKind } from "./splash.ts";

/** Reference heights the per-foot prices are set at. */
export const WALL_REF = 36;
export const TALL_REF = 90;
export const CLOSET_REF = 84;
export const BUILTIN_REF = 90;
/** Wall cabinets 18 in deep or more (over the fridge, appliance garages) take more material and work. */
export const DEEP_WALL_WEIGHT = 1.3;
/**
 * The smallest stone piece is priced as this many sq ft (a 30 in vanity top costs as much to
 * template, cut and set as a bigger one). A piece is one connected top: the legs of an L or U
 * that meet in a corner, and a peninsula joined to its wall run, are one piece.
 */
export const MIN_TOP_SF = 10;
export { BACKSPLASH_IN };
/** Height of the finished back of an island or peninsula, in inches. */
export const ISLAND_BACK_IN = 36;
/** Design hours: the site measure, then per kitchen and per other area. */
export const DESIGN_HOURS = { measure: 4, kitchen: 8, other: 3 } as const;
/**
 * Fluted paneling is only made as painted MDF or real wood veneer slats (flat
 * laminate panels cannot be fluted). Any other finish is priced as veneer slats.
 */
export const FLUTED_TIERS = ["veneer", "paint"] as const;

/** Lines that count as cabinet feet for delivery trips. */
const CABINET_FEET: LineKey[] = ["base-lf", "wall-lf", "tall-lf", "vanity-lf", "closet-lf", "builtin-lf", "bench-lf"];

const BASE_KINDS = new Set<Piece["kind"]>(["base", "drawer-base", "sink-base", "corner-base"]);
const CLOSET_KINDS = new Set<Piece["kind"]>(["closet-hang", "closet-shelves", "closet-drawers"]);

function round2(v: number) {
  return Math.round(v * 100) / 100;
}

/** "about 14 ft" (half feet under 10 ft). */
export function feetWords(inches: number): string {
  const ft = inches / 12;
  if (ft < 10) {
    const half = Math.max(0.5, Math.round(ft * 2) / 2);
    return `about ${half % 1 ? half.toFixed(1) : half.toFixed(0)} ft`;
  }
  return `about ${Math.round(ft)} ft`;
}

function sqftWords(sf: number): string {
  return `${Math.max(1, Math.round(sf))} sq ft`;
}

/** Copies of an area (Area.count): a whole number, 1 when missing or not a number, at most 999. */
export function areaCount(area: Pick<Area, "count">): number {
  const n = Math.round(Number(area.count));
  return n >= 1 ? Math.min(999, n) : 1;
}

interface Ctx {
  area: Area;
  m: Materials;
  tier: string;
  door: DoorStyle;
  lines: Line[];
  /** Copies of the area: every quantity is multiplied by it and the label says "x 8". */
  count: number;
  /** Installation by us (ProjectSpec.install, yes unless false). */
  install: boolean;
  /** Inches of cabinets to install when the lines come from a cabinet list instead of the layout. */
  installIn?: number;
}

function push(c: Ctx, key: LineKey, qty: number, label: string, option?: string, tier?: string) {
  const n = c.count > 1 ? c.count : 1;
  const q = round2(round2(qty) * n);
  if (!(q > 0)) return;
  const words = n > 1 ? `${label}, x ${n}` : label;
  const line: Line = { areaId: c.area.id, key, qty: q, tier: tier ?? c.tier, door: c.door, label: words };
  if (option !== undefined) line.option = option;
  c.lines.push(line);
}

/** Pieces an installer sets: everything but appliances, hoods and the panels the layout adds on run ends. */
function installs(p: Piece) {
  return !p.appliance && p.kind !== "hood" && p.kind !== "end-panel";
}

/** Inches of wall a run's cabinets cover: a base and the wall cabinet over it count once. */
function coveredInches(run: Run): number {
  const spans = run.pieces
    .filter(installs)
    .map((p) => [Math.max(0, p.x), Math.max(0, p.x + p.width)] as [number, number])
    .filter(([a, b]) => b > a)
    .sort((a, b) => a[0] - b[0]);
  let total = 0;
  let from = 0;
  let to = -1;
  for (const [a, b] of spans) {
    if (a > to) {
      if (to >= 0) total += to - from;
      from = a;
      to = b;
    } else to = Math.max(to, b);
  }
  if (to >= 0) total += to - from;
  return total;
}

/** Inches of cabinets to install in an area: every run's covered wall, islands and peninsulas included. */
export function installInches(layout: AreaLayout): number {
  return layout.runs.reduce((s, r) => s + coveredInches(r), 0);
}

function installLine(c: Ctx, inches: number) {
  if (!c.install || !(inches > 0)) return;
  push(c, "install-lf", inches / 12, `Installation, ${feetWords(inches)}`);
}

function hardwareLine(c: Ctx, count: number) {
  if (!(count > 0)) return;
  const label = c.m.hardware === "push" ? `Push to open latches, ${count}` : `Handles and pulls, ${count}`;
  push(c, "hardware-ea", count, label, c.m.hardware);
}

function counterOn(c: Ctx): boolean {
  return hasCounter(c.area.kind) && !!c.m.counter && c.m.counter !== "none" && c.m.counter !== "own";
}

function isFloorFiller(p: Piece) {
  return p.kind === "filler" && p.elevation < 1 && p.height <= 40;
}

function isWallPiece(p: Piece) {
  return p.kind === "wall" || p.kind === "corner-wall" || (p.kind === "filler" && p.elevation >= 30);
}

function isTallPiece(p: Piece) {
  return p.kind === "tall" || (p.kind === "filler" && p.elevation < 1 && p.height >= 60);
}

/** Pieces sitting at each end of a run, on the floor. */
function endPieces(run: Run): { start?: Piece; end?: Piece } {
  const floor = run.pieces.filter((p) => p.elevation < 1);
  if (!floor.length) return {};
  const start = floor.reduce((a, b) => (b.x < a.x ? b : a));
  const end = floor.reduce((a, b) => (b.x + b.width > a.x + a.width ? b : a));
  return { start, end };
}

/** A full-height panel (beside a tall unit or a fridge) is priced as two standard end panels. */
function panelCount(height: number) {
  return height >= 60 ? 2 : 1;
}

/**
 * Finished end panels. Open run ends: one each, two when the end is full height
 * (tall unit or fridge). Peninsulas: only the free end. Panel pieces the layout
 * places itself (fridge side panels, kind "end-panel") count as pieces, and a run
 * end that already has one is not counted twice.
 */
function finishedEnds(layout: AreaLayout): number {
  let n = 0;
  for (const run of layout.runs) {
    for (const p of run.pieces) if (p.kind === "end-panel") n += panelCount(p.height);
    const ends = endPieces(run);
    const open = run.peninsula && !layout.drawn ? (run.pieces.length ? (["end"] as const) : []) : run.finishedEnds;
    for (const e of open) {
      const p = e === "start" ? ends.start : ends.end;
      if (p?.kind === "end-panel") continue;
      // beside a stove only the wall cabinet over it has a side to finish
      if (stoveAt(run, e) && !run.pieces.some((q) => isWallPiece(q) && (e === "start" ? q.x <= 1 : q.x + q.width >= run.length - 1))) continue;
      n += run.peninsula ? 1 : p && (p.kind === "tall" || p.kind === "fridge") ? 2 : 1;
    }
    for (const s of openSides(run)) n += s.piece.kind === "tall" || s.piece.kind === "fridge" ? 2 : 1;
  }
  return n;
}

/** Length of a run's counter in inches, without the range opening (no stone there). */
function counterLength(run: Run): number {
  const c = run.counter;
  if (!c || c.to <= c.from) return 0;
  let len = c.to - c.from;
  for (const p of run.pieces) {
    if (p.kind !== "range") continue;
    const a = Math.max(c.from, p.x);
    const b = Math.min(c.to, p.x + p.width);
    if (b > a) len -= b - a;
  }
  return Math.max(0, len);
}

/** True for a run along a wall (not an island, bar front or peninsula). */
function isWallRun(run: Run) {
  return !run.island && !run.peninsula;
}

interface TopPiece {
  /** Stone top, sq ft. */
  top: number;
  /** Backsplash, sq ft. */
  splash: number;
}

/** A run's countertop as a plan rectangle [x0, y0, x1, y1] (runs are laid at right angles). */
function counterRect(run: Run): [number, number, number, number] | undefined {
  const c = run.counter;
  if (!c || c.to <= c.from) return undefined;
  // wall runs: from the wall out `depth`; islands and peninsulas: 1 in past the cabinets, the rest behind
  const d1 = run.island ? BASE_DEPTH + ISLAND_FRONT : c.depth;
  const d0 = d1 - c.depth;
  const pts = [planPoint(run, c.from, d0), planPoint(run, c.to, d0), planPoint(run, c.from, d1), planPoint(run, c.to, d1)];
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** Two tops are one piece when they overlap or share an edge (not when they only touch at a point). */
function topsJoin(a: [number, number, number, number], b: [number, number, number, number]): boolean {
  const tol = 0.6;
  const ox = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
  const oy = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  return ox > -tol && oy > -tol && Math.max(ox, oy) > 1;
}

/** Square inches two tops have in common. */
function shared(a?: [number, number, number, number], b?: [number, number, number, number]): number {
  if (!a || !b) return 0;
  return Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
}

/**
 * Stone pieces: the top of every run with a counter (range opening left out;
 * where two runs meet in a corner the shared square is counted once, on the run
 * that runs into the corner) plus the stone on the wall behind it (see splash.ts).
 * Runs whose tops meet (the legs of an L or U, a peninsula and its wall run) are
 * one piece, so the small piece minimum applies to the whole connected top.
 */
function topPieces(layout: AreaLayout, opts: { shape?: string; splash?: SplashKind } = {}): TopPiece[] {
  const from = tops(layout);
  const r = from.map((t) => t.run);
  const sq = r.map((run) => counterLength(run) * (run.counter?.depth || 0));
  const reaches = (run: Run | undefined, at: "start" | "end") =>
    !!run?.counter && (at === "start" ? run.counter.from <= 0.5 : run.counter.to >= run.length - 0.5);
  const overlap = (a: Run, b: Run) => a.counter!.depth * b.counter!.depth;
  const rects = r.map(counterRect);
  // a kitchen that follows a plan can have more than one top on a wall: each shared corner square once
  if (layout.drawn) r.forEach((run, i) => r.forEach((q, j) => j < i && isWallRun(run) && isWallRun(q) && (sq[i] -= shared(rects[i], rects[j]))));
  else if (opts.shape === "L" && reaches(r[0], "start") && reaches(r[1], "end")) sq[1] -= overlap(r[0], r[1]);
  if (!layout.drawn && opts.shape === "U") {
    if (reaches(r[0], "end") && reaches(r[1], "start")) sq[0] -= overlap(r[0], r[1]);
    if (reaches(r[1], "end") && reaches(r[2], "start")) sq[2] -= overlap(r[1], r[2]);
  }
  // connected tops: a tiny union-find over the runs with a counter
  const root = r.map((_, i) => i);
  const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i])));
  for (let i = 0; i < r.length; i++) {
    for (let j = i + 1; j < r.length; j++) {
      const a = rects[i];
      const b = rects[j];
      if (a && b && topsJoin(a, b)) root[find(j)] = find(i);
    }
  }
  const groups = new Map<number, TopPiece>();
  r.forEach((run, i) => {
    if (!run.counter || !(sq[i] > 0)) return;
    const splash = opts.splash ? runSplashArea(layout, from[i].of, opts.splash, run.counter) : 0;
    const g = groups.get(find(i)) || { top: 0, splash: 0 };
    g.top += Math.max(0, sq[i]) / 144;
    g.splash += splash;
    groups.set(find(i), g);
  });
  return [...groups.values()];
}

/** One countertop line for an area: every piece (connected top) at least MIN_TOP_SF. */
function counterLine(c: Ctx, pieces: TopPiece[], words: string, splashed = `${BACKSPLASH_IN} in backsplash`) {
  if (!pieces.length) return;
  const real = pieces.reduce((s, p) => s + p.top + p.splash, 0);
  const priced = pieces.reduce((s, p) => s + Math.max(MIN_TOP_SF, p.top + p.splash), 0);
  const splash = pieces.some((p) => p.splash > 0);
  const smalls = pieces.filter((p) => p.top + p.splash < MIN_TOP_SF - 0.005).length;
  const label = `${words}${splash ? ` and ${splashed}` : ""}, ${sqftWords(real)}${smalls ? `, priced as ${smalls > 1 ? "small pieces" : "a small piece"}` : ""}`;
  push(c, "counter-sf", priced, label, "stone");
}

function cutoutLine(c: Ctx, sinks: number) {
  const n = Math.max(0, Math.round(sinks));
  if (!n) return;
  push(c, "sink-cutout-ea", n, n === 1 ? "Sink cutout in the stone" : `Sink cutouts in the stone, ${n}`);
}

function cornerLine(c: Ctx, corners: number) {
  const n = Math.max(0, Math.round(corners));
  if (!n) return;
  push(c, "corner-ea", n, n === 1 ? "Corner cabinet with swing-out shelves" : `Corner cabinets with swing-out shelves, ${n}`);
}

/** Sinks in a layout: sink cabinets plus the sinks marked on vanity and bar tops. */
function layoutSinks(layout: AreaLayout): number {
  let n = 0;
  for (const run of layout.runs) {
    n += run.pieces.filter((p) => p.kind === "sink-base").length;
    n += run.sinks?.length || 0;
  }
  return n;
}

function frontsOf(p: Piece) {
  return p.appliance || p.kind === "filler" || p.kind === "end-panel" || p.kind === "panel" ? 0 : (p.doors || 0) + (p.drawers || 0);
}

/**
 * How much of a peninsula's start sits under a wall run's cabinets (the main run's corner):
 * that part of its back is the wall run's end, not a finished back. Up to BASE_DEPTH (24 in).
 */
function underCorner(pen: Run, layout: AreaLayout): number {
  // from the end at the wall: its start, or its end when it leaves the left end of a drawn wall
  const at = layout.drawn && pen.finishedEnds.includes("start") ? pen.length : 0;
  const o = planPoint(pen, at, 0);
  const a = planPoint(pen, at ? at - 1 : 1, 0);
  const dir = [a[0] - o[0], a[1] - o[1]];
  let best = 0;
  for (const w of layout.runs) {
    if (w === pen || !isWallRun(w)) continue;
    const wo = planPoint(w, 0, 0);
    const wa = planPoint(w, 1, 0);
    const wf = planPoint(w, 0, 1);
    const along = [wa[0] - wo[0], wa[1] - wo[1]];
    const face = [wf[0] - wo[0], wf[1] - wo[1]];
    // the peninsula has to leave the wall run straight into the room
    if (dir[0] * face[0] + dir[1] * face[1] < 0.99) continue;
    const rel = [o[0] - wo[0], o[1] - wo[1]];
    const s = rel[0] * along[0] + rel[1] * along[1];
    const d = rel[0] * face[0] + rel[1] * face[1];
    if (s < -0.5 || s > w.length + 0.5 || d < -0.5 || d >= BASE_DEPTH) continue;
    best = Math.max(best, BASE_DEPTH - Math.max(0, d));
  }
  return Math.min(best, pen.length);
}

// ---------------------------------------------------------------- kitchen

/** Base, wall and tall inches (wall and tall height-weighted), hardware, corners and sinks, from coded cabinets. */
function fromCodes(codes: CabinetCode[], upperHeight: number) {
  let base = 0;
  let wall = 0;
  let wallReal = 0;
  let tall = 0;
  let tallReal = 0;
  let hardware = 0;
  let corners = 0;
  let sinks = 0;
  for (const c of codes) {
    const q = Math.max(1, Math.round(c.qty || 1));
    const w = Math.max(0, c.width || 0) * q;
    const h = c.height;
    switch (c.kind) {
      case "base":
      case "vanity":
        base += w;
        break;
      case "wall": {
        const hh = h || upperHeight;
        wall += w * (hh / WALL_REF) * ((c.depth || 12) >= 18 ? DEEP_WALL_WEIGHT : 1);
        wallReal += w;
        break;
      }
      case "tall":
        tall += w * ((h || TALL_REF) / TALL_REF);
        tallReal += w;
        break;
      case "filler":
        if (h === undefined || (h >= 33 && h <= 36)) base += w;
        else if (h >= 60) {
          tall += w * (h / TALL_REF);
          tallReal += w;
        } else {
          wall += w * (h / WALL_REF);
          wallReal += w;
        }
        break;
      default:
        break; // panels, appliances, moldings: not priced by the foot
    }
    if (isCornerBase(c)) corners += q;
    if (isSinkBase(c)) sinks += q;
    const f = codeFronts(c);
    hardware += (f.doors + f.drawers) * q;
  }
  return { base, wall, wallReal, tall, tallReal, hardware, corners, sinks };
}

function kitchenLines(c: Ctx, layout: AreaLayout) {
  const k = c.area.kitchen;
  // A kitchen that follows the plan piece by piece is priced from those pieces (they carry the plan's
  // codes), so the price and the pictures always say the same. A bare code list has no places.
  const codes = layout.drawn ? undefined : k?.cabinets?.filter((x) => x && x.width > 0);
  let base = 0;
  let wall = 0;
  let wallReal = 0;
  let tall = 0;
  let tallReal = 0;
  let hardware = 0;
  let corners = 0;

  for (const run of layout.runs) {
    for (const p of run.pieces) {
      if (p.appliance) continue;
      if (BASE_KINDS.has(p.kind) || isFloorFiller(p)) base += p.width;
      else if (isWallPiece(p)) {
        wall += p.width * (p.height / WALL_REF) * (p.depth >= 18 ? DEEP_WALL_WEIGHT : 1);
        wallReal += p.width;
      } else if (isTallPiece(p)) {
        tall += p.width * (p.height / TALL_REF);
        tallReal += p.width;
      }
      if (p.kind === "corner-base") corners += 1;
      hardware += frontsOf(p);
    }
  }
  let sinks = layoutSinks(layout);

  if (codes && codes.length) {
    const r = fromCodes(codes, k?.upperHeight || 36);
    ({ base, wall, wallReal, tall, tallReal, hardware, corners } = r);
    // a cabinet list has no positions: base and wall cabinets share the wall, tall units stand alone
    c.installIn = tallReal + Math.max(base, wallReal);
    // a code list that misses the sink cabinet still has the sink the layout placed
    sinks = Math.max(r.sinks, sinks);
  }

  const hasIsland = layout.runs.some((r) => r.island && !r.peninsula);
  const hasPeninsula = layout.runs.some((r) => r.peninsula);
  const extra = hasIsland && hasPeninsula ? ", island and peninsula" : hasIsland ? " and island" : hasPeninsula ? " and peninsula" : "";
  push(c, "base-lf", base / 12, `Base cabinets${extra}, ${feetWords(base)}`);
  push(c, "wall-lf", wall / 12, `Wall cabinets, ${feetWords(wallReal)}`);
  push(c, "tall-lf", tall / 12, `Tall cabinets, ${feetWords(tallReal)}`);
  cornerLine(c, corners);
  const ends = finishedEnds(layout);
  push(c, "end-panel-ea", ends, `Finished end panels, ${ends}`);
  for (const run of layout.runs) {
    if (!run.island && !run.peninsula) continue;
    const back = run.peninsula ? run.length - underCorner(run, layout) : run.length;
    const sf = (Math.max(0, back) * ISLAND_BACK_IN) / 144;
    push(c, "island-back-sf", sf, `Finished back of the ${run.peninsula ? "peninsula" : "island"}, ${sqftWords(sf)}`);
  }
  if (counterOn(c)) {
    const splash = splashShown(c.m, "kitchen");
    const splashed = splash === "full" ? (k?.uppers ? "stone up to the wall cabinets" : "stone 18 in up the wall") : undefined;
    counterLine(c, topPieces(layout, { shape: k?.shape || "L", splash }), "Countertop", splashed);
    cutoutLine(c, sinks);
  }
  hardwareLine(c, hardware);
}

// ---------------------------------------------------------------- other areas

function vanityLines(c: Ctx, layout: AreaLayout) {
  const run = layout.runs[0];
  if (!run) return;
  const width = run.length;
  push(c, "vanity-lf", width / 12, `Vanity cabinet, ${feetWords(width)}`);
  if ((c.area.vanity?.mount ?? "floating") === "floating") push(c, "vanity-float-ea", 1, "Wall-hung mounting");
  if (counterOn(c) && run.counter) {
    counterLine(c, topPieces(layout), "Vanity top");
    cutoutLine(c, run.sinks?.length || c.area.vanity?.sinks || 1);
  }
  hardwareLine(c, run.pieces.reduce((s, p) => s + frontsOf(p), 0));
}

function closetLines(c: Ctx, layout: AreaLayout) {
  let lf = 0;
  let real = 0;
  let doorSf = 0;
  let hardware = 0;
  for (const run of layout.runs) {
    for (const p of run.pieces) {
      if (!CLOSET_KINDS.has(p.kind) && p.kind !== "filler") continue;
      lf += p.width * (p.height / CLOSET_REF);
      real += p.width;
      if (CLOSET_KINDS.has(p.kind) && p.doors > 0) doorSf += (p.width * p.height) / 144;
      hardware += frontsOf(p);
    }
  }
  push(c, "closet-lf", lf / 12, `Closet storage, ${feetWords(real)}`);
  push(c, "closet-door-sf", doorSf, `Closet doors, ${sqftWords(doorSf)}`);
  hardwareLine(c, hardware);
}

const PANEL_KEY = { flat: "panel-flat-sf", shaker: "panel-shaker-sf", fluted: "panel-fluted-sf" } as const;
const PANEL_WORDS = { flat: "Flat wall panels", shaker: "Shaker wall panels", fluted: "Fluted wall panels" } as const;

/** The tier fluted paneling is priced at: painted stays painted, every other finish becomes veneer slats. */
export function flutedTier(tier: string): (typeof FLUTED_TIERS)[number] {
  return tier === "paint" ? "paint" : "veneer";
}

function panelingLines(c: Ctx, layout: AreaLayout) {
  const run = layout.runs[0];
  if (!run) return;
  const style = c.area.paneling?.style && PANEL_KEY[c.area.paneling.style] ? c.area.paneling.style : "flat";
  const height = run.pieces[0]?.height || c.area.paneling?.height || 96;
  const sf = (run.length * height) / 144;
  if (style === "fluted") {
    const tier = flutedTier(c.tier);
    const label = `${PANEL_WORDS.fluted}, ${sqftWords(sf)}${tier === "veneer" ? ", fluted slats in a matching veneer" : ""}`;
    push(c, PANEL_KEY.fluted, sf, label, undefined, tier);
    return;
  }
  push(c, PANEL_KEY[style], sf, `${PANEL_WORDS[style]}, ${sqftWords(sf)}`);
}

const BUILTIN_WORDS: Record<string, string> = {
  bookcase: "Bookcase",
  media: "Media wall",
  desk: "Desk",
  pantry: "Pantry cabinets",
  mudroom: "Mudroom storage",
  bench: "Bench",
};

function builtinLines(c: Ctx, layout: AreaLayout) {
  const run = layout.runs[0];
  if (!run) return;
  const b = c.area.builtin;
  const type = b?.type || "bookcase";
  const length = run.length;
  if (type === "bench") push(c, "bench-lf", length / 12, `Bench, ${feetWords(length)}`);
  else {
    const height = b ? builtinHeight({ type, height: b.height }) : BUILTIN_REF;
    push(c, "builtin-lf", ((length / 12) * height) / BUILTIN_REF, `${BUILTIN_WORDS[type] || "Built-in"}, ${feetWords(length)}`);
  }
  hardwareLine(c, run.pieces.reduce((s, p) => s + frontsOf(p), 0));
}

function barLines(c: Ctx, layout: AreaLayout) {
  let base = 0;
  let shelves = 0;
  let shelvesReal = 0;
  let hardware = 0;
  let corners = 0;
  for (const run of layout.runs) {
    for (const p of run.pieces) {
      if (p.appliance) continue;
      // bar die pieces stand 40.5 in tall, so any floor filler here is a base filler
      if (BASE_KINDS.has(p.kind) || (p.kind === "filler" && p.elevation < 1)) base += p.width;
      else if (p.kind === "bookcase") {
        shelves += p.width * (p.height / BUILTIN_REF);
        shelvesReal += p.width;
      }
      if (p.kind === "corner-base") corners += 1;
      hardware += frontsOf(p);
    }
  }
  const front = layout.runs.find((r) => r.island) || layout.runs[0];
  push(c, "base-lf", base / 12, `Bar cabinets, ${feetWords(base)}`);
  cornerLine(c, corners);
  if (front) {
    const sf = (front.length * 42) / 144;
    push(c, "island-back-sf", sf, `Finished bar front, ${sqftWords(sf)}`);
  }
  push(c, "builtin-lf", shelves / 12, `Bar shelves, ${feetWords(shelvesReal)}`);
  const ends = finishedEnds(layout);
  push(c, "end-panel-ea", ends, `Finished end panels, ${ends}`);
  if (counterOn(c)) {
    counterLine(c, topPieces(layout, { splash: splashShown(c.m, "bar") }), "Bar top", "stone up to the shelves");
    cutoutLine(c, layoutSinks(layout));
  }
  hardwareLine(c, hardware);
}

// ---------------------------------------------------------------- project

/** Design hours: the site measure, 8 per kitchen, 3 per other area. A repeated area (Area.count) is designed once. */
export function designHours(areas: Area[]): number {
  if (!areas.length) return 0;
  return areas.reduce((s, a) => s + (a.kind === "kitchen" ? DESIGN_HOURS.kitchen : DESIGN_HOURS.other), DESIGN_HOURS.measure);
}

/** The lines of one area from its layout (takeoff() lays the area out first). */
export function areaLines(spec: Pick<ProjectSpec, "materials" | "install">, area: Area, layout: AreaLayout = layoutArea(area)): Line[] {
  const lines: Line[] = [];
  const m = resolveMaterials(spec, area);
  const c: Ctx = { area, m, tier: tierOf(m.finish), door: m.door, lines, count: areaCount(area), install: spec.install !== false };
  switch (area.kind) {
    case "kitchen":
      kitchenLines(c, layout);
      break;
    case "vanity":
      vanityLines(c, layout);
      break;
    case "closet":
      closetLines(c, layout);
      break;
    case "paneling":
      panelingLines(c, layout);
      break;
    case "builtin":
      builtinLines(c, layout);
      break;
    case "bar":
      barLines(c, layout);
      break;
  }
  installLine(c, c.installIn ?? installInches(layout));
  return lines;
}

/** Feet of cabinets in these lines, for the delivery trips. */
export function cabinetFeet(lines: Line[]): number {
  return lines.filter((l) => CABINET_FEET.includes(l.key)).reduce((s, l) => s + l.qty, 0);
}

/** Delivery trips for this many feet of cabinets. A small load (a vanity, a short closet) shares a van: half a trip. */
export function deliveryTrips(feet: number): number {
  return feet <= 12 ? 0.5 : 1 + (feet > 40 ? Math.floor((feet - 40) / 40) : 0);
}

/** Quantities for every area plus the project lines (delivery, design), and the layouts they came from. No money. */
export function takeoffDetail(spec: ProjectSpec): { lines: Line[]; layouts: AreaLayout[] } {
  const lines: Line[] = [];
  const areas = (spec.areas || []).filter(Boolean);
  const layouts: AreaLayout[] = [];
  for (const area of areas) {
    const layout = layoutArea(area);
    layouts.push(layout);
    lines.push(...areaLines(spec, area, layout));
  }

  if (areas.length) {
    const m = resolveMaterials(spec, { kind: "kitchen" });
    const c: Ctx = { area: { id: "project", kind: "kitchen", name: "Project" }, m, tier: tierOf(m.finish), door: m.door, lines, count: 1, install: false };
    if (bringsIt(spec)) {
      const trips = deliveryTrips(cabinetFeet(lines));
      push(c, "delivery-ea", trips, trips < 1 ? "Delivery, small load" : `Delivery, ${trips} ${trips === 1 ? "trip" : "trips"}`);
    }
    const hours = designHours(areas);
    push(c, "design-hr", hours, `Measuring, design and drawings, ${hours} hours`);
  }
  return { lines, layouts };
}

/** Quantities for every area plus the project lines (delivery, design). No money. */
export function takeoff(spec: ProjectSpec): Line[] {
  return takeoffDetail(spec).lines;
}
