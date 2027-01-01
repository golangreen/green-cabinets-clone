// Price my plans drawings: the top-down plan of one area.
//
// Plan coordinates come from layout.ts (inches, x right, y down). A run starts at
// `origin`, goes in direction `angle`, and its cabinets face into the room on the
// run's right-hand side: inward = (-dy, dx). Everything is drawn in output px
// (inches x scale); text sizes stay fixed so labels are legible at any size.

import { FRIDGE_PANEL_DEPTH, faceRects, planPoint } from "@plans/layout.ts";
import { counterSpans } from "@plans/spans.ts";
import { AREA_WORDS } from "@plans/catalog.ts";
import type { Area, AreaLayout, Piece, Run } from "@plans/types.ts";
import { formatFtIn, formatSize } from "./format";
import {
  PALETTES,
  Sheet,
  chainDim,
  fontScale,
  line,
  n,
  nextId,
  poly,
  rect,
  textBox,
  textWidth,
  wrapSvg,
  warnBand,
  fitWarning,
  wrapText,
  type Box,
  type DimStyle,
  type Frame,
  type Palette,
  type TextBox,
  type TextSpec,
  type Theme,
} from "./svg";
import { APPLIANCE_WORDS, codeKey, plainLabel, runLetter, type LabelMode } from "./words";
import { counterSegments, type SinkCut } from "../render3d/counters";

export interface PlanOptions {
  theme?: Theme;
  /** Output width in px (default 800). Text keeps its size; the drawing scales to fit. */
  width?: number;
  /** The area the layout came from: adds stools, sink count and the title. Optional. */
  area?: Area;
  /** Title over the drawing. Default: the area name. false hides the title block. */
  title?: string | false;
  /** Legend and code key under the drawing (default true). */
  legend?: boolean;
  /** "shop" codes (SB36, DB21) for the owner, or "plain" words (Sink, Drawers 21 in) for customers. Default "shop". */
  labels?: LabelMode;
}

export interface Drawing {
  svg: string;
  width: number;
  height: number;
  /** Every text box drawn, in drawing px before the final translate (for overlap tests). */
  texts: TextBox[];
}

type V2 = [number, number];

const WALL_T = 4.5;
const UPPER_MIN_ELEVATION = 12;

function isFloor(p: Piece): boolean {
  return p.kind === "vanity" || p.elevation < UPPER_MIN_ELEVATION;
}

interface RunGeo {
  run: Run;
  index: number;
  dir: V2;
  inw: V2;
  floor: Piece[];
  upper: Piece[];
  /** Counter inward span, inches. */
  counterIn: V2 | null;
  /** How far the run reaches into the room (counter edge or deepest floor piece), inches. */
  front: number;
  /** How far the run reaches behind its origin line (wall, overhang, stools), inches. */
  back: number;
  stools: number[];
  stoolIn: number;
}

function geoOf(run: Run, index: number, area?: Area): RunGeo {
  const a = (run.angle * Math.PI) / 180;
  const dir: V2 = [Math.cos(a), Math.sin(a)];
  const inw: V2 = [-dir[1], dir[0]];
  const floor = run.pieces.filter(isFloor);
  const upper = run.pieces.filter((p) => !isFloor(p));
  let counterIn: V2 | null = null;
  if (run.counter) {
    const cd = run.counter.depth;
    // Islands and bars: 1 in past the cabinet faces, the rest overhangs the seat side.
    counterIn = run.island ? [Math.min(0, 25 - cd), Math.min(cd, 25)] : [0, cd];
  }
  const deepest = Math.max(0, ...floor.map((p) => p.depth));
  const front = Math.max(counterIn ? counterIn[1] : 0, deepest);
  let back = run.island ? Math.max(0, counterIn ? -counterIn[0] : 0) : WALL_T;
  const stools: number[] = [];
  let stoolIn = 0;
  const seats = run.island && ((area?.kind === "kitchen" && area.kitchen?.island?.seats) || (area?.kind === "bar" && area.bar?.seats));
  if (seats && run.length >= 30) {
    const count = Math.max(1, Math.floor((run.length - 6) / 24));
    const step = run.length / count;
    for (let i = 0; i < count; i++) stools.push(step * (i + 0.5));
    stoolIn = (counterIn ? counterIn[0] : 0) - 1.5;
    back = Math.max(back, -(stoolIn - 7.5));
  }
  return { run, index, dir, inw, floor, upper, counterIn, front, back, stools, stoolIn };
}

export function planDrawing(layout: AreaLayout, opts: PlanOptions = {}): Drawing {
  const theme: Theme = opts.theme === "dark" ? "dark" : "light";
  const pal = PALETTES[theme];
  const W = Math.max(280, Math.round(opts.width || 800));
  const k = fontScale(W);
  const pad = Math.round(14 * k);
  const geos = layout.runs.map((r, i) => geoOf(r, i, opts.area));
  const hatchId = nextId("gcph");
  const defs =
    `<pattern id="${hatchId}" patternUnits="userSpaceOnUse" width="5" height="5" patternTransform="rotate(45)">` +
    `<rect width="5" height="5" fill="${pal.wall}"/><line x1="0" y1="0" x2="0" y2="5" stroke="${pal.hatch}" stroke-width="0.9"/></pattern>`;

  const titleText = opts.title === false ? null : opts.title || opts.area?.name || AREA_WORDS[layout.kind]?.one || "Plan";

  if (!geos.length) {
    const sh = new Sheet();
    sh.text({ x: W / 2, y: 40, text: "Nothing to draw yet", size: 12 * k, fill: pal.ink2 });
    const { svg, height } = wrapSvg(sh, W, pal, { pad, title: "Plan", defs, cx: W / 2 });
    return { svg, width: W, height, texts: sh.texts };
  }

  const maxContentH = W * 1.1;
  const scMax = 10 * k;
  // First guess from the layout bounds; then refine on the measured drawing.
  let sc = Math.min(scMax, (W - 2 * pad - 140 * k) / Math.max(24, layout.bounds.w + 2 * WALL_T));
  let built = drawPlan(layout, geos, sc, pal, k, hatchId, opts);
  for (let it = 0; it < 5; it++) {
    const cw = built.sheet.x1 - built.sheet.x0;
    const ch = built.sheet.y1 - built.sheet.y0;
    const gw = Math.max(1e-6, built.geom.x1 - built.geom.x0);
    const gh = Math.max(1e-6, built.geom.y1 - built.geom.y0);
    const fixedX = cw - gw;
    const fixedY = ch - gh;
    const scW = ((W - 2 * pad - fixedX) / gw) * sc;
    const scH = ((maxContentH - fixedY) / gh) * sc;
    const target = Math.max(0.4, Math.min(scMax, scW, scH));
    const fitsNow = cw <= W - 2 * pad + 0.5 && ch <= maxContentH + 0.5;
    if (fitsNow && Math.abs(target - sc) / sc < 0.02) break;
    // shrink a touch more each round so text rows that grow with the scale settle
    sc = fitsNow ? Math.min(target, sc * 1.25) : target * (it >= 2 ? 0.97 : 1);
    built = drawPlan(layout, geos, sc, pal, k, hatchId, opts);
  }
  const sh = built.sheet;
  const cx = (sh.x0 + sh.x1) / 2;
  const left = cx - (W / 2 - pad);
  const avail = W - 2 * pad;

  // Title block above the drawing.
  if (titleText) {
    const top = sh.y0 - 14 * k;
    sh.text({ x: left, y: top - 17 * k, text: "Plan, seen from above. Sizes in feet and inches.", size: 10 * k, fill: pal.ink2, anchor: "start" });
    sh.text({ x: left, y: top - 33 * k, text: titleText, size: 13 * k, fill: pal.ink, anchor: "start", bold: true });
  }
  if (opts.legend !== false) drawLegend(sh, layout, geos, pal, k, left, avail, hatchId, opts.labels === "plain");
  warnBand(sh, fitWarning(layout), left, avail, pal, k);

  const { svg, height } = wrapSvg(sh, W, pal, { pad, title: `${titleText || "Area"} plan`, defs, cx });
  return { svg, width: W, height, texts: sh.texts };
}

