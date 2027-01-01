// Every piece of wood in a vanity and a mirror cabinet, as solids in the same space as the sink, the
// pipes and the drawers. The cut list, the side view and the tests all read this one list.
// x along the wall (0 = middle of the space), y up from the floor, z out from the finished wall.
import type { CabinetLayout } from "./cabinet";
import { BACK, frameX } from "./layout";
import { PIPE_W, pipeZone } from "./pipes";
import type { CabinetDesign, VanityDesign, VanityLayout } from "./types";

export interface Solid {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
}
export interface Part {
  name: string;
  group: "cabinet" | "base" | "stone frame" | "strips" | "mirror";
  /** The piece to cut, before any cutout: two sides, and how thick. */
  size: [number, number, string];
  solids: Solid[];
  note?: string;
  /** Fixed to the rail in front of it along its whole length. */
  glued?: boolean;
}

const RAIL_TOP = 5;
const RAIL_BOTTOM = 3;
const CHANNEL_RAIL = { deep: 1, thick: 0.5, down: 0.875 };
/** Longest run of a panel with nothing under its front edge. */
const SPAN = 48;
const CROSS_EVERY = 24;
const MIN_PIECE = 2;

/** Do two solids share space? Touching is fine. */
export const clash = (a: Solid, b: Solid, e = 0.011) =>
  Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > e && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > e && Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > e;

/** What is left of some solids after one cut. */
export function cutOut(list: Solid[], c: Solid): Solid[] {
  return list.flatMap((s) => {
    if (!clash(s, c, 1e-6)) return [s];
    const out: Solid[] = [];
    const rest = { ...s };
    for (const [lo, hi] of [["x0", "x1"], ["y0", "y1"], ["z0", "z1"]] as const) {
      if (c[lo] > rest[lo]) out.push({ ...rest, [hi]: c[lo] });
      if (c[hi] < rest[hi]) out.push({ ...rest, [lo]: c[hi] });
      rest[lo] = Math.max(rest[lo], c[lo]);
      rest[hi] = Math.min(rest[hi], c[hi]);
    }
    return out;
  });
}

/** A drawer box less its cuts, closed. */
export function boxSolids(b: { x0: number; x1: number; y0: number; y1: number; behind: number; length: number; cuts: Array<{ x0: number; x1: number; d: number }> }): Solid[] {
  let list: Solid[] = [{ x0: b.x0, x1: b.x1, y0: b.y0, y1: b.y1, z0: b.behind, z1: b.behind + b.length }];
  for (const c of b.cuts) list = cutOut(list, { x0: c.x0, x1: c.x1, y0: b.y0, y1: b.y1, z0: 0, z1: b.behind + c.d });
  return list;
}

/** The cut in the panel over an open bottom shelf, where the trap hangs through it. */
export const panelCut = (L: VanityLayout) => ({ w: 6, d: Math.ceil((pipeZone(L).fromWall + 2 - BACK) * 8 - 1e-6) / 8 });
/** How much of the top hanging rail is cut away over the pipes, from its lower edge up. 0: the pipes pass under it. */
export const railCut = (L: VanityLayout) => Math.max(0, pipeZone(L).y1 - (L.y1 - RAIL_TOP));
/** The bowl of an undermount sink passes here: the front rail is cut this wide. */
export const bowlCut = (w: number) => w + 2.5;

/** Cross pieces under the bottom, at most 24 apart, never under a sink where a pipe may come up. */
function crossAt(a: number, b: number, sinks: number[]): number[] {
  const free = (x: number) => sinks.every((s) => Math.abs(s - x) >= PIPE_W / 2 + 0.375);
  for (let n = Math.ceil((b - a) / CROSS_EVERY) - 1; n < 12; n++) {
    const at = Array.from({ length: n }, (_, i) => a + ((b - a) * (i + 1)) / (n + 1)).map((x) => {
      const s = sinks.find((q) => Math.abs(q - x) < PIPE_W / 2 + 0.375);
      return s === undefined ? x : s + (x <= s ? -1 : 1) * (PIPE_W / 2 + 0.375);
    });
    const stops = [a, ...at, b];
    if (at.every((x) => free(x) && x > a + 1 && x < b - 1) && stops.every((x, i) => !i || (x - stops[i - 1] <= CROSS_EVERY + 0.01 && x - stops[i - 1] > 1))) return at;
  }
  return [];
}

