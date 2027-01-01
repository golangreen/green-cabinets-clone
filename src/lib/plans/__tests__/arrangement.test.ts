// The score the reader gets on test plans (scripts/plans/eval-read.mjs).
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { DrawnKitchen, KitchenSpec } from "@plans/types.ts";
import { inOrder, scoreArrangement } from "../../../../scripts/plans/arrangement.mjs";
import { normRead } from "../../../../supabase/functions/plan-read/normalize.ts";

const sample = (name: string) => JSON.parse(readFileSync(path.resolve(__dirname, `../../../../scripts/plans/samples/${name}.json`), "utf8"));
const read = (name: string) => {
  const s = sample(name);
  const a = normRead({ pages: [{ index: 0, kind: "cabinet-plan", millwork: true }], kitchens: [{ name: "Kitchen", sources: [{ page: 0, box: [0, 0, 900, 900] }], basis: "printed", count: 1, confidence: 0.9, ...s.areas[0].kitchen }] }, [0], "m").areas[0];
  return { expected: s.expect, kitchen: a.kitchen as KitchenSpec & { drawn: DrawnKitchen } };
};
const change = (k: KitchenSpec & { drawn: DrawnKitchen }, f: (d: DrawnKitchen) => void) => {
  const copy = structuredClone(k);
  f(copy.drawn);
  return copy;
};

describe("scoring what stands where", () => {
  it.each(["l-island", "u-window", "galley", "peninsula", "odd-wall", "l-elevations"])("%s read right is right", (name) => {
    const { expected, kitchen } = read(name);
    const s = scoreArrangement(expected, kitchen);
    expect(s.wrong).toBeUndefined();
    expect(s.right).toBe(true);
  });

  it("says so when there is no drawn kitchen", () => {
    expect(scoreArrangement({ walls: [["sink 36"]] }, { shape: "one-wall" })).toEqual({ drawn: false, right: false });
  });

  it("a wall read from the wrong end", () => {
    const { expected, kitchen } = read("galley");
    const s = scoreArrangement(expected, change(kitchen, (d) => d.walls[0].floor.reverse()));
    expect(s.right).toBe(false);
    expect(s.wrong).toEqual(["read the wrong way round: wall 1"]);
  });

  it("walls that changed places", () => {
    const { expected, kitchen } = read("galley");
    const s = scoreArrangement(expected, change(kitchen, (d) => d.walls.reverse()));
    expect(s.wrong).toContain("the walls changed places");
  });

  it("a width that is off, a piece too many, a piece missing", () => {
    const { expected, kitchen } = read("odd-wall");
    const of = expected.walls[0].filter((t: string) => !/open|filler/.test(t)).length;
    const wide = scoreArrangement(expected, change(kitchen, (d) => void (d.walls[0].floor[1].width += 3)));
    expect(wide.floor).toBe(`${of}/${of} in place, ${of - 1}/${of} right width`);
    const extra = scoreArrangement(expected, change(kitchen, (d) => void d.walls[0].floor.push({ kind: "base", width: 24 })));
    expect(extra.floor).toBe(`${of}/${of} in place, ${of}/${of} right width, 1 not on the plan`);
    expect(extra.right).toBe(false);
    const gone = scoreArrangement(expected, change(kitchen, (d) => void d.walls[0].floor.pop()));
    expect(gone.floor).toBe(`${of - 1}/${of} in place, ${of - 1}/${of} right width`);
  });

  it("of two cabinets of a kind it pairs the ones with the right widths", () => {
    const p = (kind: string, width: number) => ({ kind, width });
    expect(inOrder([p("base", 18), p("sink", 36)], [p("base", 30), p("base", 18), p("sink", 36)])).toEqual({ pieces: 2, widths: 2 });
  });
});
