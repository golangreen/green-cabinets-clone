import { describe, expect, it } from "vitest";
import { defaultKitchen, layoutArea } from "@plans/layout.ts";
import type { Area } from "@plans/types.ts";
import { END_WALL, knownWalls, roomRect, runFootprint, wallReturns } from "../room";
import { splashCells, wallCabinetSpans } from "../dressing";
import { counterSegments } from "../counters";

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

describe("walls the customer gave", () => {
  it("side walls stand where the cabinets stop, and stay there when the cameras are inside", () => {
    const l = layoutArea(kitchen({ shape: "one-wall", walls: [144], stops: { left: true, right: true } }));
    expect(knownWalls(l)).toEqual({ x0: 0, x1: 144 });
    const r = roomRect(l, [
      [20, 300],
      [124, 300],
    ]);
    expect([r.x0, r.x1]).toEqual([0, 144]);
    expect(wallReturns(l, r)).toEqual([]);
  });

  it("only the side that is stopped gets a wall", () => {
    const l = layoutArea(kitchen({ shape: "one-wall", walls: [144], stops: { left: false, right: true } }));
    expect(knownWalls(l)).toEqual({ x1: 144 });
  });

  it("the wall across closes the room, until a camera has to stand past it", () => {
    const l = layoutArea(kitchen({ shape: "galley", walls: [144, 132], across: 110 }));
    expect(knownWalls(l).z1).toBe(110);
    const one = layoutArea(kitchen({ shape: "one-wall", walls: [144], across: 130 }));
    expect(roomRect(one).z1).toBe(130);
    expect(roomRect(one, [[70, 220]]).z1).toBe(244);
  });

  it("an L leg that ends at a wall: the camera stands past that wall, so a short piece of it is drawn", () => {
    const l = layoutArea(kitchen({ shape: "L", walls: [144, 108], stops: { left: true, right: false } }));
    const r = roomRect(l, [[200, 200]]);
    const ends = wallReturns(l, r);
    expect(ends).toHaveLength(1);
    expect(ends[0].at[1]).toBeCloseTo(108, 6);
    expect(ends[0].out[1]).toBeCloseTo(1, 6);
  });

  it("a U: left and right are the ends of the legs on those sides", () => {
    const u = (stops: { left: boolean; right: boolean }) => layoutArea(kitchen({ shape: "U", walls: [100, 156, 124], stops }));
    const open = roomRect(u({ left: true, right: true }), [[78, 300]]);
    const at = (l: ReturnType<typeof layoutArea>) => wallReturns(l, open).map((e) => e.at.map(Math.round));
    expect(at(u({ left: true, right: false }))).toEqual([[0, 100]]);
    expect(at(u({ left: false, right: true }))).toEqual([[156, 124]]);
    expect(at(u({ left: true, right: true }))).toHaveLength(2);
  });

  it("nothing is added when no side wall was given", () => {
    const l = layoutArea(kitchen({ shape: "L", walls: [144, 108] }));
    expect(knownWalls(l)).toEqual({});
    expect(wallReturns(l, roomRect(l))).toEqual([]);
  });
});

describe("splashCells", () => {
  const cells = (over: Parameters<typeof kitchen>[0]) => {
    const l = layoutArea(kitchen(over));
    return l.runs.map((_, i) => splashCells(l, i, counterSegments(l)));
  };
  it("runs from the counter up to the wall cabinets, and never over one", () => {
    const l = layoutArea(kitchen({ shape: "one-wall", walls: [168] }));
    const [main] = [splashCells(l, 0, counterSegments(l))];
    expect(main.length).toBeGreaterThan(0);
    for (const c of main) {
      expect(c.y0).toBeGreaterThan(34);
      for (const p of l.runs[0].pieces.filter((q) => q.elevation >= 40 && q.x < c.x1 - 0.1 && q.x + q.width > c.x0 + 0.1)) expect(c.y1).toBeLessThanOrEqual(p.elevation + 0.01);
    }
  });
  it("an island has no splash", () => {
    const all = cells({ shape: "L", walls: [156, 120], island: { length: 96, depth: 40, seats: true } });
    expect(all[2]).toEqual([]);
  });
  it("a sliver beside the window casing stops at the sill (no stray stick of stone)", () => {
    for (const walls of [[120], [132], [144], [150], [168], [180]])
      for (const width of [30, 36, 42, 48, 60]) {
        const l = layoutArea(kitchen({ shape: "one-wall", walls, window: { wall: 0, width }, stops: { left: true, right: true } }));
        const w = l.window;
        if (!w) continue;
        for (const c of splashCells(l, 0, counterSegments(l))) if (c.x1 - c.x0 < 3 && !l.runs[0].pieces.some((p) => p.elevation >= 40 && p.x < c.x1 && p.x + p.width > c.x0)) expect(c.y1).toBeLessThanOrEqual(w.sill);
      }
  });
});