export function vanityParts(d: VanityDesign, L: VanityLayout): Part[] {
  const { t, D, y0, y1, cabX0, cabX1 } = L;
  const parts: Part[] = [];
  const z = pipeZone(L);
  const channel = d.handle === "channel";
  const standing = L.toeKick > 0;
  const back = D - t; // back of the fronts
  const add = (name: string, group: Part["group"], size: Part["size"], solids: Solid[], more: Partial<Part> = {}) => parts.push({ name, group, size, solids, ...more });
  const one = (x0: number, x1: number, a: number, b: number, z0: number, z1: number): Solid => ({ x0, x1, y0: a, y1: b, z0, z1 });
  const halves: Array<[number, number]> = L.split === null ? [[cabX0, cabX1]] : [[cabX0, L.split], [L.split, cabX1]];
  const pipes = L.sinks.map((s) => one(s.x - PIPE_W / 2, s.x + PIPE_W / 2, z.y0, z.y1, 0, BACK));

  // ends, to the floor when it stands, with the toe notch
  const foot = standing ? 0 : y0;
  for (const x of [cabX0, cabX1 - t]) {
    const end = [one(x, x + t, foot, y1, 0, D)];
    add("Ends", "cabinet", [D, y1 - foot, "3/4"], standing ? cutOut(end, one(x, x + t, 0, L.toeKick, D - 3, D)) : end);
  }

  for (const [a, b] of halves) {
    const [x0, x1] = [a + t, b - t];
    // bottom: flush with the front where an open shelf shows it, behind the fronts everywhere else
    const open = L.base ? [[x0, x1]] : L.bays.filter((q) => q.x0 >= x0 - 0.01 && q.x1 <= x1 + 0.01).map((q) => [Math.max(x0, q.x0 - t), Math.min(x1, q.x1 + t)]);
    add("Bottom", "cabinet", [x1 - x0, (open.length ? D : back) - BACK, "3/4"], [one(x0, x1, y0, y0 + t, BACK, back), ...open.map(([p, q]) => one(p, q, y0, y0 + t, back, D))]);
    let hang = [one(x0, x1, y1 - RAIL_TOP, y1, 0, 0.75)];
    if (railCut(L) > 0) for (const p of pipes) hang = cutOut(hang, { ...p, y0: y1 - RAIL_TOP });
    add("Hanging rail, top", "cabinet", [x1 - x0, RAIL_TOP, "3/4 plywood"], hang);
    if (!standing) add("Hanging rail, bottom", "cabinet", [x1 - x0, RAIL_BOTTOM, "3/4 plywood"], [one(x0, x1, y0, y0 + RAIL_BOTTOM, 0, 0.75)]);
    let sheet = [one(x0, x1, y0, y1, 0.75, BACK)];
    for (const p of pipes) sheet = cutOut(sheet, p);
    add("Back", "cabinet", [x1 - x0, y1 - y0, "1/4"], sheet);
    if (L.base) {
      const bays = L.bays.filter((q) => q.x0 >= x0 - 0.01 && q.x1 <= x1 + 0.01);
      let panel = [one(x0, x1, L.base.y1, L.base.y1 + t, BACK, back), ...bays.map((q) => one(Math.max(x0, q.x0 - t), Math.min(x1, q.x1 + t), L.base!.y1, L.base!.y1 + t, back, D))];
      const cut = panelCut(L);
      if (!z.hidden) for (const s of L.sinks) panel = cutOut(panel, one(s.x - cut.w / 2, s.x + cut.w / 2, 0, y1, 0, BACK + cut.d));
      add("Panel over the bottom shelf", "cabinet", [x1 - x0, (bays.length ? D : back) - BACK, "3/4"], panel);
      if (!standing && x1 - x0 > SPAN) add("Stiffener under the bottom", "cabinet", [x1 - x0, 1.5, "3/4"], [one(x0, x1, y0 - 1.5, y0, D - 2.75, D - 2)]);
    }
    if (standing) {
      // the two halves of the base meet at the joint
      const [k0, k1] = [a === cabX0 ? x0 : a, b === cabX1 ? x1 : b];
      add("Toe kick", "base", [k1 - k0, L.toeKick, "3/4"], [one(k0, k1, 0, L.toeKick, D - 3.75, D - 3)]);
      add("Back board of the base", "base", [k1 - k0, L.toeKick, "3/4 plywood"], [one(k0, k1, 0, L.toeKick, BACK, BACK + t)]);
      const at = crossAt(k0, k1, L.sinks.map((s) => s.x));
      if (a !== cabX0) at.unshift(k0 + t / 2);
      if (b !== cabX1) at.push(k1 - t / 2);
      for (const x of at) add("Cross pieces in the base", "base", [D - 3.75 - BACK - t, L.toeKick, "3/4 plywood"], [one(x - t / 2, x + t / 2, 0, L.toeKick, BACK + t, D - 3.75)]);
    }
  }

  for (const u of L.uprights) {
    const name = u.joint ? "Uprights at the joint" : u.open ? "Uprights beside open shelves" : "Uprights between fronts";
    const from = u.joint ? 0 : BACK;
    add(name, "cabinet", [u.z1 - from, u.y1 - u.y0, "3/4"], [one(u.x - t / 2, u.x + t / 2, u.y0, u.y1, from, u.z1)]);
  }

  // the finger channel: a rail 1 in behind the back of the fronts, over each row
  const zc = back - CHANNEL_RAIL.deep - CHANNEL_RAIL.thick;
  const rows = (x0: number, x1: number) => [...new Set(L.fronts.filter((f) => f.x0 < x1 && f.x1 > x0).map((f) => f.y1))].sort((a, b) => b - a);
  for (const o of L.openings) {
    const w = o.x1 - o.x0;
    if (channel) for (const y of rows(o.x0, o.x1)) add("Channel rails", "cabinet", [w, CHANNEL_RAIL.down + L.channel, "1/2"], [one(o.x0, o.x1, y - CHANNEL_RAIL.down, y + L.channel, zc, zc + CHANNEL_RAIL.thick)]);
    // under the front of the stone. Behind a channel it doubles the channel rail, and the bowl takes its middle.
    const high = channel ? CHANNEL_RAIL.down + L.channel : 2;
    const z0 = channel ? zc - t : L.apron ? back - 1.5 : back - 0.875;
    let rail = [one(o.x0, o.x1, y1 - high, y1, z0, z0 + t)];
    if (channel && d.sink === "undermount") for (const s of L.sinks) rail = cutOut(rail, one(s.x - bowlCut(s.w) / 2, s.x + bowlCut(s.w) / 2, 0, y1, 0, D));
    for (const r of rail) if (r.x1 - r.x0 >= MIN_PIECE) add("Front top rail", "cabinet", [r.x1 - r.x0, high, "3/4 plywood"], [r], { glued: channel });
  }
  // a fixed front needs something to screw to
  for (const f of L.fronts.filter((q) => q.kind === "fixed")) {
    const o = L.openings.find((q) => f.x0 < q.x1 && f.x1 > q.x0)!;
    const top = Math.min(f.y1 - 0.5, y1 - 2.25); // under the front top rail
    for (const x of [o.x0, o.x1 - t]) add("Cleats for the fixed front", "cabinet", [top - f.y0 - 0.875, 0.75, "3/4"], [one(x, x + t, f.y0 + 0.875, top, back - t, back)]);
  }

  for (const b of L.bays) {
    add("Top of the open shelves", "cabinet", [b.x1 - b.x0, D - BACK, "3/4"], [one(b.x0, b.x1, b.y1, b.y1 + t, BACK, D)]);
    for (const y of b.shelves) add("Open shelves", "cabinet", [b.x1 - b.x0, D - BACK - 0.375, "3/4"], [one(b.x0, b.x1, y - t / 2, y + t / 2, BACK, D - 0.375)]);
  }

  // a stone front stands 6 13/16 over the cabinet: a plywood frame carries the top and the sink
  if (L.apron) {
    const top = L.counterTop - 1.1875;
    const [f0, f1] = [frameX(cabX0, d.wallLeft, 1), frameX(cabX1, d.wallRight, -1)];
    const zf = D - 2.25;
    for (const [a, b] of L.split === null ? [[f0, f1]] : [[f0, L.split], [L.split, f1]])
      for (const [p, q] of [[0, t], [zf, zf + t]]) add("Frame boards", "stone frame", [b - a, top - y1, "3/4 plywood"], [one(a, b, y1, top, p, q)]);
    const at = [f0, f1 - t, ...L.sinks.flatMap((s) => [s.x - s.w / 2 - 1.1875 - 0.25 - t, s.x + s.w / 2 + 1.1875 + 0.25])].sort((p, q) => p - q);
    at.forEach((x, i) => {
      if (i && x - at[i - 1] < t - 0.01) return; // the end board already stands there
      add("Frame cross pieces", "stone frame", [zf - t, top - y1, "3/4 plywood"], [one(x, x + t, y1, top, t, zf)]);
    });
  }

  for (const [x0, x1] of [[-L.W / 2, cabX0], [cabX1, L.W / 2]]) {
    if (x1 - x0 < 0.01) continue;
    add("Scribe strip", "strips", [x1 - x0, y1 - (standing ? L.toeKick : y0), "3/4"], [one(x0, x1, standing ? L.toeKick : y0, y1, back, D)]);
    if (standing) add("Scribe strip at the toe kick", "strips", [x1 - x0, L.toeKick, "3/4"], [one(x0, x1, 0, L.toeKick, D - 3.75, D - 3)]);
  }
  return parts;
}

