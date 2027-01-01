// Price my plans: a kitchen exactly as the plan draws it (KitchenSpec.drawn).
//
// Pure TypeScript (browser and Deno). Sizes are inches. No money in here.
//
// HOW A DRAWN KITCHEN IS WRITTEN
//
// Stand in the room and look at one wall. Its pieces are listed left to right.
// Every run of layout.ts goes left to right the same way, so piece x in a run is
// simply the width of everything to its left.
//
//   one-wall  walls[0]: left end and right end are open (or a side wall, KitchenSpec.stops).
//   L         walls[0]: its LEFT end is in the corner. walls[1]: its RIGHT end is in the corner.
//             (Face the corner: walls[1] is on your left hand, walls[0] on your right hand.)
//             Any L fits this, whichever wall has the sink: nothing is ever mirrored.
//   U         walls[0] left wall: its right end is in the corner. walls[1] middle wall: both ends.
//             walls[2] right wall: its left end is in the corner.
//   galley    walls[0], then walls[1] as you turn around and look at it, again left to right.
//   peninsula from the face of the cabinets on walls[0] to its free end. It leaves from the right
//             end of walls[0], or from the left end with `peninsulaEnd: "left"`. An L with a left
//             peninsula has its corner at the RIGHT end of walls[0] and the LEFT end of walls[1].
//   island    its cabinet side, left to right as you stand at it.
//
// CORNERS. A wall is measured to the corner, so both walls count the corner. Both lists say what it
// takes of their wall with a "corner" piece at that end, and a wall's pieces add up to its length:
//   blind corner cabinet   42 on the wall that holds the cabinet, 24 on the other one
//   lazy susan             36 on both walls
//   nothing in the corner  24 on both walls: counter on top, no cabinet
// A wall whose list has no "corner" piece at a corner end gets one of 24 in. wallEnds() says which
// ends are corners. At a peninsula the wall behind runs on, so there a "corner" piece is a choice.
//
// UPPER. Missing: we hang wall cabinets over the base cabinets ourselves, and they follow when a
// piece moves. Listed: exactly these, from the same left end as the floor pieces. They line up at
// the top. In a corner the cabinets of one wall go into it; the other list starts with 12 in open.

import type { Area, AreaLayout, DrawnFloor, DrawnFloorKind, DrawnKitchen, DrawnUpper, DrawnUpperKind, KitchenSpec } from "./types.ts";

export interface DrawnKindInfo {
  /** Customer words. */
  name: string;
  /** Widths a customer can pick, inches. Any other width from a plan is kept as drawn. */
  widths: number[];
  /** The width a new one starts with. */
  width: number;
}

const steps = (from: number, to: number, by = 3) => Array.from({ length: Math.floor((to - from) / by) + 1 }, (_, i) => from + i * by);

export const DRAWN_FLOOR: Record<DrawnFloorKind, DrawnKindInfo> = {
  base: { name: "Cabinet with doors", widths: steps(9, 48), width: 24 },
  drawers: { name: "Drawers", widths: steps(12, 42), width: 24 },
  sink: { name: "Sink", widths: steps(24, 48), width: 36 },
  corner: { name: "Corner cabinet", widths: [24, 33, 36, 39, 42, 45, 48], width: 36 },
  dishwasher: { name: "Dishwasher", widths: [18, 24], width: 24 },
  range: { name: "Stove", widths: [20, 24, 30, 36, 48, 60], width: 30 },
  fridge: { name: "Fridge", widths: [24, 30, 33, 36, 42, 48], width: 36 },
  tall: { name: "Tall pantry", widths: steps(12, 36), width: 24 },
  oven: { name: "Wall oven cabinet", widths: [24, 27, 30, 33, 36], width: 30 },
  open: { name: "Open space", widths: steps(3, 96), width: 24 },
  filler: { name: "Filler", widths: [0.75, 1, 1.5, 2, 2.5, 3, 4, 5, 6], width: 3 },
};

export const DRAWN_UPPER: Record<DrawnUpperKind, DrawnKindInfo> = {
  wall: { name: "Wall cabinet", widths: steps(9, 42), width: 30 },
  hood: { name: "Hood", widths: [24, 30, 36, 42, 48, 60], width: 30 },
  open: { name: "Open space", widths: steps(3, 96), width: 24 },
  filler: { name: "Filler", widths: [0.75, 1, 1.5, 2, 2.5, 3, 4, 5, 6], width: 3 },
};

/** The `wall` number drawnCheck uses for the island and the peninsula (walls are 0, 1, 2). */
export const DRAWN_ISLAND = -1;
export const DRAWN_PENINSULA = -2;

/** What a wall's end meets: another wall of cabinets, a side wall, a peninsula, or nothing. */
export type WallEnd = "corner" | "wall" | "peninsula" | "open";

/** The ends of every wall, in the order of KitchenSpec.walls. */
export function wallEnds(_k: KitchenSpec): Array<{ left: WallEnd; right: WallEnd }> {
  throw new Error("not built yet");
}

/** True when the kitchen has a drawn arrangement layoutArea follows. */
export function usesDrawn(_k: KitchenSpec | undefined): boolean {
  return false;
}

/** The kitchen laid out exactly as drawn. */
export function layDrawn(_area: Area, _k: KitchenSpec): AreaLayout {
  throw new Error("not built yet");
}

/**
 * A planned kitchen written as a drawn one, so a customer can start from it and move things.
 * Wall cabinets are left out (they follow the base cabinets) unless `uppers` asks for the list.
 */
export function drawnFromLayout(_layout: AreaLayout, _k: KitchenSpec, _opts: { uppers?: boolean } = {}): DrawnKitchen {
  throw new Error("not built yet");
}

export interface DrawnIssue {
  /** Index in KitchenSpec.walls, or DRAWN_ISLAND / DRAWN_PENINSULA. */
  wall: number;
  /** Inches the pieces are over (+) or under (-) the length; 0 when they fit and something else is wrong. */
  off: number;
  /** Plain words for the customer. */
  text: string;
}

/** What does not add up in a drawn kitchen, wall by wall. Empty: all fine. */
export function drawnCheck(_k: KitchenSpec): DrawnIssue[] {
  return [];
}

/** Untrusted input to a safe drawn kitchen for `k`, or undefined when it cannot be used. */
export function cleanDrawn(_raw: unknown, _k: KitchenSpec): DrawnKitchen | undefined {
  return undefined;
}

export interface DrawnSync {
  /** The kitchen to keep: `drawn` adjusted to the new sizes, or gone. */
  kitchen: KitchenSpec;
  /** "same": nothing to do. "fitted": a cabinet or filler took the change. "dropped": we plan the kitchen again. */
  result: "same" | "fitted" | "dropped";
  /** Plain words when something changed. */
  text?: string;
}

/** After a size or an answer changed: keep the drawn arrangement when it still fits, else drop it and say so. */
export function syncDrawn(_k: KitchenSpec): DrawnSync {
  throw new Error("not built yet");
}

/** The appliance answers that go with the drawn pieces (sink, stove, fridge ... and their widths). */
export function drawnAppliances(_drawn: DrawnKitchen, a: KitchenSpec["appliances"]): KitchenSpec["appliances"] {
  return a;
}

/** One piece in customer words: "Drawers, 30 in". */
export function drawnWords(p: DrawnFloor | DrawnUpper, upper = false): string {
  const info = upper ? DRAWN_UPPER[p.kind as DrawnUpperKind] : DRAWN_FLOOR[p.kind as DrawnFloorKind];
  return `${info.name}, ${Math.round(p.width * 100) / 100} in`;
}
