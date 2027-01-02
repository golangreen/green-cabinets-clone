// Price my plans 3D: countertop pieces from a layout (pure).
//
// Run-local frame: X along the run (0 at its start), Z out from the wall into
// the room (0 at the wall), Y up. Counters stop at freestanding ranges, run a
// little past finished ends, and never overlap at L and U corners (the run
// that owns the corner cabinet keeps the corner).

import type { AreaLayout, Run } from "@plans/types.ts";
import { standsThrough, stoveAt } from "@plans/spans.ts";

export const COUNTER_T = 1.25;
export const FRONT_OVERHANG = 1.5;
/** Island and peninsula tops overhang their cabinet faces 1 in (layout.ts ISLAND_FRONT; walkways are measured to it). */
export const ISLAND_FRONT = 1;
export const END_OVERHANG = 1.5;

export interface SinkCut {
  /** Center along the run (X) and out from the wall (Z), run inches. */
  cx: number;
  cz: number;
  w: number;
  d: number;
  kind: "kitchen" | "vanity";
}

export interface CounterSeg {
  run: number;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  /** Underside of the top (top of the cabinets), inches above the floor. */
  base: number;
  sinks: SinkCut[];
}

const LOWER_KINDS = new Set(["base", "drawer-base", "sink-base", "corner-base", "vanity", "dishwasher", "bench", "desk"]);

/** Plan point of run-local (X, Z). */
export function runToPlan(run: Pick<Run, "origin" | "angle">, X: number, Z: number): [number, number] {
  const a = (run.angle * Math.PI) / 180;
  const dx = Math.cos(a);
  const dy = Math.sin(a);
  return [run.origin[0] + dx * X - dy * Z, run.origin[1] + dy * X + dx * Z];
}

/** Run-local (X, Z) of a plan point. */
export function planToRun(run: Pick<Run, "origin" | "angle">, px: number, py: number): [number, number] {
  const a = (run.angle * Math.PI) / 180;
  const dx = Math.cos(a);
  const dy = Math.sin(a);
  const qx = px - run.origin[0];
  const qy = py - run.origin[1];
  return [qx * dx + qy * dy, -qx * dy + qy * dx];
}

/** Depth of the cabinets under a run's counter (24 in kitchens). */
export function cabinetDepth(run: Run): number {
  const lows = run.pieces.filter((p) => LOWER_KINDS.has(p.kind));
  return lows.length ? Math.max(...lows.map((p) => p.depth)) : 24;
}

function subtract(spans: Array<[number, number]>, cut: [number, number]): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const [a, b] of spans) {
    if (cut[1] <= a || cut[0] >= b) out.push([a, b]);
    else {
      if (cut[0] > a) out.push([a, cut[0]]);
      if (cut[1] < b) out.push([cut[1], b]);
    }
  }
  return out.filter(([a, b]) => b - a > 0.5);
}

