// Drawn kitchens in short words for the tests: "corner:36 sink:36 dishwasher:24".
import type { DrawnFloor, DrawnFloorKind, DrawnKitchen, DrawnUpper, DrawnUpperKind, KitchenSpec, AreaLayout, Run } from "@plans/types.ts";
import { withDrawn } from "@plans/drawn.ts";

const words = (s: string) => s.split(/\s+/).filter(Boolean).map((w) => w.split(":"));
/** kind:width or kind:width:code */
export const floor = (s: string): DrawnFloor[] => words(s).map(([kind, width, code]) => ({ kind: kind as DrawnFloorKind, width: Number(width), ...(code ? { code } : {}) }));
/** kind:width or kind:width:height */
export const upper = (s: string): DrawnUpper[] => words(s).map(([kind, width, height]) => ({ kind: kind as DrawnUpperKind, width: Number(width), ...(height ? { height: Number(height) } : {}) }));

export const PLAIN: Omit<KitchenSpec, "shape" | "walls"> = {
  uppers: true,
  upperHeight: 36,
  ceiling: 96,
  tallUnits: 0,
  appliances: { sink: true, dishwasher: true, range: true, rangeWidth: 30, fridge: true, fridgeWidth: 36, hood: true },
};

/** A kitchen from its walls in short words ("floor | upper" for a wall with listed wall cabinets). */
export function drawnKitchen(shape: KitchenSpec["shape"], walls: number[], lists: string[], more: Partial<KitchenSpec> = {}, side: Partial<DrawnKitchen> = {}): KitchenSpec {
  const drawn: DrawnKitchen = {
    walls: lists.map((s) => {
      const [f, u] = s.split("|");
      return u === undefined ? { floor: floor(f) } : { floor: floor(f), upper: upper(u) };
    }),
    ...side,
  };
  return withDrawn({ ...PLAIN, shape, walls, ...more }, drawn);
}

const low = (run: Run) => run.pieces.filter((p) => p.elevation < 1);
const high = (run: Run) => run.pieces.filter((p) => p.elevation >= 1);
/** "BBC42@0 DB30@42": the shop labels and where each piece starts. */
export const floorOf = (l: AreaLayout, r: number) => low(l.runs[r]).map((p) => `${p.label}@${p.x}`).join(" ");
export const upperOf = (l: AreaLayout, r: number) => high(l.runs[r]).map((p) => `${p.label}@${p.x}`).join(" ");