interface Built {
  sheet: Sheet;
  geom: Box;
}

function drawPlan(layout: AreaLayout, geos: RunGeo[], sc: number, pal: Palette, k: number, hatchId: string, opts: PlanOptions): Built {
  const sh = new Sheet();
  const geom: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const grow = (pts: V2[]) => {
    for (const [x, y] of pts) {
      geom.x0 = Math.min(geom.x0, x);
      geom.y0 = Math.min(geom.y0, y);
      geom.x1 = Math.max(geom.x1, x);
      geom.y1 = Math.max(geom.y1, y);
    }
    sh.extendPts(pts);
  };
  const P = (g: RunGeo, s: number, i: number): V2 => {
    const [x, y] = planPoint(g.run, s, i);
    return [x * sc, y * sc];
  };
  const quad = (g: RunGeo, s0: number, s1: number, i0: number, i1: number): V2[] => [P(g, s0, i0), P(g, s1, i0), P(g, s1, i1), P(g, s0, i1)];
  const aabb = (pts: V2[]): Box => ({
    x0: Math.min(...pts.map((p) => p[0])),
    y0: Math.min(...pts.map((p) => p[1])),
    x1: Math.max(...pts.map((p) => p[0])),
    y1: Math.max(...pts.map((p) => p[1])),
  });
  const lw = 1;
  const F = { label: 10 * k, small: 9 * k, dim: 10 * k, tag: 10 * k };
  const plain = opts.labels === "plain";
  // the sinks exactly as the 3D view cuts them (rectangular undermount bowls)
  const cuts = new Map<number, SinkCut[]>();
  for (const seg of counterSegments(layout)) cuts.set(seg.run, [...(cuts.get(seg.run) || []), ...seg.sinks]);
  // what each run puts on the floor (cabinets, stools): view letters stay off them
  const solids: Box[][] = geos.map(() => []);
  const basins: Box[] = [];

  // 1. stools (under the counter overhang)
  for (const g of geos) {
    for (const s of g.stools) {
      const [cx, cy] = P(g, s, g.stoolIn);
      const r = 7.5 * sc;
      sh.push(`<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}" fill="none" stroke="${pal.faint}" stroke-width="${lw}"/>`);
      grow([
        [cx - r, cy - r],
        [cx + r, cy + r],
      ]);
      solids[g.index].push({ x0: cx - r, y0: cy - r, x1: cx + r, y1: cy + r });
    }
  }

  // 2. walls behind every run that is not free-standing (two passes: outline, then fill, so corners merge)
  const walls = geos.filter((g) => !g.run.island).map((g) => quad(g, -WALL_T, g.run.length + WALL_T, -WALL_T, 0));
  for (const w of roomWalls(layout, geos)) walls.push([[w.x0 * sc, w.y0 * sc], [w.x1 * sc, w.y0 * sc], [w.x1 * sc, w.y1 * sc], [w.x0 * sc, w.y1 * sc]]);
  for (const w of walls) sh.push(poly(w, `fill="none" stroke="${pal.ink}" stroke-width="${n(lw * 2.4)}" stroke-linejoin="miter"`));
  for (const w of walls) {
    sh.push(poly(w, `fill="url(#${hatchId})" stroke="none"`));
    grow(w);
  }

  // the window: an opening in the wall behind its run
  const win = layout.window;
  if (win && geos[win.run]) {
    const g = geos[win.run];
    sh.push(poly(quad(g, win.from, win.to, -WALL_T, 0), `fill="${pal.bg}" stroke="${pal.ink}" stroke-width="${n(lw)}"`));
    for (const i of [-WALL_T * 0.36, -WALL_T * 0.64]) {
      const [a, b] = [P(g, win.from, i), P(g, win.to, i)];
      sh.push(line(a[0], a[1], b[0], b[1], pal.ink2, lw * 0.8));
    }
  }

  // 3. countertops (same two-pass merge)
  const counters = geos
    .filter((g) => g.run.counter && g.counterIn)
    .flatMap((g) => (layout.drawn ? counterSpans(g.run).map(([from, to]) => ({ g, c: { from, to } })) : [{ g, c: g.run.counter! }]))
    .map(({ g, c }) => {
      const ends = g.run.finishedEnds;
      const from = c.from - (ends.includes("start") && c.from <= 0.01 ? 1.5 : 0);
      const to = c.to + (ends.includes("end") && c.to >= g.run.length - 0.01 ? 1.5 : 0);
      return quad(g, from, to, g.counterIn![0], g.counterIn![1]);
    });
  for (const c of counters) sh.push(poly(c, `fill="none" stroke="${pal.ink}" stroke-width="${n(lw * 2)}"`));
  for (const c of counters) {
    sh.push(poly(c, `fill="${pal.counter}" stroke="none"`));
    grow(c);
  }

  // a closed corner: counter above, nothing to open below
  const corners = closedCorners(geos).map((c): Box => ({ x0: c.x0 * sc, y0: c.y0 * sc, x1: c.x1 * sc, y1: c.y1 * sc }));
  for (const c of corners) {
    sh.push(line(c.x0, c.y0, c.x1, c.y1, pal.faint, lw));
    sh.push(line(c.x0, c.y1, c.x1, c.y0, pal.faint, lw));
  }

  // 4. floor pieces and appliance symbols
  const underCounter = (g: RunGeo, p: Piece) => !!g.run.counter && !p.appliance && p.x >= g.run.counter.from - 0.01 && p.x + p.width <= g.run.counter.to + 0.01 && p.kind !== "tall";
  for (const g of geos) {
    for (const p of g.floor) {
      const d = p.kind === "panel" ? Math.max(p.depth, 3 / sc) : p.depth;
      const q = quad(g, p.x, p.x + p.width, 0, d);
      const fill = p.kind === "range" || p.kind === "fridge" ? pal.appliance : underCounter(g, p) ? "none" : pal.fill;
      sh.push(poly(q, `fill="${fill}" stroke="${pal.ink}" stroke-width="${n(lw)}"`));
      grow(q);
      solids[g.index].push(aabb(q));
      basins.push(...drawSymbol(sh, g, p, P, sc, pal, lw, opts.area, cuts.get(g.index) || []));
    }
    // finished end panels
    for (const end of g.run.finishedEnds) {
      const atStart = end === "start";
      const edge = g.floor.filter((p) => (atStart ? p.x <= 0.5 : p.x + p.width >= g.run.length - 0.5));
      if (!edge.length) continue;
      const d = Math.max(...edge.map((p) => (p.kind === "fridge" ? FRIDGE_PANEL_DEPTH : p.depth)));
      const s0 = atStart ? -0.75 : g.run.length;
      const t = Math.max(0.75, 2.2 / sc);
      const q = quad(g, atStart ? s0 - (t - 0.75) : s0, atStart ? 0 : s0 + t, 0, d);
      sh.push(poly(q, `data-end="${d}" fill="${pal.ink2}" stroke="none"`));
      grow(q);
    }
    if (g.run.island && g.floor.length) {
      const q = quad(g, 0, g.run.length, 0, Math.max(0.75, 2 / sc));
      sh.push(poly(q, `fill="${pal.ink2}" stroke="none"`));
    }
  }

  // 5. pieces above (wall cabinets, shelves, hood): dashed
  for (const g of geos) {
    for (const p of g.upper) {
      const q = quad(g, p.x, p.x + p.width, 0, p.depth);
      sh.push(poly(q, `fill="none" stroke="${pal.ink2}" stroke-width="${n(lw)}" stroke-dasharray="${n(5)} ${n(3)}"`));
      grow(q);
    }
  }

  // 6. labels: floor pieces first (they matter most), then the pieces above
  const halo = (g: RunGeo, p: Piece) => (p.kind === "range" || p.kind === "fridge" ? pal.appliance : underCounter(g, p) ? pal.counter : pal.fill);
  const upperOver = (g: RunGeo, p: Piece) => {
    const over = g.upper.filter((u) => u.kind !== "hood" && Math.min(u.x + u.width, p.x + p.width) - Math.max(u.x, p.x) > p.width * 0.3);
    return over.length ? Math.min(12, Math.max(...over.map((u) => u.depth))) : 0;
  };
  for (const g of geos) {
    for (const p of g.floor) {
      const word = plain || p.kind === "vanity" ? null : APPLIANCE_WORDS[p.kind];
      // shop: the code (and a word under appliances); plain: the first customer words that fit
      const options: Array<Array<{ text: string; size: number; bold: boolean }>> = plain
        ? plainLabel(p, sinkOver(p, cuts.get(g.index))).map((t) => [{ text: t, size: F.label, bold: true }])
        : [[{ text: p.label, size: F.label, bold: true }, ...(word ? [{ text: word, size: F.small, bold: false }] : [])]];
      if (word && !plain) options.push(options[0].slice(0, 1));
      if (!options.length) continue;
      const s0 = Math.max(0, p.x);
      const s1 = Math.min(g.run.length, p.x + p.width);
      const regions: Array<[number, number]> = [];
      const bowls = (cuts.get(g.index) || []).filter((c) => c.cx >= p.x - 0.01 && c.cx < p.x + p.width - 0.01);
      if (bowls.length) {
        // in front of the bowl, in the bowl's front half (clear of the drain), then behind it by the faucet
        const front = Math.max(...bowls.map((c) => c.cz + c.d / 2)) + 0.4;
        const back = Math.min(...bowls.map((c) => c.cz - c.d / 2)) - 0.4;
        const drain = Math.max(...bowls.map((c) => c.cz + (c.kind === "vanity" ? 0 : 1))) + 1.6;
        regions.push([front, Math.max(front, p.depth)], [drain, front - 0.8], [0, back]);
      } else {
        const top = p.kind === "range" ? 19.5 : upperOver(g, p);
        if (top > 0 && p.depth - top > 3) regions.push([top, p.depth]);
      }
      regions.push([0, p.depth]);
      let ok = false;
      for (const [i0, i1] of regions) {
        for (const lines of options) {
          if (placeBlock(sh, aabb(quad(g, s0, s1, i0, i1)), lines, pal, halo(g, p))) {
            ok = true;
            break;
          }
        }
        if (ok) break;
      }
      if (!ok && p.depth < 6) {
        // thin pieces (paneling): label just in front, in the room
        const b = aabb(quad(g, s0, s1, p.depth + 2 / sc, p.depth + 2 / sc + (F.label * 1.6) / sc));
        placeBlock(sh, b, options[0].slice(0, 1), pal, pal.bg, true);
      }
    }
  }
  for (const c of corners) for (const t of ["Closed corner", "Closed"]) if (placeBlock(sh, c, [{ text: t, size: F.small }], pal, pal.counter, false, true)) break;
  // bowls block the labels that come later (wall cabinets, dimensions); the sink's own code sits in its bowl
  sh.blocks.push(...basins);
  for (const g of geos) {
    const others = geos.filter((o) => o !== g).flatMap((o) => o.floor.map((p) => aabb(quad(o, p.x, p.x + p.width, 0, p.depth))));
    for (const p of g.upper) {
      if (p.kind === "hood") continue;
      const s0 = Math.max(0, p.x);
      const s1 = Math.min(g.run.length, p.x + p.width);
      const d = Math.min(12, p.depth);
      const span = s1 - s0;
      const windows: Array<[number, number]> = [
        [s0, s1],
        [s0, s0 + span * 0.5],
        [s0 + span * 0.5, s1],
        [s0, s0 + span * 0.34],
        [s1 - span * 0.34, s1],
      ];
      const texts = plain ? plainLabel(p) : [p.label];
      let done = false;
      // clear of the other runs' cabinets first; a wall cabinet that hangs over a corner cabinet may sit on it
      for (const avoid of [others, []]) {
        // the whole depth first, then the strip against the wall (clear of a sink bowl below)
        for (const [a, b, i1] of windows.flatMap(([a, b]) => [[a, b, d] as const, [a, b, d * 0.5] as const])) {
          const box = aabb(quad(g, a, b, 0, i1));
          for (const t of texts) {
            if (placeBlock(sh, box, [{ text: t, size: F.small, bold: false }], pal, underCounterAt(g, p) ? pal.counter : pal.fill, false, true, avoid)) {
              done = true;
              break;
            }
          }
          if (done) break;
        }
        if (done) break;
      }
    }
  }

  // 7. the walkways, measured the way the layout's own check measures them
  const st: DimStyle = { pal, size: F.dim, lw: 0.8, halo: pal.bg };
  for (const w of walkways(layout)) walkwayDim(sh, w, sc, st, geos.filter((g) => !w.runs.includes(g.index)).flatMap((g) => faceRects(g.run)));

  // 8. run dimensions: piece widths, then the overall length, outside each run
  for (const g of geos) {
    const L = g.run.length;
    const o = P(g, 0, 0);
    const f: Frame = { o, d: g.dir, nv: [-g.inw[0], -g.inw[1]] };
    const segs = mergeSlivers(chainSegs(g.floor, L)).map((s) => ({ a: s.a * sc, b: s.b * sc, text: formatSize(s.b - s.a) }));
    const edge = g.back * sc + 3;
    let off = edge + 10 * k;
    if (segs.length > 1) off = chainDim(sh, f, segs, edge, off, st) + 8 * k;
    chainDim(sh, f, [{ a: 0, b: L * sc, text: formatFtIn(L) }], edge, off, { ...st, size: F.dim });
  }

  // 9. view tags: a letter per run, pointing at the run, matching the front views
  const tops = geos.map((g) => (g.run.counter && g.counterIn ? aabb(quad(g, g.run.counter.from, g.run.counter.to, g.counterIn[0], g.counterIn[1])) : null));
  drawTags(sh, geos, P, sc, pal, k, solids, tops);

  return { sheet: sh, geom };
}

