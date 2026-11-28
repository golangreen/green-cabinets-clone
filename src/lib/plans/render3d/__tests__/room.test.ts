import { describe, expect, it } from "vitest";
import { defaultKitchen, layoutArea } from "@plans/layout.ts";
import type { Area } from "@plans/types.ts";
import { END_WALL, roomRect, runFootprint } from "../room";
import { wallCabinetSpans } from "../env";

const kitchen = (over: Partial<NonNullable<Area["kitchen"]>>): Area => ({ id: "k", kind: "kitchen", name: "Kitchen", kitchen: { ...defaultKitchen(), ...over } });

function footprint(area: Area) {
  const l = layoutArea(area);
  const f = l.runs.map(runFootprint);
  return { l, x0: Math.min(...f.map((r) => r[0])), z0: Math.min(...f.map((r) => r[1])), x1: Math.max(...f.map((r) => r[2])), z1: Math.max(...f.map((r) => r[3])) };
}

describe("roomRect", () => {
  it("L kitchen: the two cabinet walls are real walls, the open sides close 36 in past the cabinets", () => {
    const { l, x1, z1 } = footprint(kitchen({ shape: "L", walls: [156, 120], island: { length: 96, depth: 40, seats: true } }));
    const r = roomRect(l);
    expect(r.walls.sort()).toEqual(["x0", "z0"]);
    expect(r.x0).toBe(0);
    expect(r.z0).toBe(0);
    expect(r.x1).toBeCloseTo(x1 + END_WALL, 6);
    expect(r.z1).toBeCloseTo(z1 + END_WALL, 6);
    expect(r.height).toBe(96);
  });

  it("galley: both long walls, and end walls past both ends (no run fades into fog)", () => {
    const { l, x0, x1 } = footprint(kitchen({ shape: "galley", walls: [144, 132] }));
    const r = roomRect(l);
    expect(r.walls.sort()).toEqual(["z0", "z1"]);
    expect(r.x0).toBeCloseTo(x0 - END_WALL, 6);
    expect(r.x1).toBeCloseTo(x1 + END_WALL, 6);
  });

  it("a bar with no back bar still stands in a closed room", () => {
    const l = layoutArea({ id: "b", kind: "bar", name: "Bar", bar: { length: 96, backBar: false, seats: true } });
    const r = roomRect(l);
    expect(r.walls).toEqual([]);
    expect(r.x1 - r.x0).toBeGreaterThan(96 + 2 * END_WALL - 1);
    expect(r.z1 - r.z0).toBeGreaterThan(2 * END_WALL);
  });

  it("grows the open sides to take in the camera spots, never moves a cabinet wall", () => {
    const l = layoutArea(kitchen({ shape: "one-wall", walls: [168] }));
    const base = roomRect(l);
    const r = roomRect(l, [
      [-300, 400],
      [100, -50],
    ]);
    expect(r.x0).toBe(-324);
    expect(r.z1).toBe(424);
    expect(r.z0).toBe(base.z0); // the cabinet wall stays put
    expect(r.x1).toBe(base.x1);
  });

  it("the ceiling follows the area and is never under the tallest piece", () => {
    const l = layoutArea(kitchen({ ceiling: 108, upperHeight: 42 }));
    expect(roomRect(l).height).toBe(108);
    const low = { ...l, ceiling: 80 };
    expect(roomRect(low).height).toBeGreaterThanOrEqual(Math.max(...l.runs.flatMap((r) => r.pieces.map((p) => p.elevation + p.height))));
  });
});

describe("wallCabinetSpans (under-cabinet light strips)", () => {
  const w = (x: number, width: number, kind = "wall", elevation = 54) => ({ kind, x, width, elevation, depth: 12 });
  it("joins touching wall cabinets and fillers, splits at the hood gap", () => {
    const spans = wallCabinetSpans([w(0, 30), w(30, 1, "filler"), w(31, 24), w(55, 30, "hood", 66), w(85, 1, "filler"), w(86, 33)]);
    expect(spans).toEqual([
      { x0: 0, x1: 55, y: 54, depth: 12 },
      { x0: 85, x1: 119, y: 54, depth: 12 },
    ]);
  });
  it("skips lone fillers, base cabinets and the cabinet over the fridge", () => {
    expect(wallCabinetSpans([w(0, 3, "filler"), w(10, 30, "base", 0), w(50, 36, "wall", 72)])).toEqual([]);
  });
});
