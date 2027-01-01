// Where every part of the vanity goes, as the shop would build it. One source for the 3D, the
// shop sheet and the tests. x runs along the wall (0 = middle), y up from the finished floor,
// z out from the finished wall. Numbers from the shop spec (Blum 563H slides, Kohler K-20000
// bowl, 1 1/4 in P-trap, NYC Plumbing Code 405.3.1 and 1002.3).
import { APRON_T, SCRIBE, SINK_EDGE, SINK_TO_SINK, SINK_TO_WALL, STONE_T, TOE_KICK, splits, styleOf } from "./rules";
import type { DrawerBox, FrontPart, Notch, Rect, ShelfBay, SinkPlace, Upright, VanityDesign, VanityLayout } from "./types";

export const PANEL = 0.75;
export const JOINT = 0.125;
export const CHANNEL = 1;
/** The 1/4 back and the 3/4 hanging rails behind it: the inside of the cabinet starts here. */
export const BACK = 1;
/** Over this a cabinet does not go in an elevator in one piece. */
export const TWO_PIECES_OVER = 84;
const SLIDE_SIDE = 0.40625; // opening minus this = outside width of the drawer box
const BOX_SIDE = 0.625;
const BOX_UNDER = 0.5625;
export const SLIDES: Array<[length: number, needs: number]> = [[21, 21.9375], [18, 18.90625], [15, 15.90625], [12, 12.90625], [9, 10.46875]];
export const BOWL_FULL = { w: 17.625, d: 13.125, h: 7.3125 };
export const BOWL_SMALL = { w: 14, d: 11, h: 7 };
const BOWL_WALL = 0.5;
const CLEAR = 0.75;
const RIM = 3.75; // front edge of the stone to the sink cutout
const RIM_MIN = 3.375; // closer, and the bowl touches the rail behind the finger channel
const RIM_STONE = 4.125; // a stone sink also clears the front board of the frame under it
const FAUCET_ROOM = 4.125; // wall to the inside of the bowl: the faucet hole, its nut and 1 1/8 in of stone
const FAUCET_ROOM_STONE = 4.5; // the same with the 3 cm wall of a stone sink
const STONE_WALL = 1.1875;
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
    const split = splits(d.style, clear);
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
  // a wall at a side: the cabinet is a little smaller than the space, a loose strip fills the gap
  const scribeLeft = d.wallLeft ? SCRIBE : 0;
  const scribeRight = d.wallRight ? SCRIBE : 0;
  const [cabX0, cabX1] = [-W / 2 + scribeLeft, W / 2 - scribeRight];
  const [xl, xr] = [cabX0 + t, cabX1 - t];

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

  // the open shelf under the drawers: 8 in clear. Over it one row of drawers, two when it stands on the floor
  let base: Rect | null = null;
  let fy0 = y0;
  let rows: number = style.rows;
  if (d.openBase) {
    base = { x0: xl, x1: xr, y0: y0 + t, y1: y0 + t + 8 };
    fy0 = base.y1;
    rows = d.mount === "standing" ? Math.min(2, style.rows) : 1;
    for (const b of bays) {
      b.y0 = base.y1 + t;
      b.shelves = shelvesIn(b.y0, b.y1);
    }
  }
  if (d.mount === "standing" && H > 26 && rows === 2 && !d.openBase) rows = 3;

  // front heights, top row first
  const free = y1 - fy0 - rows * channel;
  let heights: number[];
  if (rows === 2 && d.rowSplit === "deep-bottom" && free >= 17) heights = [8, dn8(free - 8)];
  else if (rows === 3) {
    const top = 7;
    heights = [top, dn8((free - top) / 2), dn8((free - top) / 2)];
  } else heights = Array.from({ length: rows }, () => dn8(free / rows));
  // what the eighths leave goes to the top front, so the gap over it is the same as the others
  heights[0] += free - heights.reduce((s, h) => s + h, 0);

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
    // each over its own bank. One wall moves the cabinet a little, so the two sides are worked out apart.
    const first = Math.max(SINK_TO_WALL - W / 2, Math.min(-SINK_TO_SINK / 2, mid(cols[0])));
    const last = Math.min(W / 2 - SINK_TO_WALL, Math.max(SINK_TO_SINK / 2, mid(cols[cols.length - 1])));
    centers = spans.length > 1 || d.shelf === "both" ? [mid(cols[0]), mid(cols[cols.length - 1])] : [first, last];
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

  // fronts run from end to end and meet over the uprights. Taken before a joint needs its room.
  const edges = cols.map((c, col) => {
    const first = col === 0 || spanOf[col - 1] !== spanOf[col];
    const last = col === cols.length - 1 || spanOf[col + 1] !== spanOf[col];
    return [first ? c[0] + JOINT : c[0] - t / 2 + JOINT / 2, last ? c[1] - JOINT : c[1] + t / 2 - JOINT / 2] as const;
  });

  // over 84 in the cabinet comes apart at the upright nearest the middle: two uprights there, bolted together
  const byBay = (x: number) => bays.some((b) => Math.abs(b.x0 - x - t / 2) < 0.01 || Math.abs(b.x1 - x + t / 2) < 0.01);
  const floorUp = (base ? base.y1 : y0) + t;
  let split: number | null = null;
  const uprights: Upright[] = dividers.map((x) => ({ x, y0: floorUp, y1, z1: byBay(x) ? D : D - t, open: byBay(x), joint: false }));
  if (cabX1 - cabX0 > TWO_PIECES_OVER && uprights.length) {
    const u = uprights.reduce((best, q) => (Math.abs(q.x) < Math.abs(best.x) - 0.01 ? q : best));
    const l = cols.find((c) => Math.abs(c[1] - u.x + t / 2) < 0.01);
    const r = cols.find((c) => Math.abs(c[0] - u.x - t / 2) < 0.01);
    // the drawers give the room, never the open shelf
    split = l && r ? u.x : l ? u.x - t / 2 : u.x + t / 2;
    if (l) l[1] = split - t;
    if (r) r[0] = split + t;
    const pair = [split - t / 2, split + t / 2].map((x): Upright => {
      const open = u.open && Math.abs(x - u.x) < 0.01;
      return { x, y0, y1, z1: open ? D : D - t, open, joint: true };
    });
    uprights.splice(uprights.indexOf(u), 1, ...pair);
  }
  uprights.sort((p, q) => p.x - q.x);

  const overFront = 0.5;
  const depth = D + overFront;
  const colOf = (x: number) => cols.find(([p, q]) => x >= p && x <= q) ?? cols[0];
  const sinkCol = colOf(centers[0]);
  const doorsUnder = d.style === "doors" || d.style === "doors-drawers";
  const under = d.sink === "undermount";
  const deck = d.faucet === "deck";
  const cutFor = (w: number) => up8(w + 2 * BOWL_WALL + 2 * CLEAR);
  /** What stays of a drawer beside a cut this wide, on its narrow side. */
  const wingOf = (x: number, cut: number) => {
    const [a, b] = colOf(x);
    return Math.min(x - cut / 2 - a, b - x - cut / 2) - SLIDE_SIDE / 2 - 2 * BOX_SIDE;
  };
  // the big bowl where it still leaves a drawer on both sides
  const full = (D >= 20.5 || !deck) && (doorsUnder ? sinkCol[1] - sinkCol[0] >= 24.5 : centers.every((x) => wingOf(x, cutFor(BOWL_FULL.w)) >= WING));
  const bowl = d.sink === "vessel" ? { w: 15, d: 15, h: 0 } : d.sink === "stone" ? { w: 0, d: 13, h: 0 } : full ? BOWL_FULL : BOWL_SMALL;
  const vesselD = Math.min(15, D - (deck ? 5 : 3), sinkCol[1] - sinkCol[0]);
  // a shallow vanity: the bowl moves forward, so the faucet hole keeps its stone
  const rim = d.sink === "stone" ? RIM_STONE : deck ? Math.min(RIM, Math.max(RIM_MIN, depth - FAUCET_ROOM - bowl.d)) : RIM;
  const stoneD = Math.min(13, dn8(depth - rim - (deck ? FAUCET_ROOM_STONE : t + STONE_WALL + 0.125)));
  const bd = d.sink === "vessel" ? vesselD : d.sink === "stone" ? stoneD : bowl.d;
  const fromWall = d.sink === "vessel" ? depth - Math.max(1.5, (depth - vesselD) * 0.3) - vesselD / 2 : depth - rim - bd / 2;
  // a stone sink stays inside the frame that carries it
  const roomAt = (x: number) => Math.min(x - frameX(cabX0, d.wallLeft, 1), frameX(cabX1, d.wallRight, -1) - x) - STONE_WALL - t - 0.25;
  const stoneW = Math.floor(Math.min(stoneBowl(W, d.sinks), ...centers.map((x) => 2 * roomAt(x))) * 2 + 1e-6) / 2;
  const sinks: SinkPlace[] = centers.map((x) => ({ x, z: fromWall, w: d.sink === "vessel" ? vesselD : d.sink === "stone" ? stoneW : bowl.w, d: bd, h: bowl.h }));

  // the drain: low enough for the bowl, high enough to keep the trap inside the cabinet
  const high = y1 - bowl.h - DRAIN_UNDER_BOWL;
  const low = (base ? base.y1 : y0) + t + TRAP_DROP + 0.25;
  const at = Math.min(high, Math.max(Math.min(low, high), y1 - 12.9375));
  const drain = { fromWall, low, high, at, trapBottom: at - TRAP_DROP };

  // slides: as long as fits; over a sink the box also stays clear of the water valves
  const inside = D - t - BACK;
  const sinkL = (SLIDES.find(([l, need]) => inside >= need && D - t - l >= VALVES) ?? [9])[0];
  const plainL = (SLIDES.find(([, need]) => inside >= need) ?? [9])[0];
  const behind = D - t - sinkL;

  const fronts: FrontPart[] = [];
  cols.forEach((c, col) => {
    const [x0, x1] = edges[col];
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
    const by0 = r.y0 + (bottomRow ? t : 0.25) + BOX_UNDER;
    const bh = Math.max(3, Math.min(h >= 9 ? 6 : 4, Math.floor(h - 1.75)));
    const [bx0, bx1] = [c[0] + SLIDE_SIDE / 2, c[1] - SLIDE_SIDE / 2];
    const notches: Notch[] = [];
    for (const s of over) {
      if (under && by0 + bh > y1 - s.h - 0.5) {
        const w = cutFor(s.w);
        if (wingOf(s.x, w) < WING) return null;
        notches.push({ around: "bowl", x: s.x, w, d: Math.min(length - 1.25, up8(fromWall + s.d / 2 + BOWL_WALL + 0.5 - behind)) });
      } else if (by0 + bh > drain.trapBottom && by0 < y1 - s.h) {
        notches.push({ around: "trap", x: s.x, w: TRAP_NOTCH, d: Math.min(length - 1.25, up8(fromWall + 2 - behind)) });
      }
    }
    return { x0: bx0, x1: bx1, y0: by0, y1: by0 + bh, length, notches };
  }

  return {
    W,
    H,
    D,
    y0,
    y1,
    cabX0,
    cabX1,
    scribeLeft,
    scribeRight,
    split,
    t,
    counterT,
    counterTop,
    overFront,
    overLeft: d.wallLeft ? 0 : 0.25,
    overRight: d.wallRight ? 0 : 0.25,
    toeKick,
    fronts,
    bays,
    base,
    dividers: uprights.map((u) => u.x),
    uprights,
    openings: cols.map(([x0, x1]) => ({ x0, x1 })),
    channel,
    sinks,
    apron,
    drain,
  };
}

