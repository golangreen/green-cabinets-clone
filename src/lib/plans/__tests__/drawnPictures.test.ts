import { describe, expect, it } from "vitest";
import type { AreaLayout } from "@plans/types.ts";
import { layoutArea } from "@plans/layout.ts";
import { drawnFromLayout } from "@plans/drawn.ts";
import { elevationSvg, planSvg } from "../drawings";
import { counterSegments } from "../render3d/counters";
import { splitFronts } from "../render3d/fronts";
import { isOvenTower, ovenZone } from "../ovenTower";
import { kitchenArea, someKitchen } from "./fixtures/kitchenSpecs";
import { drawnKitchen } from "./fixtures/drawnWords";

const lay = (k: Parameters<typeof kitchenArea>[0]) => layoutArea(kitchenArea(k));
/** Every line and word of a drawing, whatever order it was drawn in (the pattern ids count up with every drawing). */
const same = (svg: string) => svg.replace(/gcp?[a-z]-?\w+/g, "id").split(/(?=<)/).sort().join("");
const tops = (l: AreaLayout) => counterSegments(l).map((s) => [s.run, Math.round(s.x0 * 100) / 100, Math.round(s.x1 * 100) / 100]);

describe("pictures of a kitchen that follows a plan", () => {
  it("are the pictures of our own plan when it is the same kitchen", () => {
    for (let n = 0; n < 40; n++) {
      const k = someKitchen(n);
      const own = lay(k);
      const l = lay({ ...k, drawn: drawnFromLayout(own, k) });
      expect(tops(l)).toEqual(tops(own));
      expect(same(planSvg(l)), `kitchen ${n}`).toBe(same(planSvg(own)));
      l.runs.forEach((_, r) => expect(same(elevationSvg(l, r)), `kitchen ${n} view ${r}`).toBe(same(elevationSvg(own, r))));
    }
  });
  it("the top stops at a fridge, an oven tower and bare floor", () => {
    const l = lay(drawnKitchen("one-wall", [210], ["base:36 fridge:36 sink:36 oven:30 base:24 open:24 base:24"]));
    expect(tops(l)).toEqual([[0, -1.5, 36], [0, 72, 108], [0, 138, 163], [0, 185, 211.5]]);
    const svg = elevationSvg(l, 0, { labels: "plain" });
    expect(svg).toContain("Wall oven");
    // four stretches of top on the plan, one band each in the front view
    expect(planSvg(l).length).toBeGreaterThan(1000);
  });
  it("an oven tower has drawers under the oven and doors over it", () => {
    const p = lay(drawnKitchen("one-wall", [120], ["sink:36 base:24 oven:30 base:30"])).runs[0].pieces.find((q) => q.kind === "tall")!;
    expect(isOvenTower(p)).toBe(true);
    const { from, to } = ovenZone(p.height);
    const fronts = splitFronts(p);
    expect(fronts.map((f) => f.type)).toEqual(["drawer", "drawer", "door", "door"]);
    expect(fronts.every((f) => f.y + f.h <= from + 0.1 || f.y >= to - 0.1)).toBe(true);
    expect(isOvenTower({ kind: "tall", label: "TP242490", height: 90 })).toBe(false);
  });
  it("a wall that ends with a stove has no stone and no panel past it", () => {
    const k = drawnKitchen("one-wall", [114], ["sink:36 dishwasher:24 base:24 range:30"]);
    const l = lay({ ...k, uppers: false });
    expect(tops(l)).toEqual([[0, -1.5, 84]]);
    const bands = (svg: string) => [...svg.matchAll(/data-top="([^"]+)"/g)].map((m) => m[1]);
    expect(bands(elevationSvg(l, 0))).toEqual(["-1.5 84"]);
    const ends = (svg: string) => [...svg.matchAll(/data-end="/g)].length;
    expect(ends(planSvg(l))).toBe(1);
    expect(ends(elevationSvg(l, 0))).toBe(1);
  });
  it("a dishwasher at an open end has its panel in the front view too", () => {
    const l = lay({ ...drawnKitchen("one-wall", [84], ["base:24 sink:36 dishwasher:24"]), uppers: false });
    expect([...elevationSvg(l, 0).matchAll(/data-end="([^"]+)"/g)].map((m) => m[1])).toEqual(["start", "end"]);
  });
  it("draw whatever stands there without breaking", () => {
    const lists: Array<[Parameters<typeof drawnKitchen>[0], number[], string[]]> = [
      ["one-wall", [60], ["open:12 range:30 open:18"]],
      ["L", [60, 60], ["corner:24 range:36", "fridge:36 corner:24"]],
      ["U", [60, 72, 60], ["oven:30 base:6 corner:24", "corner:24 sink:24 corner:24", "corner:24 tall:36"]],
      ["galley", [96, 60], ["tall:18 tall:18 base:60", "sink:30 open:30"]],
    ];
    for (const [shape, walls, list] of lists) {
      const l = lay(drawnKitchen(shape, walls, list));
      counterSegments(l);
      expect(planSvg(l)).not.toMatch(/NaN|undefined/);
      l.runs.forEach((_, r) => expect(elevationSvg(l, r)).not.toMatch(/NaN|undefined/));
    }
  });
});
