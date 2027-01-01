// Where every part of the vanity goes, as the shop would build it. One source for the 3D, the
// shop sheet and the tests. x runs along the wall (0 = middle), y up from the finished floor,
// z out from the finished wall. Numbers from the shop spec (Blum 563H slides, Kohler K-20000
// bowl, 1 1/4 in P-trap, NYC Plumbing Code 405.3.1 and 1002.3).
import { APRON_T, SINK_EDGE, SINK_TO_SINK, SINK_TO_WALL, STONE_T, TOE_KICK, styleOf } from "./rules";
import type { DrawerBox, FrontPart, Notch, Rect, ShelfBay, SinkPlace, VanityDesign, VanityLayout } from "./types";

export const PANEL = 0.75;
export const JOINT = 0.125;
export const CHANNEL = 1;
const SLIDE_SIDE = 0.40625; // opening minus this = outside width of the drawer box
const BOX_SIDE = 0.625;
const BOX_UNDER = 0.5625;
const SLIDES: Array<[length: number, needs: number]> = [[21, 21.9375], [18, 18.90625], [15, 15.90625], [12, 12.90625], [9, 10.46875]];
export const BOWL_FULL = { w: 17.625, d: 13.125, h: 7.3125 };
export const BOWL_SMALL = { w: 14, d: 11, h: 7 };
const BOWL_WALL = 0.5;
const CLEAR = 0.75;
const RIM = 3.75; // front edge of the stone to the sink cutout
const TRAP_DROP = 5.3; // drain center to the lowest point of the trap
const DRAIN_UNDER_BOWL = 3.25;
const TRAP_NOTCH = 6;
const VALVES = 4;
const WING = 2.5; // smallest useful pocket beside the bowl

const dn8 = (v: number) => Math.floor(v * 8 + 1e-6) / 8;
const up8 = (v: number) => Math.ceil(v * 8 - 1e-6) / 8;

/** Clear openings of the drawer banks inside one span, left to right. */
function banks(d: VanityDesign, x0: number, x1: number): Array<[number, number]> {
  const clear = x1 - x0;
  const p = PANEL;
  let w: number[];
  if (d.style === "six-drawer") {
    const inner = clear - 2 * p;
    const outer = Math.max(28.5, (inner * 1.3) / 3.6);
    w = [outer, inner - 2 * outer, outer];
  } else if (d.style === "doors-drawers") {
    const inner = clear - 2 * p;
    const outer = Math.max(24.5, inner / 3);
    w = [outer, inner - 2 * outer, outer];
  } else {
    const split = d.style === "four-drawer" ? clear >= 44 : d.style === "stone-apron" ? clear > 47 : clear > 46.6;
    // one stone sink in the middle: three drawers, so its pipe never comes down on an upright
    const n = !split ? 1 : d.style === "stone-apron" && d.sinks === 1 && d.sinkSide === "center" ? 3 : 2;
    w = Array.from({ length: n }, () => (clear - (n - 1) * p) / n);
  }
  let x = x0;
  return w.map((c) => {
    const a = x;
    x += c + p;
    return [a, a + c];
  });
}