/** End of the plywood frame in a stone front: behind the stone at an open end, at the end of the cabinet by a wall. */
export const frameX = (end: number, wall: boolean, inward: 1 | -1) => (wall ? end : end + inward);

/** What is really on a vanity. A style name can say two drawers where the size has one. */
export interface FrontCount {
  drawers: number;
  doors: number;
  /** Fronts that do not open: the sink is behind them. */
  fixedFronts: number;
  /** Open places for towels: each open column, and the open shelf at the bottom. */
  openShelves: number;
}
export function countFronts(d: VanityDesign): FrontCount {
  if (d.piece === "cabinet") return { drawers: 0, doors: 0, fixedFronts: 0, openShelves: 0 };
  const L = layoutVanity(d);
  const n = (kind: FrontPart["kind"]) => L.fronts.filter((f) => f.kind === kind).length;
  return { drawers: n("drawer"), doors: n("door"), fixedFronts: n("fixed"), openShelves: L.bays.length + (L.base ? 1 : 0) };
}

/** How many handles one vanity takes: one on every front, two round ones on a drawer over 30 wide. Push to open: one on every front that opens. */
export function handleCount(d: VanityDesign): number {
  if (d.piece === "cabinet" || d.handle === "channel") return 0;
  const { fronts } = layoutVanity(d);
  if (d.handle === "push") return fronts.filter((f) => f.kind !== "fixed").length;
  return fronts.reduce((n, f) => n + (d.handle === "knob" && f.kind !== "door" && f.x1 - f.x0 > 30 ? 2 : 1), 0);
}

/** Width of a sink carved in a stone front. */
function stoneBowl(W: number, sinks: number): number {
  return Math.min(sinks === 2 ? W / 2 - 8 : W - 14, sinks === 2 ? 26 : 30);
}
