import { describe, expect, it } from "vitest";
import type { DrawnFloor, DrawnFloorKind, KitchenSpec } from "@plans/types.ts";
import { DRAWN_ISLAND } from "@plans/drawn.ts";
import { add, canMove, change, cornerAt, fill, hasUppers, listOf, move, moveTo, places, setCorner, setUppers, takeOut } from "../matchPlan";

const list = (s: string): DrawnFloor[] => s.split(" ").map((w) => { const [kind, width] = w.split(":"); return { kind: kind as DrawnFloorKind, width: Number(width) }; });
const say = (l: DrawnFloor[]) => l.map((p) => `${p.kind}:${p.width}`).join(" ");
const total = (l: DrawnFloor[]) => l.reduce((s, p) => s + p.width, 0);
const L: KitchenSpec = {
  shape: "L", walls: [144, 108], uppers: true, upperHeight: 36, ceiling: 96, tallUnits: 0,
  appliances: { sink: true, dishwasher: true, range: true, rangeWidth: 30, fridge: true, fridgeWidth: 36, hood: true },
  cabinets: [{ code: "B24", kind: "base", width: 24, qty: 1 }],
  island: { length: 72, depth: 40, seats: false },
  drawn: {
    walls: [{ floor: list("corner:36 dishwasher:24 sink:36 drawers:18 range:30") }, { floor: list("fridge:36 base:36 corner:36"), upper: [{ kind: "wall", width: 36 }] }],
    island: list("base:36 drawers:36"),
  },
};
const at = (k: KitchenSpec, p: number) => say(listOf(k.drawn!, p));

