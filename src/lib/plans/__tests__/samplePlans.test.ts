// Six made-up kitchen plans (scripts/plans/samples, drawn as sheets by scripts/plans/draw_plan.py):
// what a reader writes down that follows the prompt, and the kitchen we then draw and price.
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { drawnCheck } from "@plans/drawn.ts";
import { layoutArea } from "@plans/layout.ts";
import { areaLines } from "@plans/takeoff.ts";
import type { Materials, Piece } from "@plans/types.ts";
import { normRead } from "../../../../supabase/functions/plan-read/normalize.ts";

const DIR = path.resolve(__dirname, "../../../../scripts/plans/samples");
interface Sample {
  set: string;
  areas: Array<{ kitchen: Record<string, unknown> }>;
  reading?: Record<string, unknown>;
  /** By hand, as you stand in the room: every wall left to right. */
  expect: { walls: string[][]; uppers?: string[][]; island?: string[]; peninsula?: string[]; window?: { wall: number; width: number } };
}
const samples: Sample[] = readdirSync(DIR).map((f) => JSON.parse(readFileSync(path.join(DIR, f), "utf8")));

const read = (kitchen: Record<string, unknown>) =>
  normRead({ pages: [{ index: 0, kind: "cabinet-plan", millwork: true }], projectType: "home", kitchens: [{ name: "Kitchen", sources: [{ page: 0, box: [100, 100, 700, 700] }], measure: "", basis: "printed", count: 1, confidence: 0.95, ...kitchen }] }, [0], "m").areas[0];
const words = (list?: Array<{ kind: string; width: number }>) => list?.map((p) => `${p.kind} ${p.width}`);

describe.each(samples.map((s) => [s.set, s] as const))("%s", (_name, s) => {
  const answers = [s.areas[0].kitchen, ...(s.reading ? [{ ...s.areas[0].kitchen, ...s.reading }] : [])];

  it("is the kitchen on the plan, wall by wall", () => {
    for (const a of answers) {
      const area = read(a);
      const d = area.kitchen!.drawn!;
      expect(d.walls.map((w) => words(w.floor))).toEqual(s.expect.walls);
      if (s.expect.uppers) expect(d.walls.map((w) => words(w.upper))).toEqual(s.expect.uppers);
      expect(words(d.island)).toEqual(s.expect.island);
      expect(words(d.peninsula)).toEqual(s.expect.peninsula);
      expect(area.kitchen!.window).toEqual(s.expect.window);
      expect(area.check).toBeUndefined();
      expect(drawnCheck(area.kitchen!)).toEqual([]);
    }
  });

  it("is drawn and priced with exactly those pieces", () => {
    const area = read(s.areas[0].kitchen);
    const layout = layoutArea(area);
    expect(layout.drawn).toBe(true);
    expect(layout.leftOut).toEqual([]);
    const low = (p: Piece) => p.elevation < 1 && p.kind !== "end-panel";
    const lists = [...s.expect.walls, ...(s.expect.peninsula ? [s.expect.peninsula] : []), ...(s.expect.island ? [s.expect.island] : [])];
    // everything but corners and bare floor stands at its place, inch for inch
    lists.forEach((list, r) => {
      const run = layout.runs[r];
      for (const t of list) {
        const [kind, width] = t.split(" ");
        if (kind === "corner" || kind === "open" || kind === "filler") continue;
        const all = list.filter((x) => x === t).length;
        expect(run.pieces.filter((p) => low(p) && Math.abs(p.width - Number(width)) < 0.01).length, `${s.set} run ${r} ${t}`).toBeGreaterThanOrEqual(all);
      }
    });
    // the price list counts the same boxes: what is printed on the plan does not change it
    const spec = { materials: { door: "slab", finish: "tafisa-sheer-beauty", counter: "raphael-calacatta-statuario", hardware: "brass" } as Materials };
    const lines = areaLines(spec, area, layout);
    expect(lines.length).toBeGreaterThan(3);
    expect(areaLines(spec, { ...area, kitchen: { ...area.kitchen!, cabinets: [] } }, layout)).toEqual(lines);
  });
});