export function layoutVanity(d: VanityDesign): VanityLayout {
  const t = PANEL;
  const style = styleOf(d.style);
  const { width: W, height: H, depth: D } = d;
  const apron = d.style === "stone-apron";
  const counterT = apron ? APRON_T : STONE_T;
  const toeKick = d.mount === "standing" ? TOE_KICK : 0;
  const counterTop = d.counterHeight;
  const y1 = counterTop - counterT;
  const y0 = y1 - H;
  const channel = d.handle === "channel" ? CHANNEL : JOINT;
  const [xl, xr] = [-W / 2 + t, W / 2 - t];

  // open shelf bays first, drawers take the rest
  const bays: ShelfBay[] = [];
  const dividers: number[] = [];
  const sw = d.shelfWidth;
  const shelvesIn = (a: number, b: number) => {
    const n = Math.max(1, Math.round((b - a) / 10) - 1);
    return Array.from({ length: n }, (_, i) => a + ((b - a) * (i + 1)) / (n + 1));
  };
  const bay = (x0: number, x1: number) => bays.push({ x0, x1, y0: y0 + t, y1: y1 - t, shelves: shelvesIn(y0 + t, y1 - t) });
  let spans: Array<[number, number]> = [[xl, xr]];
  if (d.shelf === "left" || d.shelf === "both") {
    bay(xl, xl + sw);
    dividers.push(xl + sw + t / 2);
    spans = [[xl + sw + t, xr]];
  }
  if (d.shelf === "right" || d.shelf === "both") {
    bay(xr - sw, xr);
    dividers.push(xr - sw - t / 2);
    spans = [[spans[0][0], xr - sw - t]];
  }
  if (d.shelf === "middle") {
    bay(-sw / 2, sw / 2);
    dividers.push(-sw / 2 - t / 2, sw / 2 + t / 2);
    spans = [
      [xl, -sw / 2 - t],
      [sw / 2 + t, xr],
    ];
  }

  // the open shelf under the drawers: 8 in clear, and one row of drawers over it
  let base: Rect | null = null;
  let fy0 = y0;
  let rows: number = style.rows;
  if (d.openBase) {
    base = { x0: xl, x1: xr, y0: y0 + t, y1: y0 + t + 8 };
    fy0 = base.y1;
    rows = 1;
    for (const b of bays) {
      b.y0 = base.y1 + t;
      b.shelves = shelvesIn(b.y0, b.y1);
    }
  }
  if (d.mount === "standing" && H > 26 && rows === 2) rows = 3;

  // front heights, top row first
  const free = y1 - fy0 - rows * channel;
  let heights: number[];
  if (rows === 2 && d.rowSplit === "deep-bottom" && free >= 17) heights = [8, dn8(free - 8)];
  else if (rows === 3) {
    const top = 7;
    heights = [top, dn8((free - top) / 2), dn8((free - top) / 2)];
  } else heights = Array.from({ length: rows }, () => dn8(free / rows));

  const cols: Array<[number, number]> = [];
  const spanOf: number[] = [];
  spans.forEach(([a, b], i) => {
    const list = spans.length > 1 ? [[a, b] as [number, number]] : banks(d, a, b);
    list.forEach((c, k) => {
      cols.push(c);
      spanOf.push(i);
      if (k) dividers.push(c[0] - t / 2);
    });
  });

  // sinks: over the middle of a bank, never over the joint between two
  const mid = (c: [number, number]) => (c[0] + c[1]) / 2;
  let centers: number[];
  if (d.sinks === 2) {
    const e = Math.max(SINK_TO_WALL, Math.min((W - SINK_TO_SINK) / 2, mid(cols[0]) + W / 2));
    centers = spans.length > 1 || d.shelf === "both" ? [mid(cols[0]), mid(cols[cols.length - 1])] : [-W / 2 + e, W / 2 - e];
    if (d.shelf === "both" || d.shelf === "left" || d.shelf === "right") {
      // 30 in apart, as near the middle of each half as the ends and the walls allow
      const [a, b] = spans[0];
      const lo = Math.max(a + SINK_EDGE, d.wallLeft ? -W / 2 + SINK_TO_WALL : -W);
      const hi = Math.min(b - SINK_EDGE, d.wallRight ? W / 2 - SINK_TO_WALL : W);
      const gap = Math.min(hi - lo, Math.max(SINK_TO_SINK, (b - a) / 2));
      const c = Math.min(hi - gap / 2, Math.max(lo + gap / 2, (a + b) / 2));
      centers = [c - gap / 2, c + gap / 2];
    }
  } else if (apron && d.sinkSide === "center") centers = [mid(cols[(cols.length - 1) / 2])];
  else if (cols.length % 2 === 1 && d.sinkSide === "center") centers = [mid(cols[cols.length === 3 ? 0 : (cols.length - 1) / 2])];
  else centers = [mid(d.sinkSide === "right" ? cols[cols.length - 1] : cols[0])];
  // 15 in from a side wall, as far as the drawers under the sink allow
  const keepIn = (c: number) => {
    const [a, b] = cols.find(([p, q]) => c >= p - 1 && c <= q + 1) ?? cols[0];
    const e = Math.min(SINK_EDGE, (b - a) / 2);
    let x = c;
    if (d.wallLeft) x = Math.max(x, -W / 2 + SINK_TO_WALL);
    if (d.wallRight) x = Math.min(x, W / 2 - SINK_TO_WALL);
    return Math.min(b - e, Math.max(a + e, x));
  };
  if (d.sinks === 1 && !apron) centers = centers.map(keepIn);

  const overFront = 0.5;
  const sinkCol = cols.find(([a, b]) => centers[0] >= a && centers[0] <= b) ?? cols[0];
  const doorsUnder = d.style === "doors" || d.style === "doors-drawers";
  const under = d.sink === "undermount";
  const full = (D >= 20.5 || d.faucet === "wall") && sinkCol[1] - sinkCol[0] >= (doorsUnder ? 24.5 : 28);
  const bowl = d.sink === "vessel" ? { w: 15, d: 15, h: 0 } : d.sink === "stone" ? { w: 0, d: 13, h: 0 } : full ? BOWL_FULL : BOWL_SMALL;
  const vesselD = Math.min(15, D - (d.faucet === "wall" ? 3 : 5), sinkCol[1] - sinkCol[0]);
  const depth = D + overFront;
  const bd = d.sink === "vessel" ? vesselD : bowl.d;
  const fromWall = d.sink === "vessel" ? depth - Math.max(1.5, (depth - vesselD) * 0.3) - vesselD / 2 : depth - RIM - bd / 2;
  const sinks: SinkPlace[] = centers.map((x) => ({ x, z: fromWall, w: d.sink === "vessel" ? vesselD : d.sink === "stone" ? stoneBowl(W, d.sinks) : bowl.w, d: bd, h: bowl.h }));

  // the drain: low enough for the bowl, high enough to keep the trap inside the cabinet
  const high = y1 - bowl.h - DRAIN_UNDER_BOWL;
  const low = (base ? base.y1 : y0) + t + TRAP_DROP + 0.25;
  const at = Math.min(high, Math.max(Math.min(low, high), y1 - 12.9375));
  const drain = { fromWall, low, high, at, trapBottom: at - TRAP_DROP };

  // slides: as long as fits; over a sink the box also stays clear of the water valves
  const inside = D - 1.5;
  const sinkL = (SLIDES.find(([l, need]) => inside >= need && D - t - l >= VALVES) ?? [9])[0];
  const plainL = (SLIDES.find(([, need]) => inside >= need) ?? [9])[0];
  const behind = D - t - sinkL;

  const fronts: FrontPart[] = [];
  cols.forEach((c, col) => {
    const first = col === 0 || spanOf[col - 1] !== spanOf[col];
    const last = col === cols.length - 1 || spanOf[col + 1] !== spanOf[col];
    const x0 = first ? c[0] + JOINT : c[0] - t / 2 + JOINT / 2;
    const x1 = last ? c[1] - JOINT : c[1] + t / 2 - JOINT / 2;
    const doors = d.style === "doors" || (d.style === "doors-drawers" && col !== 1);
    if (doors) {
      const n = x1 - x0 > 21 ? 2 : 1;
      const w = (x1 - x0 - JOINT * (n - 1)) / n;
      for (let i = 0; i < n; i++) {
        const a = x0 + i * (w + JOINT);
        fronts.push({ kind: "door", row: 0, col: fronts.length, x0: a, x1: a + w, y0: fy0, y1: y1 - channel, hinge: n === 1 ? (col === 2 ? "right" : "left") : i ? "right" : "left", box: null });
      }
      return;
    }
    let y = fy0 + heights.reduce((s, h) => s + h + channel, 0);
    heights.forEach((h, row) => {
      y -= channel;
      const r: Rect = { x0, x1, y0: y - h, y1: y };
      y -= h;
      const over = sinks.filter((s) => s.x > c[0] - 4 && s.x < c[1] + 4);
      const box = drawerBox(c, r, over, row === rows - 1);
      fronts.push({ kind: box ? "drawer" : "fixed", row, col, ...r, box });
    });
  });

  /** The box behind one front, cut around the bowl or the trap. null = a fixed front. */
  function drawerBox(c: [number, number], r: Rect, over: SinkPlace[], bottomRow: boolean): DrawerBox | null {
    const h = r.y1 - r.y0;
    const sinkRow = over.length > 0;
    const length = sinkRow ? sinkL : plainL;
    const by0 = r.y0 + (bottomRow && !base ? t : 0.25) + BOX_UNDER;
    const bh = Math.max(3, Math.min(h >= 9 ? 6 : 4, Math.floor(h - 1.75)));
    const [bx0, bx1] = [c[0] + SLIDE_SIDE / 2, c[1] - SLIDE_SIDE / 2];
    const notches: Notch[] = [];
    for (const s of over) {
      if (under && by0 + bh > y1 - s.h - 0.5) {
        const w = up8(s.w + 2 * BOWL_WALL + 2 * CLEAR);
        const wing = Math.min(s.x - w / 2 - bx0, bx1 - s.x - w / 2) - 2 * BOX_SIDE;
        if (wing < WING) return null;
        notches.push({ around: "bowl", x: s.x, w, d: Math.min(length - 1.25, up8(fromWall + s.d / 2 + BOWL_WALL + 0.5 - behind)) });
      } else if (by0 + bh > drain.trapBottom && by0 < y1 - s.h) {
        notches.push({ around: "trap", x: s.x, w: TRAP_NOTCH, d: Math.min(length - 1.25, up8(fromWall + 2 - behind)) });
      }
    }
    return { x0: bx0, x1: bx1, y0: by0, y1: by0 + bh, length, notches };
  }

  return { W, H, D, y0, y1, t, counterT, counterTop, overFront, overLeft: d.wallLeft ? 0 : 0.25, overRight: d.wallRight ? 0 : 0.25, toeKick, fronts, bays, base, dividers, channel, sinks, apron, drain };
}

/** Width of a sink carved in a stone front. */
function stoneBowl(W: number, sinks: number): number {
  return Math.min(sinks === 2 ? W / 2 - 8 : W - 14, sinks === 2 ? 26 : 30);
}