function underCounterAt(g: RunGeo, p: Piece): boolean {
  return !!g.run.counter && p.depth <= (g.counterIn ? g.counterIn[1] : 0) && p.x >= g.run.counter.from - 0.01 && p.x + p.width <= g.run.counter.to + 0.01;
}

/** Segments along a run for its piece-width dimension string (gaps included so the chain adds up). */
/** Pieces and gaps narrower than this (fillers, panels) join a neighbor's size on a dimension chain. */
export const SLIVER = 3;

/**
 * Dimension chain without slivers: neighboring slivers (under `min` in) join into one
 * size when together they reach `min`; a lone sliver joins its narrower neighbor, so a
 * 3/4 in panel beside an 18 in base reads "18 3/4" instead of a stack of tiny labels.
 */
export function mergeSlivers(segs: Array<{ a: number; b: number }>, min = SLIVER): Array<{ a: number; b: number }> {
  const out: Array<{ a: number; b: number }> = [];
  // 1. runs of neighboring slivers become one segment
  for (const s of segs) {
    const last = out[out.length - 1];
    const small = s.b - s.a < min;
    if (small && last && last.b - last.a < min && Math.abs(last.b - s.a) < 0.01) last.b = s.b;
    else out.push({ ...s });
  }
  // 2. what is still a sliver joins its narrower neighbor
  for (let i = 0; i < out.length; i++) {
    const s = out[i];
    if (s.b - s.a >= min || out.length < 2) continue;
    const left = i > 0 && Math.abs(out[i - 1].b - s.a) < 0.01 ? out[i - 1] : null;
    const right = i < out.length - 1 && Math.abs(out[i + 1].a - s.b) < 0.01 ? out[i + 1] : null;
    const into = left && right ? (left.b - left.a <= right.b - right.a ? left : right) : left || right;
    if (!into) continue;
    into.a = Math.min(into.a, s.a);
    into.b = Math.max(into.b, s.b);
    out.splice(i, 1);
    i--;
  }
  return out;
}

