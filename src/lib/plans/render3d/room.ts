// Price my plans 3D: the room around the cabinets (pure, no three.js).
//
// A rectangle on the plan (world x = plan x, world z = plan y): the sides
// behind wall runs are the real cabinet walls; every other side sits a little
// past the cabinets (36 in past open run ends), so a galley or a bar never
// fades into fog. The camera stands outside one side and sees through it.

import type { AreaLayout, Run } from "@plans/types.ts";
import { runToPlan } from "./counters";

export interface RoomRect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** Wall height: the area's ceiling (96 in default), never lower than the tallest piece. */
  height: number;
  /** Sides that are real walls: behind cabinets, or given by the customer (the others just close the room past the cabinets). */
  walls: Array<"x0" | "x1" | "z0" | "z1">;
}

/** Margin past the cabinets on sides without a cabinet wall. */
export const END_WALL = 36;
const SINGLE_WALL = 48;

/** Footprint of one run on the plan, inches: [x0, z0, x1, z1]. */
export function runFootprint(run: Run): [number, number, number, number] {
  const xs = run.pieces.flatMap((p) => [p.x, p.x + p.width]);
  const X0 = Math.min(0, ...xs) - 1.5;
  const X1 = Math.max(run.length, ...xs) + 1.5;
  const deep = Math.max(0, ...run.pieces.map((p) => p.depth), run.counter && !run.island ? run.counter.depth : 0);
  let Z0 = 0;
  let Z1 = deep;
  if (run.island) {
    const cab = Math.max(24, ...run.pieces.map((p) => p.depth));
    Z1 = cab + 1.5;
    const top = run.counter?.depth ?? 0;
    const over = Math.max(1.5, top - Z1);
    // stools stand past a seating overhang
    Z0 = -over - (over >= 4 ? 14 : 0);
  }
  const pts = [runToPlan(run, X0, Z0), runToPlan(run, X1, Z0), runToPlan(run, X0, Z1), runToPlan(run, X1, Z1)];
  return [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
}

/** One end of a run that a wall stops: the point on the back wall and the unit direction out of the run. */
export interface StoppedEnd {
  run: Run;
  at: [number, number];
  out: [number, number];
}

/**
 * The cabinet ends the customer says a wall stops ("left" and "right" as you face the main wall;
 * the leg of an L or a U ends at the wall across from the main one).
 */
export function stoppedEnds(layout: AreaLayout): StoppedEnd[] {
  if (layout.kind !== "kitchen" || !layout.stops) return [];
  const { left, right } = layout.stops;
  const runs = layout.runs.filter((r) => !r.island && r.pieces.length);
  const all = runs.flatMap((run): StoppedEnd[] => {
    const [a, b] = [runToPlan(run, 0, 0), runToPlan(run, run.length, 0)];
    const d: [number, number] = [(b[0] - a[0]) / run.length, (b[1] - a[1]) / run.length];
    return [{ run, at: a, out: [-d[0], -d[1]] }, { run, at: b, out: d }];
  });
  // of two runs across from each other (a galley) the wall stops the one that reaches it
  const side = (s: number) => {
    const ends = all.filter((e) => e.out[0] * s > 0.99);
    return ends.filter((e) => ends.every((o) => o.at[0] * s < e.at[0] * s + 1));
  };
  // the far end of the leg that faces `s`
  const leg = (s: number) => all.filter((e) => e.out[1] > 0.99 && runToPlan(e.run, 0, 1)[0] * s > runToPlan(e.run, 0, 0)[0] * s + 0.9);
  const [l, r] = [leg(1), leg(-1)];
  return [...(left ? (l.length ? l : side(-1)) : []), ...(right ? (r.length ? r : side(1)) : [])];
}

/** Walls the customer told us about besides the ones behind the cabinets: side walls, and the one across the room. */
export function knownWalls(layout: AreaLayout): Partial<Record<"x0" | "x1" | "z1", number>> {
  const out: Partial<Record<"x0" | "x1" | "z1", number>> = {};
  const main = layout.runs.find((r) => !r.island && r.pieces.length && Math.abs(r.angle % 360) < 0.01);
  if (layout.kind !== "kitchen" || !main) return out;
  if (layout.across) out.z1 = main.origin[1] + layout.across;
  for (const e of stoppedEnds(layout)) {
    if (e.out[0] < -0.99) out.x0 = Math.min(out.x0 ?? Infinity, e.at[0]);
    else if (e.out[0] > 0.99) out.x1 = Math.max(out.x1 ?? -Infinity, e.at[0]);
    else if (!layout.across) out.z1 = Math.max(out.z1 ?? -Infinity, e.at[1]);
  }
  return out;
}

/** Stopped ends with no room wall behind them (the camera stands past it): a short piece of wall is drawn there. */
export function wallReturns(layout: AreaLayout, r: RoomRect): StoppedEnd[] {
  return stoppedEnds(layout).filter((e) => {
    const key = e.out[0] < -0.99 ? "x0" : e.out[0] > 0.99 ? "x1" : "z1";
    return !r.walls.includes(key) || Math.abs(r[key] - e.at[key === "z1" ? 1 : 0]) > 3;
  });
}

/**
 * The room rectangle. `include` (plan x, z points, e.g. where the cameras stand)
 * pushes the open sides out so those points stand inside the room, 24 in from
 * the wall: the picture is taken from inside the room, never through a cutaway.
 */
export function roomRect(layout: AreaLayout, include: Array<[number, number]> = []): RoomRect {
  const tallest = Math.max(0, ...layout.runs.flatMap((r) => r.pieces.map((p) => p.elevation + p.height)));
  const height = Math.max(84, layout.ceiling || 96, tallest);
  if (!layout.runs.length) return { x0: -60, z0: -10, x1: 60, z1: 60, height, walls: [] };
  let x0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let z1 = -Infinity;
  for (const run of layout.runs) {
    const [a, b, c, d] = runFootprint(run);
    x0 = Math.min(x0, a);
    z0 = Math.min(z0, b);
    x1 = Math.max(x1, c);
    z1 = Math.max(z1, d);
  }
  // cabinet walls: the back line of every wall run, by the side its cabinets face away from
  const sides: Partial<Record<RoomRect["walls"][number], number>> = {};
  for (const run of layout.runs) {
    if (run.island || !run.pieces.length) continue;
    const a = (run.angle * Math.PI) / 180;
    const n = [-Math.sin(a), Math.cos(a)];
    const [ox, oy] = run.origin;
    if (n[1] > 0.99) sides.z0 = Math.min(sides.z0 ?? Infinity, oy);
    else if (n[1] < -0.99) sides.z1 = Math.max(sides.z1 ?? -Infinity, oy);
    else if (n[0] > 0.99) sides.x0 = Math.min(sides.x0 ?? Infinity, ox);
    else if (n[0] < -0.99) sides.x1 = Math.max(sides.x1 ?? -Infinity, ox);
  }
  const wallRuns = layout.runs.filter((r) => !r.island && r.pieces.length).length;
  const m = wallRuns <= 1 && (layout.kind === "vanity" || layout.kind === "paneling" || layout.kind === "builtin") ? SINGLE_WALL : END_WALL;
  const walls: RoomRect["walls"] = [];
  const pick = (key: RoomRect["walls"][number], fallback: number) => {
    const v = sides[key];
    if (v === undefined) return fallback;
    walls.push(key);
    return v;
  };
  const r: RoomRect = {
    x0: pick("x0", x0 - m),
    z0: pick("z0", z0 - m),
    x1: pick("x1", x1 + m),
    z1: pick("z1", z1 + m),
    height,
    walls,
  };
  // a wall the customer gave stands where it is, unless it would cut a cabinet or a camera has to stand past it
  for (const [key, v] of Object.entries(knownWalls(layout)) as Array<["x0" | "x1" | "z1", number]>) {
    if (walls.includes(key)) continue;
    const past = (at: number) => (key === "x0" ? v - at : at - v);
    if (past({ x0, x1, z1 }[key]) > 2 || include.some((p) => past(p[key === "z1" ? 1 : 0]) > -12)) continue;
    r[key] = v;
    walls.push(key);
  }
  const room = 24;
  for (const [px, pz] of include) {
    if (!Number.isFinite(px) || !Number.isFinite(pz)) continue;
    if (!walls.includes("x0")) r.x0 = Math.min(r.x0, px - room);
    if (!walls.includes("x1")) r.x1 = Math.max(r.x1, px + room);
    if (!walls.includes("z0")) r.z0 = Math.min(r.z0, pz - room);
    if (!walls.includes("z1")) r.z1 = Math.max(r.z1, pz + room);
  }
  return r;
}
