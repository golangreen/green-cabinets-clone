// The doors of tall cabinets, for the 3D view and the front drawings: as many as the layout (and the price) counts.
import type { Piece } from "@plans/types.ts";
import { splitFronts, tallRows, type FrontRect } from "./fronts";

/** A single door wider than this is two doors. */
const DOOR_MAX = 24.5;

/**
 * Four doors stand two over two. Two doors stand side by side on a wide cabinet, one over the
 * other on a narrow one. `toe`: height of the kick under them.
 */
export function tallFronts(p: Pick<Piece, "width" | "height" | "doors">, toe: number): FrontRect[] {
  const doors = Math.max(1, p.doors || 2);
  const cols = doors >= 4 || (doors >= 2 && p.width > DOOR_MAX) ? 2 : 1;
  const rows = Math.max(1, Math.round(doors / cols));
  const w = p.width / cols;
  const out: FrontRect[] = [];
  let y = toe;
  for (const h of tallRows(p.height - toe, rows)) {
    for (let c = 0; c < cols; c++)
      for (const f of splitFronts({ kind: "wall", width: w, height: h, doors: 1, drawers: 0 } as Parameters<typeof splitFronts>[0], { toe: 0 })) out.push({ ...f, x: f.x + c * w, y: f.y + y, hinge: cols === 2 && c === 1 ? "right" : "left" });
    y += h;
  }
  return out;
}