export function chainSegs(pieces: Piece[], L: number): Array<{ a: number; b: number }> {
  const sorted = [...pieces].sort((p, q) => p.x - q.x);
  const out: Array<{ a: number; b: number }> = [];
  let cur = 0;
  for (const p of sorted) {
    const a = Math.max(0, p.x);
    const b = Math.min(L, p.x + p.width);
    if (b <= cur + 0.05) continue;
    if (a > cur + 0.1) out.push({ a: cur, b: a });
    out.push({ a: Math.max(a, cur), b });
    cur = b;
  }
  if (cur < L - 0.1) out.push({ a: cur, b: L });
  return out;
}

/** Places a small block of centered lines inside a box, horizontal first, then turned. */
function placeBlock(
  sh: Sheet,
  box: Box,
  lines: Array<{ text: string; size: number; bold?: boolean }>,
  pal: Palette,
  halo: string,
  loose = false,
  quiet = false,
  avoid: Box[] = [],
): boolean {
  const bw = box.x1 - box.x0;
  const bh = box.y1 - box.y0;
  const cx = (box.x0 + box.x1) / 2;
  const cy = (box.y0 + box.y1) / 2;
  const lh = lines.map((l) => l.size * 1.12);
  const total = lh.reduce((s, v) => s + v, 0);
  const wide = Math.max(...lines.map((l) => textWidth(l.text, l.size, l.bold)));
  for (const rot of [0, -90] as const) {
    const along = rot === 0 ? bw : bh;
    const across = rot === 0 ? bh : bw;
    if (!loose && (wide + 4 > along || total + 1 > across)) continue;
    const specs: TextSpec[] = [];
    let acc = -total / 2;
    lines.forEach((l, i) => {
      const mid = acc + lh[i] / 2;
      acc += lh[i];
      specs.push({
        x: rot === 0 ? cx : cx + mid,
        y: rot === 0 ? cy + mid : cy,
        text: l.text,
        size: l.size,
        bold: l.bold,
        fill: quiet ? pal.ink2 : i === 0 ? pal.ink : pal.ink2,
        rotate: rot,
        halo,
      });
    });
    const clear = (b: Box) => sh.free(b, 1) && !avoid.some((o) => b.x0 < o.x1 - 0.5 && o.x0 + 0.5 < b.x1 && b.y0 < o.y1 - 0.5 && o.y0 + 0.5 < b.y1);
    if (specs.every((s) => clear(textBox(s)))) {
      // a small backing in the piece's own color: dashed wall cabinet lines never run through a label
      const boxes = specs.map((s) => textBox(s));
      sh.backing({ x0: Math.min(...boxes.map((b) => b.x0)), y0: Math.min(...boxes.map((b) => b.y0)), x1: Math.max(...boxes.map((b) => b.x1)), y1: Math.max(...boxes.map((b) => b.y1)) }, halo, 1.5);
      for (const s of specs) sh.text(s);
      return true;
    }
    if (loose) return false;
  }
  return false;
}

