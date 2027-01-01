// Small rules about what stands where, kept apart from the drawing so a test can check them.
import type { HandleId, VanityLayout } from "../types";

/** How far a handle stands out from a front. */
export const HANDLE_OUT: Record<HandleId, number> = { channel: 0, push: 0, bar: 1.36, knob: 1.24, edge: 0.72 };
/** A door turns around a point this far behind its face, and its hinge moves it sideways a little as it opens. */
export const HINGE = { back: 0.4, side: 0.45 };
const WIDE_OPEN = 1.75;

/** Where a point of an open door is, from the edge it hangs on. x: along the wall, toward the door's own side. z: out from the hinge. */
export function swung(x: number, z: number, angle: number): [number, number] {
  return [x * Math.cos(angle) - z * Math.sin(angle) + HINGE.side * Math.min(1, angle / 1.4), x * Math.sin(angle) + z * Math.cos(angle)];
}

/** How far a door opens (radians) before it, or its handle, would go more than `free` inches past the edge it hangs on. */
export function doorSwing(o: { w: number; out: number; free: number }): number {
  const pts: Array<[number, number]> = [[0, HINGE.back], [o.w, HINGE.back], [Math.max(0, o.w - 1.75), HINGE.back + o.out], [o.w, HINGE.back + Math.min(o.out, 0.72)]];
  for (let a = WIDE_OPEN; a > 1.05; a -= 0.01) if (pts.every(([x, z]) => swung(x, z, a)[0] >= -o.free + 0.03)) return a;
  return 1.05;
}

/** Free room past the hinge side of door n: none beside drawers or another door, a little by a wall, plenty at an open end. */
export function freeBeside(L: VanityLayout, n: number, walls: { left: boolean; right: boolean }): number {
  const f = L.fronts[n];
  const left = f.hinge === "left";
  const edge = left ? f.x0 : f.x1;
  const next = L.fronts.some((g, i) => i !== n && Math.abs((left ? g.x1 : g.x0) - edge) < 1);
  if (next) return 0.0625;
  if (left ? walls.left : walls.right) return Math.abs((left ? -L.W / 2 : L.W / 2) - edge);
  return Infinity;
}

const VASE = 2.15;
const SOAP = 1.15;

/** Free places on the stone for the vase and the soap (x of their middle), never over a sink. null: no room. */
export function counterSpots(L: Pick<VanityLayout, "W" | "overLeft" | "overRight" | "sinks">): { vase: number | null; soap: number | null } {
  const ends = [-L.W / 2 - L.overLeft, L.W / 2 + L.overRight];
  const edges = [ends[0], ...L.sinks.flatMap((s) => [s.x - s.w / 2, s.x + s.w / 2]).sort((a, b) => a - b), ends[1]];
  const gaps: Array<[number, number]> = [];
  for (let i = 0; i < edges.length; i += 2) gaps.push([edges[i], edges[i + 1]]);
  const wide = ([a, b]: [number, number]) => b - a;
  const last = gaps.length - 1;
  /** In the middle of a small gap. In a big one not too far from the outer end. */
  const spot = (i: number, r: number, far: number) => {
    const [a, b] = gaps[i];
    if (b - a < 2 * r + 0.6) return null;
    const d = Math.min((b - a) / 2, far);
    return i === last ? b - d : i === 0 ? a + d : (a + b) / 2;
  };
  // the right end first, then the widest other place
  const order = gaps.map((_, i) => i).sort((p, q) => Number(q === last) - Number(p === last) || wide(gaps[q]) - wide(gaps[p]));
  const at = order.find((i) => spot(i, VASE, 6.4) !== null);
  const vase = at === undefined ? null : spot(at, VASE, 6.4);
  let soap: number | null = null;
  if (L.W >= 34) {
    const other = at === 0 ? last : 0;
    if (other !== at) soap = spot(other, SOAP, 4.6);
  }
  return { vase, soap };
}