export function counterSegments(layout: AreaLayout): CounterSeg[] {
  const segs: CounterSeg[] = [];
  // Corner owners first: their counter keeps the corner.
  const order = layout.runs
    .map((r, i) => ({ r, i, owner: r.pieces.some((p) => p.kind === "corner-base") ? 0 : 1 }))
    .sort((a, b) => a.owner - b.owner || a.i - b.i);
  for (const { r: run, i } of order) {
    if (!run.counter || run.counter.to - run.counter.from < 1) continue;
    const cab = cabinetDepth(run);
    let z0 = 0;
    let z1 = run.counter.depth;
    if (run.island) {
      z1 = cab + ISLAND_FRONT;
      z0 = Math.min(-FRONT_OVERHANG, z1 - run.counter.depth);
    }
    let x0 = run.counter.from;
    let x1 = run.counter.to;
    if (run.finishedEnds.includes("start") && !stoveAt(run, "start") && x0 <= 0.5) x0 = -END_OVERHANG;
    if (run.finishedEnds.includes("end") && !stoveAt(run, "end") && x1 >= run.length - 0.5) x1 = run.length + END_OVERHANG;
    const under = run.pieces.filter((p) => LOWER_KINDS.has(p.kind) && p.x < x1 && p.x + p.width > x0);
    const base = under.length ? Math.max(...under.map((p) => p.elevation + p.height)) : 34.5;
    let spans: Array<[number, number]> = [[x0, x1]];
    // a kitchen that follows a plan: the top also stops at a fridge or a tall cabinet between two counters, and at bare floor
    for (const p of run.pieces) if (p.kind === "range" || (layout.drawn && standsThrough(p))) spans = subtract(spans, [p.x, p.x + p.width]);
    for (const [from, to] of run.gaps || []) spans = subtract(spans, to - from > 6 ? [from + 1, to - 1] : [from, to]);
    for (let [a, b] of spans) {
      // trim against counters already placed (L and U corners)
      for (const t of segs) {
        const other = layout.runs[t.run];
        const pts = [
          runToPlan(other, t.x0, t.z0),
          runToPlan(other, t.x1, t.z0),
          runToPlan(other, t.x0, t.z1),
          runToPlan(other, t.x1, t.z1),
        ].map(([px, py]) => planToRun(run, px, py));
        const tx0 = Math.min(...pts.map((p) => p[0]));
        const tx1 = Math.max(...pts.map((p) => p[0]));
        const tz0 = Math.min(...pts.map((p) => p[1]));
        const tz1 = Math.max(...pts.map((p) => p[1]));
        const zOverlap = Math.min(z1, tz1) - Math.max(z0, tz0);
        const xOverlap = Math.min(b, tx1) - Math.max(a, tx0);
        if (zOverlap <= 0.5 || xOverlap <= 0.01) continue;
        if (tx0 <= a + 0.5) a = Math.max(a, tx1);
        else if (tx1 >= b - 0.5) b = Math.min(b, tx0);
      }
      if (b - a < 1) continue;
      segs.push({ run: i, x0: a, x1: b, z0, z1, base, sinks: [] });
    }
    // sinks
    const mine = segs.filter((s) => s.run === i);
    const cuts: SinkCut[] = [];
    for (const p of run.pieces) {
      if (p.kind !== "sink-base") continue;
      const w = Math.max(18, Math.min(30, p.width - 6));
      const d = 16;
      cuts.push({ cx: p.x + p.width / 2, cz: z1 - 3.5 - d / 2, w, d, kind: "kitchen" });
    }
    if (layout.kind === "vanity") {
      const centers = run.sinks?.length ? run.sinks : [run.length / 2];
      const each = run.length / centers.length;
      const w = Math.max(12, Math.min(18, each * 0.5));
      const d = Math.max(10, Math.min(13, cab - 7));
      for (const c of centers) cuts.push({ cx: c, cz: z1 - 3 - d / 2, w, d, kind: "vanity" });
    }
    for (const c of cuts) {
      const s = mine.find((m) => c.cx - c.w / 2 > m.x0 + 1 && c.cx + c.w / 2 < m.x1 - 1);
      if (s) s.sinks.push(c);
    }
  }
  return segs;
}

/**
 * Where the stools stand along an island, peninsula or bar, in run inches. Empty when the run has no seats
 * or its counter does not reach far enough past the cabinets for knees. The 3D view and the floor plan both
 * use this, so they always show the same stools.
 */
export function stoolSpots(layout: AreaLayout, runIndex: number, segs: CounterSeg[] = counterSegments(layout)): number[] {
  const run = layout.runs[runIndex];
  const seg = segs.find((s) => s.run === runIndex);
  if (!run?.island || !run.seats || !seg) return [];
  if (-seg.z0 < (layout.kind === "bar" ? 4 : 9)) return [];
  const span = seg.x1 - seg.x0;
  const n = Math.max(2, Math.min(6, Math.floor(span / 26)));
  return Array.from({ length: n }, (_, k) => seg.x0 + (span * (k + 0.5)) / n);
}