type PFn = (g: RunGeo, s: number, i: number) => V2;

/** A sink bowl as the 3D view cuts it: a rounded rectangle, drain, and the faucet behind it. */
function drawBowl(sh: Sheet, g: RunGeo, c: SinkCut, P: PFn, sc: number, pal: Palette, lw: number): Box {
  const q = [P(g, c.cx - c.w / 2, c.cz - c.d / 2), P(g, c.cx + c.w / 2, c.cz - c.d / 2), P(g, c.cx + c.w / 2, c.cz + c.d / 2), P(g, c.cx - c.w / 2, c.cz + c.d / 2)];
  const bx = Math.min(...q.map((v) => v[0]));
  const by = Math.min(...q.map((v) => v[1]));
  const bw = Math.max(...q.map((v) => v[0])) - bx;
  const bh = Math.max(...q.map((v) => v[1])) - by;
  const vanity = c.kind === "vanity";
  sh.push(rect(bx, by, bw, bh, `rx="${n((vanity ? 2.5 : 1.2) * sc)}" fill="${pal.bg}" stroke="${pal.ink}" stroke-width="${n(lw)}"`));
  const thin = n(lw * 0.8);
  const [dx, dy] = P(g, c.cx, c.cz + (vanity ? 0 : 1));
  sh.push(`<circle cx="${n(dx)}" cy="${n(dy)}" r="${n(Math.max(1.4, (vanity ? 0.8 : 1.2) * sc))}" fill="none" stroke="${pal.ink2}" stroke-width="${thin}"/>`);
  const [fx, fy] = P(g, c.cx, c.cz - c.d / 2 - (vanity ? 1.9 : 2.4));
  sh.push(`<circle cx="${n(fx)}" cy="${n(fy)}" r="${n(Math.max(1.5, (vanity ? 0.9 : 1.15) * sc))}" fill="${pal.ink2}"/>`);
  return { x0: bx, y0: by, x1: bx + bw, y1: by + bh };
}

function drawSymbol(sh: Sheet, g: RunGeo, p: Piece, P: PFn, sc: number, pal: Palette, lw: number, area: Area | undefined, cuts: SinkCut[]): Box[] {
  const found: Box[] = [];
  const x0 = p.x;
  const x1 = p.x + p.width;
  const thin = n(lw * 0.8);
  switch (p.kind) {
    case "range": {
      // burners in the back, controls along the front
      const cols = p.width >= 36 ? 3 : 2;
      const r = Math.min(p.width / (cols * 2.6), 4.2);
      for (let c = 0; c < cols; c++) {
        for (const i of [5.5, 14]) {
          const [cx, cy] = P(g, x0 + (p.width * (c + 0.5)) / cols, i);
          sh.push(`<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r * sc)}" fill="none" stroke="${pal.ink2}" stroke-width="${thin}"/>`);
          sh.push(`<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r * sc * 0.45)}" fill="none" stroke="${pal.ink2}" stroke-width="${thin}"/>`);
        }
      }
      const [a, b] = [P(g, x0 + 1, p.depth - 2.5), P(g, x1 - 1, p.depth - 2.5)];
      sh.push(line(a[0], a[1], b[0], b[1], pal.ink2, lw * 0.8));
      break;
    }
    case "sink-base":
    case "vanity": {
      for (const c of cuts) if (c.cx >= x0 - 0.01 && c.cx < x1 - 0.01) found.push(drawBowl(sh, g, c, P, sc, pal, lw));
      break;
    }
    case "fridge": {
      const [a, b] = [P(g, x0, p.depth - 2), P(g, x1, p.depth - 2)];
      sh.push(line(a[0], a[1], b[0], b[1], pal.ink, lw));
      break;
    }
    case "tall": {
      const [a, b] = [P(g, x0, 0), P(g, x1, p.depth)];
      sh.push(line(a[0], a[1], b[0], b[1], pal.faint, lw));
      break;
    }
    case "dishwasher": {
      const [a, b] = [P(g, x0 + 1.5, p.depth - 1.5), P(g, x1 - 1.5, p.depth - 1.5)];
      sh.push(line(a[0], a[1], b[0], b[1], pal.faint, lw));
      break;
    }
    case "panel": {
      // fluted panels: a scalloped face line
      const fluted = area?.kind === "paneling" && area.paneling?.style === "fluted";
      if (fluted && 1.5 * sc >= 3) {
        const d = Math.max(p.depth, 3 / sc);
        const pts: string[] = [];
        for (let s = x0; s <= x1 + 0.01; s += 1.5) {
          const [ax, ay] = P(g, s, d);
          pts.push(`${n(ax)},${n(ay)}`);
          if (s + 0.75 <= x1) {
            const [bx, by] = P(g, s + 0.75, d + 0.45);
            pts.push(`${n(bx)},${n(by)}`);
          }
        }
        sh.push(`<polyline points="${pts.join(" ")}" fill="none" stroke="${pal.ink2}" stroke-width="${thin}"/>`);
      }
      break;
    }
  }
  return found;
}

/** True when a bowl sits over this piece (a vanity has drawer cabinets beside its sink cabinets). */
export function sinkOver(p: Piece, cuts: SinkCut[] = []): boolean {
  return p.kind !== "vanity" || cuts.some((c) => c.cx >= p.x - 0.01 && c.cx < p.x + p.width - 0.01);
}