describe("match my plan", () => {
  it("knows its places", () => expect(places(L)).toEqual([0, 1, DRAWN_ISLAND]));
  it("trades places with the neighbor, and never with a corner", () => {
    const r = move(L, { at: 0, i: 2 }, -1);
    expect(at(r.kitchen, 0)).toBe("corner:36 sink:36 dishwasher:24 drawers:18 range:30");
    expect(r.spot).toEqual({ at: 0, i: 1 });
    expect([canMove(r.kitchen, r.spot, -1), canMove(r.kitchen, r.spot, 1), canMove(L, { at: 0, i: 0 }, 1)]).toEqual([false, true, false]);
    expect(move(r.kitchen, r.spot, -1).kitchen).toBe(r.kitchen);
  });
  it("steps over a small filler", () => {
    const k = { ...L, drawn: { ...L.drawn!, walls: [{ floor: list("corner:36 sink:36 filler:3 range:30 base:39") }, L.drawn!.walls[1]] } };
    expect(at(move(k, { at: 0, i: 1 }, 1).kitchen, 0)).toBe("corner:36 range:30 filler:3 sink:36 base:39");
  });
  it("keeps the wall full when a piece gets wider, changes, goes or comes", () => {
    const wider = change(L, { at: 0, i: 2 }, { width: 42 });
    expect(at(wider.kitchen, 0)).toBe("corner:36 dishwasher:24 sink:42 drawers:12 range:30");
    const other = change(L, { at: 1, i: 1 }, { kind: "drawers" });
    expect(at(other.kitchen, 1)).toBe("fridge:36 drawers:36 corner:36");
    const gone = takeOut(L, { at: 0, i: 1 });
    expect(total(listOf(gone.kitchen.drawn!, 0))).toBe(144);
    expect(gone.kitchen.appliances.dishwasher).toBe(false);
    const more = add(L, 1, "tall", 0);
    expect([total(listOf(more.kitchen.drawn!, 1)), listOf(more.kitchen.drawn!, 1)[more.spot.i].kind, more.kitchen.tallUnits]).toEqual([108, "tall", 1]);
  });
  it("doors, drawers and a sink trade places at the same width, and the last half inch is found", () => {
    expect(at(change(L, { at: 0, i: 2 }, { kind: "drawers" }).kitchen, 0)).toBe("corner:36 dishwasher:24 drawers:36 drawers:18 range:30");
    const tight = { ...L, drawn: { ...L.drawn!, walls: [{ floor: list("corner:45 dishwasher:24 sink:36 filler:2.5 fridge:36.5") }, L.drawn!.walls[1]] } };
    const r = change(tight, { at: 0, i: 2 }, { width: 39 });
    expect(at(r.kitchen, 0)).toBe("corner:45 dishwasher:24 sink:38.5 fridge:36.5");
    expect(r.spot).toEqual({ at: 0, i: 2 });
  });
  it("puts the sink in the island, or the fridge on the other wall", () => {
    const sink = moveTo(L, { at: 0, i: 2 }, DRAWN_ISLAND);
    expect(listOf(sink.kitchen.drawn!, 0).some((p) => p.kind === "sink")).toBe(false);
    expect([total(listOf(sink.kitchen.drawn!, 0)), total(listOf(sink.kitchen.drawn!, DRAWN_ISLAND))]).toEqual([144, 72]);
    expect(listOf(sink.kitchen.drawn!, DRAWN_ISLAND)[sink.spot.i].kind).toBe("sink");
    const fridge = moveTo(L, { at: 1, i: 0 }, 0);
    expect(listOf(fridge.kitchen.drawn!, 0).map((p) => p.kind).at(-1)).toBe("fridge");
    expect(listOf(fridge.kitchen.drawn!, 1).at(-1)!.kind).toBe("corner");
  });
  it("puts another cabinet in the corner, on both walls at once", () => {
    const here = { at: 0, i: 0 };
    expect(cornerAt(L, here)).toBe("turn");
    expect(cornerAt(L, { at: 0, i: 1 })).toBeUndefined();
    const deep = setCorner(L, here, "deep");
    expect([at(deep.kitchen, 0), at(deep.kitchen, 1)]).toEqual(["corner:42 dishwasher:24 sink:36 drawers:12 range:30", "fridge:36 base:36 base:12 corner:24"]);
    expect([cornerAt(deep.kitchen, deep.spot), cornerAt(deep.kitchen, { at: 1, i: 3 })]).toEqual(["deep", "other"]);
    const none = setCorner(deep.kitchen, { at: 1, i: 3 }, "empty");
    expect([0, 1].map((w) => total(listOf(none.kitchen.drawn!, w)))).toEqual([144, 108]);
    expect(cornerAt(none.kitchen, { at: 0, i: 0 })).toBe("empty");
  });
  it("forgets the old cabinet codes, and lets listed wall cabinets follow after a move", () => {
    const r = move(L, { at: 1, i: 0 }, 1).kitchen;
    expect(r.cabinets).toBeUndefined();
    expect(r.drawn!.walls[1].upper).toBeUndefined();
    expect(L.cabinets).toHaveLength(1);
  });
  it("wall cabinets go on and off wall by wall", () => {
    const off = setUppers(L, 0, false);
    expect([hasUppers(L, 0), hasUppers(off, 0), hasUppers(off, 1), off.uppers]).toEqual([true, false, true, true]);
    expect(hasUppers(setUppers(off, 0, true), 0)).toBe(true);
    expect(setUppers(off, 1, false).uppers).toBe(false);
  });
  it("on a plan with no wall cabinets, each wall still has its own switch", () => {
    const bare: KitchenSpec = { ...L, uppers: false, drawn: { ...L.drawn!, walls: L.drawn!.walls.map((w) => ({ floor: w.floor })) } };
    const on = setUppers(bare, 0, true);
    expect([on.uppers, hasUppers(on, 0), hasUppers(on, 1)]).toEqual([true, true, false]);
    const off = setUppers(bare, 0, false);
    expect([off.uppers, hasUppers(off, 0), hasUppers(off, 1)]).toEqual([false, false, false]);
  });
  it("fills any room with cabinets somebody can build, and never touches the piece in hand", () => {
    const keep: DrawnFloor = { kind: "range", width: 48 };
    for (let room = 60; room <= 240; room += 1.5) {
      const out = fill([...list("base:24 sink:36"), keep, ...list("drawers:30 filler:2")], room, keep, 2);
      expect(out).toContain(keep);
      expect(out.every((p) => p.kind === "filler" || p.width >= 9)).toBe(true);
      expect(out.every((p) => p.kind !== "base" || p.width <= 36)).toBe(true);
      if (room >= 93) expect(Math.abs(total(out) - room)).toBeLessThan(0.02);
    }
  });
});