// ---------------------------------------------------------------- the mirror cabinet

/** The 1/2 plywood back is also what the cabinet hangs on. */
export const MIRROR_BACK = 0.5;
export const MIRROR_DOOR = 0.75;

/** y from the bottom of the mirror cabinet. Nothing for the lighted mirror: it has no box. */
export function mirrorParts(c: CabinetDesign, M: CabinetLayout): Part[] {
  if (M.led) return [];
  const t = 0.75;
  const parts: Part[] = [];
  const add = (name: string, size: Part["size"], s: Solid, note?: string) => parts.push({ name, group: "mirror", size, solids: [s], note });
  const { W, H } = M;
  const depth = c.depth;
  for (const x of [-W / 2, W / 2 - t]) add("Ends", [depth, H, "3/4"], { x0: x, x1: x + t, y0: 0, y1: H, z0: 0, z1: depth });
  for (const y of [0, H - t]) add("Top and bottom", [W - 1.5, depth, "3/4"], { x0: -W / 2 + t, x1: W / 2 - t, y0: y, y1: y + t, z0: 0, z1: depth });
  add("Back", [W - 1.5, H - 1.5, "1/2 plywood"], { x0: -W / 2 + t, x1: W / 2 - t, y0: t, y1: H - t, z0: 0, z1: MIRROR_BACK });
  for (const p of M.panels) {
    const up = p.y1 - p.y0 > p.x1 - p.x0;
    add(up ? "Uprights" : "Panel over the open shelf", up ? [p.y1 - p.y0, depth - MIRROR_BACK, "3/4"] : [p.x1 - p.x0, depth - MIRROR_BACK, "3/4"], { ...p, z0: MIRROR_BACK, z1: depth });
  }
  for (const b of M.bays) for (const y of b.shelves) add("Open shelves", [b.x1 - b.x0, depth - MIRROR_BACK - 0.25, "3/4"], { x0: b.x0, x1: b.x1, y0: y - t / 2, y1: y + t / 2, z0: MIRROR_BACK, z1: depth - 0.25 });
  // behind the doors: on pins, 1/16 short at each end
  const inside = depth - MIRROR_BACK - MIRROR_DOOR - 0.25;
  for (const r of M.rooms) {
    const n = Math.max(1, Math.round((r.y1 - r.y0) / 10) - 1);
    for (let i = 1; i <= n; i++) {
      const y = r.y0 + ((r.y1 - r.y0) * i) / (n + 1);
      add("Shelves behind the doors", [r.x1 - r.x0 - 0.125, inside, "3/4"], { x0: r.x0 + 0.0625, x1: r.x1 - 0.0625, y0: y - t / 2, y1: y + t / 2, z0: MIRROR_BACK, z1: MIRROR_BACK + inside });
    }
  }
  return parts;
}