const isFree = (r: Run) => !!r.island && !r.peninsula;
const wallsOf = (geos: RunGeo[]) => geos.filter((g) => !g.run.island);
const ends = (g: RunGeo): V2[] => [planPoint(g.run, 0, 0), planPoint(g.run, g.run.length, 0)];
const near = (a: V2, b: V2) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1;

/** Inches on the plan, x right, y down. */
function runBox(run: Run, s0: number, s1: number, i0: number, i1: number): Box {
  const [a, b] = [planPoint(run, s0, i0), planPoint(run, s1, i1)];
  return { x0: Math.min(a[0], b[0]), y0: Math.min(a[1], b[1]), x1: Math.max(a[0], b[0]), y1: Math.max(a[1], b[1]) };
}

/** Walls the customer told us about besides the ones behind the cabinets: the wall across, and side walls that stop the cabinets. */
function roomWalls(layout: AreaLayout, geos: RunGeo[]): Box[] {
  const walls = wallsOf(geos);
  const main = walls.find((g) => g.inw[1] > 0.99);
  if (!main || (!layout.across && !layout.stops)) return [];
  const out: Box[] = [];
  const top = main.run.origin[1];
  const facing = walls.find((g) => g.inw[1] < -0.99);
  const far = facing ? facing.run.origin[1] : layout.across ? top + layout.across : undefined;
  const xs = walls.flatMap(ends).map((e) => e[0]);
  if (far !== undefined && !facing) out.push({ x0: Math.min(...xs) - WALL_T, x1: Math.max(...xs) + WALL_T, y0: far, y1: far + WALL_T });
  if (!layout.stops) return out;
  for (const g of walls) {
    for (const end of ["start", "end"] as const) {
      const at = end === "start" ? 0 : g.run.length;
      const pt = planPoint(g.run, at, 0);
      if (g.run.finishedEnds.includes(end) || walls.some((o) => o !== g && ends(o).some((e) => near(e, pt)))) continue;
      const level = Math.abs(g.inw[1]) > 0.99;
      if (!level && far !== undefined && Math.abs(pt[1] - far) < 1) continue;
      // along the main wall it reaches the wall across when we know it, else a short piece of wall
      const reaches = level && far !== undefined && (!facing || ends(g === main ? facing : main).some((e) => Math.abs(e[0] - pt[0]) < 1));
      const deep = reaches ? Math.abs((far as number) - top) : g.front + 14;
      out.push(runBox(g.run, end === "start" ? -WALL_T : at, end === "start" ? 0 : at + WALL_T, 0, deep));
    }
  }
  return out;
}

/** Corners under a counter with no cabinet in them, in plan inches. */
function closedCorners(geos: RunGeo[]): Box[] {
  const walls = wallsOf(geos);
  const out: Box[] = [];
  walls.forEach((a, i) => {
    for (const b of walls.slice(i + 1)) {
      if (!a.run.counter && !b.run.counter) continue;
      const end = [0, a.run.length].find((s) => ends(b).some((e) => near(e, planPoint(a.run, s, 0))));
      if (end === undefined) continue;
      const box = runBox(a.run, end, end + (end ? -24 : 24), 0, 24);
      const used = [a, b].some((g) => g.floor.some((p) => boxOverlap(runBox(g.run, p.x, p.x + p.width, 0, p.depth), box) > 1));
      if (!used) out.push(box);
    }
  });
  return out;
}

export interface Walkway {
  /** Indexes of the runs it lies between (one when the other side is the wall across). */
  runs: number[];
  /** Inches, the tightest spot. */
  gap: number;
  /** The tightest spot runs along x or y from `at`, anywhere in `spans` on the other axis. */
  axis: "x" | "y";
  at: number;
  spans: Array<[number, number]>;
}

/** Every walkway on the plan at its tightest, measured to what the layout's walkway check measures to (counters, the fridge's face). */
export function walkways(layout: AreaLayout): Walkway[] {
  const runs = layout.runs;
  const facing = (a: Run, b: Run) => Math.cos(((a.angle - b.angle) * Math.PI) / 180) < -0.99;
  const walls = runs.filter((r) => !r.island);
  // the room behind two facing walls is our guess until the customer measures it
  const guessed = layout.across === undefined && walls.length === 2 && facing(walls[0], walls[1]);
  const out: Walkway[] = [];
  const measure = (ids: number[], A: Box[], B: Box[]) => {
    let best: Walkway | undefined;
    for (const p of A)
      for (const q of B) {
        for (const axis of ["y", "x"] as const) {
          const [p0, p1, q0, q1, lo, hi] = axis === "y" ? [p.y0, p.y1, q.y0, q.y1, Math.max(p.x0, q.x0), Math.min(p.x1, q.x1)] : [p.x0, p.x1, q.x0, q.x1, Math.max(p.y0, q.y0), Math.min(p.y1, q.y1)];
          const gap = Math.max(q0 - p1, p0 - q1);
          if (hi - lo < 2 || gap < 1) continue;
          const at = q0 - p1 === gap ? p1 : q1;
          if (!best || gap < best.gap - 0.05) best = { runs: ids, gap, axis, at, spans: [[lo, hi]] };
          else if (Math.abs(gap - best.gap) <= 0.05 && axis === best.axis && Math.abs(at - best.at) < 0.05) best.spans.push([lo, hi]);
        }
      }
    if (best && best.gap <= 120) out.push(best);
  };
  runs.forEach((a, i) => {
    for (let j = i + 1; j < runs.length; j++) {
      const b = runs[j];
      if (!facing(a, b) && !isFree(a) && !isFree(b)) continue;
      if (guessed && !a.island && !b.island) continue;
      measure([i, j], faceRects(a), faceRects(b));
    }
  });
  const main = runs.findIndex((r) => !r.island && Math.abs(r.angle % 360) < 0.01);
  if (layout.across && main >= 0 && !walls.some((r) => facing(r, runs[main]))) {
    const i = runs.some(isFree) ? runs.findIndex(isFree) : main;
    const far = runs[main].origin[1] + layout.across;
    measure([i], faceRects(runs[i]), [{ x0: -1e4, x1: 1e4, y0: far, y1: far + WALL_T }]);
  }
  return out;
}

