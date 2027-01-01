// A drawn kitchen written down the way the plan reader answers: every wall in the order it is on
// the page (left to right, or top to bottom), for a plan turned to any side of the page.
import type { DrawnFloor, DrawnUpper, KitchenSpec } from "@plans/types.ts";

const BACKS = ["top", "right", "bottom", "left"] as const;

export interface AsReadOptions {
  /** Where the back of the main wall is: 0 top, 1 right, 2 bottom, 3 left. */
  turn?: number;
  /** Walls (index in KitchenSpec.walls) read from an elevation instead of the plan. */
  elevation?: number[];
  /** Wall cabinets read from elevations while the floor comes from the plan. */
  uppersFromElevation?: boolean;
  /** The walls in this order. */
  order?: number[];
  /** Nothing about the sides of the page: only elevations. */
  noPlan?: boolean;
}

const words = (kind: string, p: DrawnFloor | DrawnUpper) =>
  [kind, String(p.width), p.code, "depth" in p && p.depth ? `${p.depth} deep` : "", "height" in p && p.height ? `${p.height} high` : ""].filter(Boolean).join(" ");

/** The wall names the reader uses: what stands there, or a number. */
export function asRead(k: KitchenSpec, opts: AsReadOptions = {}): Record<string, unknown> {
  const d = k.drawn!;
  const t = opts.turn ?? 0;
  const leftPen = !!k.peninsula && d.peninsulaEnd === "left";
  const backs =
    k.shape === "U" ? [t + 3, t, t + 1] : k.shape === "galley" ? [t, t + 2] : k.shape === "L" ? (leftPen ? [t, t + 1] : [t, t + 3]) : [t];
  const at = backs.map((b) => b % 4);
  const turned = (i: number, elevation: boolean) => !elevation && (at[i] === 2 || at[i] === 3);
  const name = (i: number) => ["long wall", "short wall", "far wall"][i];
  const sides = (opts.order ?? d.walls.map((_, i) => i)).map((i) => {
    const w = d.walls[i];
    const elevation = !!opts.noPlan || !!opts.elevation?.includes(i);
    const up = elevation || !!opts.uppersFromElevation;
    const floor = w.floor.map((f) => words(f.kind, f));
    const upper = w.upper?.map((u) => words(u.kind, u));
    if (turned(i, elevation)) floor.reverse();
    if (upper && turned(i, up)) {
      // the list starts at the same end of the page as the floor: bare wall there is listed, bare wall at the far end is not
      const room = w.floor.reduce((s, f) => s + f.width, 0) - (w.upper || []).reduce((s, u) => s + u.width, 0);
      if (upper.length && room > 0.01) upper.push(`open ${Math.round(room * 100) / 100}`);
      upper.reverse();
      while (upper.length > 1 && upper[upper.length - 1].startsWith("open")) upper.pop();
    }
    return {
      wall: name(i),
      back: opts.noPlan ? "none" : BACKS[at[i]],
      length: k.walls[i],
      floorFrom: elevation ? "elevation" : "plan",
      floor,
      upperFrom: up ? "elevation" : "plan",
      upper: upper ? (upper.length ? upper : ["none"]) : [],
    };
  });
  const penTurned = turned(0, !!opts.noPlan || !!opts.elevation?.includes(0));
  return {
    shape: k.shape,
    sides,
    walls: (opts.order ?? d.walls.map((_, i) => i)).map((i) => k.walls[i]),
    uppers: k.uppers,
    upperHeight: k.upperHeight,
    ceiling: k.ceiling,
    tallUnits: k.tallUnits,
    island: k.island ? { ...k.island, back: BACKS[t], floor: (t === 2 || t === 3 ? [...(d.island || [])].reverse() : d.island || []).map((f) => words(f.kind, f)) } : null,
    peninsula: k.peninsula ? { ...k.peninsula, wall: name(0), end: leftPen !== penTurned ? "first" : "last", floor: (d.peninsula || []).map((f) => words(f.kind, f)) } : null,
    appliances: k.appliances,
    cabinets: [],
  };
}
