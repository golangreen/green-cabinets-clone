// Price my plans: is the end of a corner cabinet hidden by the cabinets on the other wall? (pure)
//
// A cabinet that runs into a corner has no doors on its last inches when the other wall's cabinets
// stand in front of them. On some plans they start further along: that end is then in plain view.

import type { AreaLayout, Piece, Run } from "@plans/types.ts";
import { planToRun, runToPlan } from "./counters";

/** A corner cabinet may be pulled a few inches off the side wall, and the other wall may start with a filler. */
const REACH = 7;

/** Which run end a piece touches (within `tol` in), if any. */
export function endOf(run: Run, p: Piece, tol = 1): "left" | "right" | undefined {
  if (p.x < tol) return "left";
  if (p.x + p.width > run.length - tol) return "right";
  return undefined;
}

/** True when a cabinet on another wall stands in front of this corner cabinet's end. */
export function cornerCovered(layout: AreaLayout, run: Run, p: Piece): boolean {
  const side = endOf(run, p, REACH);
  if (!side) return false;
  // a point just in front of the hidden part, as the other wall sees it
  const mid = p.depth / 2;
  const [px, py] = runToPlan(run, side === "left" ? mid : run.length - mid, p.depth + REACH);
  return layout.runs.some((other) => {
    if (other === run || other.island) return false;
    const [x, z] = planToRun(other, px, py);
    return other.pieces.some((q) => {
      const shared = Math.min(q.elevation + q.height, p.elevation + p.height) - Math.max(q.elevation, p.elevation);
      return q.kind !== "hood" && shared > p.height / 2 && x > q.x && x < q.x + q.width && z > 0 && z < q.depth;
    });
  });
}

/** Doors on a corner wall cabinet: the usual pair when its whole front is in view. */
export function cornerWallDoors(layout: AreaLayout, run: Run, p: Piece): number {
  if (p.kind !== "corner-wall" || cornerCovered(layout, run, p)) return p.doors;
  return p.width >= 24 ? 2 : Math.max(1, p.doors);
}