function walkwayDim(sh: Sheet, w: Walkway, sc: number, st: DimStyle, others: Box[]) {
  const text = formatFtIn(w.gap);
  if (textWidth(text, st.size) + 8 > w.gap * sc) return;
  const d: V2 = w.axis === "y" ? [0, 1] : [1, 0];
  const nv: V2 = [d[1], -d[0]];
  const spans = [...w.spans].sort((a, b) => b[1] - b[0] - (a[1] - a[0]));
  // behind an island: past its end, clear of the stools and of its own sizes
  const past = w.runs.length === 1 ? spans.map(([, b]) => b - 0.5) : [];
  const spots = past.concat(spans.flatMap(([a, b]) => [0.12, 0.88, 0.5, 0.3, 0.7, 0.2, 0.8, 0.4, 0.6].map((f) => a + (b - a) * f)));
  // well clear of the other runs, or it reads as their size; on a crowded plan just clear of them
  for (const clear of [8, 1]) {
    for (const v of spots) {
      const o: V2 = w.axis === "y" ? [v * sc, w.at * sc] : [w.at * sc, v * sc];
      const mid = (w.gap * sc) / 2;
      const off = 3 + st.size * 0.55;
      const tb = textBox({ x: o[0] + d[0] * mid + nv[0] * off, y: o[1] + d[1] * mid + nv[1] * off, text, size: st.size, fill: st.pal.ink2, rotate: w.axis === "y" ? -90 : 0 });
      if (!sh.free(tb, 2)) continue;
      const end = w.at + w.gap;
      const band: Box = w.axis === "y" ? { x0: v - clear, x1: v + clear, y0: w.at, y1: end } : { x0: w.at, x1: end, y0: v - clear, y1: v + clear };
      if (others.some((b) => boxOverlap(b, band) > 0.01)) continue;
      chainDim(sh, { o, d, nv }, [{ a: 0, b: w.gap * sc, text }], 0, 0, st);
      return;
    }
  }
}

function boxOverlap(a: Box, b: Box): number {
  return Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
}

interface TagSpot {
  cx: number;
  cy: number;
  /** A square around the circle and its pointer. */
  box: Box;
  /** Just the circle and its pointer. */
  shape: Box;
  /** The circle alone. */
  ring: Box;
}

const padBox = (b: Box, p: number): Box => ({ x0: b.x0 - p, y0: b.y0 - p, x1: b.x1 + p, y1: b.y1 + p });

/**
 * The letters of the front views, each in front of its run with a pointer at it.
 * Every run gets its letter, even on a crowded phone plan: first the usual roomy
 * spots, run by run; when any run finds none, every letter is placed together on
 * the spots that cover the least (labels and other letters count far more than
 * cabinets, a letter may sit on its own run's cabinets, nearer is better, and
 * only the circle and its pointer count, not the square around them).
 */
function drawTags(sh: Sheet, geos: RunGeo[], P: PFn, sc: number, pal: Palette, k: number, solids: Box[][], tops: Array<Box | null>) {
  const r = 8.5 * k;
  const tip = r + 6 * k;
  const at = (g: RunGeo, fr: number, gp: number): TagSpot => {
    const [cx, cy] = P(g, g.run.length * fr, g.front + gp / sc);
    const [ax, ay] = [cx - g.inw[0] * tip, cy - g.inw[1] * tip];
    return {
      cx,
      cy,
      box: { x0: cx - tip, y0: cy - tip, x1: cx + tip, y1: cy + tip },
      shape: { x0: Math.min(cx - r, ax), y0: Math.min(cy - r, ay), x1: Math.max(cx + r, ax), y1: Math.max(cy + r, ay) },
      ring: { x0: cx - r - k, y0: cy - r - k, x1: cx + r + k, y1: cy + r + k },
    };
  };
  const all = solids.flat();
  const hits = (b: Box, list: Box[]) => list.some((s) => boxOverlap(b, s) > 0);
  const fracs = [0.5, 0.38, 0.62, 0.25, 0.75, 0.12, 0.88];

  // 1. the usual roomy spots, clear of every label, cabinet and letter
  let picks: TagSpot[] = [];
  for (const g of geos) {
    const spot = [10 * k + r, 22 * k + r, 36 * k + r]
      .flatMap((gp) => fracs.map((fr) => at(g, fr, gp)))
      .find((s) => sh.free(s.box, 2, false) && !hits(s.box, all) && !hits(s.box, picks.map((p) => p.box)));
    if (!spot) break;
    picks.push(spot);
  }

  // 2. crowded: each run's cheapest distinct spots, then the cheapest set of letters that do not cover each other
  const crowded = picks.length < geos.length;
  if (crowded) {
    const near = r + 3 * k;
    const sum = (list: Box[], b: Box) => list.reduce((t, o) => t + boxOverlap(b, o), 0);
    const cands = geos.map((g) => {
      const others = solids.filter((_, i) => i !== g.index).flat();
      const soft = tops.filter((t, i): t is Box => !!t && i !== g.index);
      const list: Array<TagSpot & { cost: number }> = [];
      for (let gp = near - Math.floor((g.front * sc) / (3 * k)) * 3 * k; gp <= r + 60 * k; gp += 3 * k) {
        for (const fr of [...fracs, 0.06, 0.94]) {
          const s = at(g, fr, gp);
          const cost =
            sum(sh.texts, padBox(s.shape, 1)) * 100 + sum(others, s.ring) * 2 + sum(soft, s.ring) * 0.5 + sum(solids[g.index], s.ring) * 0.3 + Math.abs(gp - near) + Math.abs(fr - 0.5) * 20;
          list.push({ ...s, cost });
        }
      }
      list.sort((a, b) => a.cost - b.cost);
      const keep: typeof list = [];
      for (const s of list) {
        if (keep.length >= 16) break;
        if (keep.every((q) => Math.hypot(q.cx - s.cx, q.cy - s.cy) >= 6 * k)) keep.push(s);
      }
      return keep;
    });
    const rest = cands.map((_, i) => cands.slice(i).reduce((t, c) => t + c[0].cost, 0)).concat(0);
    let best = Infinity;
    let budget = 20000;
    const cur: TagSpot[] = [];
    const search = (d: number, acc: number) => {
      if (d === cands.length) {
        if (acc < best) {
          best = acc;
          picks = [...cur];
        }
        return;
      }
      for (const s of cands[d]) {
        if (budget-- <= 0 || acc + s.cost + rest[d + 1] >= best) return;
        const c = acc + s.cost + cur.slice(0, d).reduce((t, o) => t + boxOverlap(padBox(s.shape, 2), o.shape), 0) * 200;
        if (c + rest[d + 1] >= best) continue;
        cur[d] = s;
        search(d + 1, c);
      }
    };
    search(0, 0);
  }

  geos.forEach((g, i) => {
    const { cx, cy, box, shape } = picks[i];
    // pointer toward the run
    const ux = -g.inw[0];
    const uy = -g.inw[1];
    const px = -uy;
    const py = ux;
    const apex: V2 = [cx + ux * tip, cy + uy * tip];
    const b1: V2 = [cx + ux * r * 0.35 + px * r * 0.82, cy + uy * r * 0.35 + py * r * 0.82];
    const b2: V2 = [cx + ux * r * 0.35 - px * r * 0.82, cy + uy * r * 0.35 - py * r * 0.82];
    sh.push(poly([apex, b1, b2], `fill="${pal.accent}"`));
    sh.push(`<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}" fill="${pal.accent}"/>`);
    sh.text({ x: cx, y: cy, text: runLetter(g.index), size: 10 * k, bold: true, fill: pal.onAccent });
    sh.blocks.push(crowded ? shape : box);
    sh.extend(box.x0, box.y0, box.x1, box.y1);
  });
}

function drawLegend(sh: Sheet, layout: AreaLayout, geos: RunGeo[], pal: Palette, k: number, left: number, avail: number, hatchId: string, plain = false) {
  const size = 10 * k;
  const items: Array<{ sw: (x: number, y: number) => string; text: string }> = [];
  const sw = 18 * k;
  const sh2 = 10 * k;
  const hasWall = geos.some((g) => !g.run.island);
  const hasCounter = geos.some((g) => g.run.counter);
  const uppers = geos.flatMap((g) => g.upper);
  const hasTall = geos.some((g) => g.floor.some((p) => p.kind === "tall"));
  if (hasWall) items.push({ sw: (x, y) => rect(x, y - sh2 / 2, sw, sh2, `fill="url(#${hatchId})" stroke="${pal.ink}" stroke-width="1"`), text: "Wall" });
  items.push({ sw: (x, y) => rect(x, y - sh2 / 2, sw, sh2, `fill="${pal.fill}" stroke="${pal.ink}" stroke-width="1"`), text: layout.kind === "paneling" ? "Panels" : "Cabinets" });
  if (layout.window)
    items.push({ sw: (x, y) => rect(x, y - sh2 / 2, sw, sh2, `fill="${pal.bg}" stroke="${pal.ink}" stroke-width="1"`) + line(x, y - 1.5, x + sw, y - 1.5, pal.ink2, 0.8) + line(x, y + 1.5, x + sw, y + 1.5, pal.ink2, 0.8), text: "Window" });
  if (hasCounter) items.push({ sw: (x, y) => rect(x, y - sh2 / 2, sw, sh2, `fill="${pal.counter}" stroke="${pal.ink}" stroke-width="1"`), text: "Countertop" });
  if (uppers.length) {
    const wall = uppers.some((p) => p.kind === "wall" || p.kind === "corner-wall");
    const hood = uppers.some((p) => p.kind === "hood");
    const shelves = uppers.some((p) => p.kind === "bookcase");
    const words = [wall ? "wall cabinets" : "", shelves ? "shelves" : "", hood ? "hood" : ""].filter(Boolean);
    const text = `Dashed: ${words.length > 1 ? words.slice(0, -1).join(", ") + " and " + words[words.length - 1] : words[0] || "items"} above`;
    items.push({ sw: (x, y) => rect(x, y - sh2 / 2, sw, sh2, `fill="none" stroke="${pal.ink2}" stroke-width="1" stroke-dasharray="4 2.5"`), text });
  }
  if (hasTall)
    items.push({
      sw: (x, y) => rect(x, y - sh2 / 2, sw, sh2, `fill="${pal.fill}" stroke="${pal.ink}" stroke-width="1"`) + line(x, y - sh2 / 2, x + sw, y + sh2 / 2, pal.faint, 1),
      text: "Tall cabinet",
    });
  items.push({
    sw: (x, y) => `<circle cx="${n(x + sw / 2)}" cy="${n(y)}" r="${n(7 * k)}" fill="${pal.accent}"/><text x="${n(x + sw / 2)}" y="${n(y + 3.2 * k)}" font-size="${n(9 * k)}" font-weight="700" text-anchor="middle" fill="${pal.onAccent}">A</text>`,
    text: "Letter of each front view",
  });

  let y = sh.y1 + 22 * k;
  let x = left;
  const gap = 18 * k;
  const rowH = 18 * k;
  for (const it of items) {
    const w = sw + 6 * k + textWidth(it.text, size);
    if (x > left && x + w > left + avail) {
      x = left;
      y += rowH;
    }
    sh.push(it.sw(x, y));
    sh.text({ x: x + sw + 6 * k, y, text: it.text, size, fill: pal.ink2, anchor: "start" });
    sh.extend(x, y - sh2 / 2, x + sw, y + sh2 / 2);
    x += w + gap;
  }

  // code key: what the letters on the cabinets mean
  const labels = layout.runs.flatMap((r) => r.pieces.map((p) => p.label));
  // plain drawings carry words, not codes; only "DW" (where "Dishwasher" does not fit) needs its key
  const key = plain ? (sh.texts.some((t) => t.text === "DW") ? [{ code: "DW", words: "dishwasher" }] : []) : codeKey(labels);
  if (key.length) {
    y += rowH + 2 * k;
    x = left;
    for (const { code, words } of key) {
      const wc = textWidth(code, size, true);
      const w = wc + 4 * k + textWidth(words, size);
      if (x > left && x + w > left + avail) {
        x = left;
        y += rowH - 2 * k;
      }
      sh.text({ x, y, text: code, size, fill: pal.ink, bold: true, anchor: "start" });
      sh.text({ x: x + wc + 4 * k, y, text: words, size, fill: pal.ink2, anchor: "start" });
      x += w + 14 * k;
    }
    // codes with sizes appear on shop drawings only
    const ex = plain ? undefined : labels.find((l) => /^(B|SB|DB|BC|V|CL[HSD]|LB|BR|BK|BN|DD|DK|TP|W)\d/.test(l));
    const num = ex?.match(/\d+/)?.[0];
    if (ex && num) {
      const w0 = parseInt(num.length > 2 ? num.slice(0, 2) : num, 10);
      const note = `Numbers in a code are inches, so ${ex} is ${w0} in wide.`;
      for (const l of wrapText(note, size, avail)) {
        y += rowH - 2 * k;
        sh.text({ x: left, y, text: l, size, fill: pal.ink2, anchor: "start" });
      }
    }
  }
}
