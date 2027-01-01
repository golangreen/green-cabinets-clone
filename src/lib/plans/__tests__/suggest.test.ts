// Small kitchens: the one change a designer says first, as a button.
import { describe, expect, it } from "vitest";
import { defaultKitchen, layoutArea, suggestFix } from "@plans/layout.ts";
import type { Area, KitchenSpec } from "@plans/types.ts";

const kitchen = (over: Partial<KitchenSpec>): Area => ({ id: "k", kind: "kitchen", name: "Kitchen", kitchen: { ...defaultKitchen(), island: undefined, tallUnits: 0, ...over } });
const misses = (a: Area) => layoutArea(a).checks.filter((c) => !c.ok).map((c) => c.id);

describe("suggestFix", () => {
  it("one wall 10 ft and U 9x9x9 (the judge's): a 30 in fridge", () => {
    const wall = suggestFix(kitchen({ shape: "one-wall", walls: [120] }))!;
    expect(wall.button).toBe("Use a 30 in fridge");
    expect(wall.kitchen.appliances.fridgeWidth).toBe(30);
    expect(wall.removes).toBeGreaterThanOrEqual(1);
    const u = suggestFix(kitchen({ shape: "U", walls: [108, 108, 108] }))!;
    expect([u.button, u.left]).toEqual(["Use a 30 in fridge", 0]);
  });

  it("says nothing when nothing is wrong, nothing helps, or it is not a kitchen", () => {
    expect(suggestFix(kitchen({ shape: "L", walls: [144, 108] }))).toBeUndefined();
    expect(suggestFix({ id: "c", kind: "closet", name: "Closet", closet: { type: "reach-in", walls: [72], height: 84, doors: true } })).toBeUndefined();
    expect(suggestFix({ id: "k", kind: "kitchen", name: "Kitchen" })).toBeUndefined();
  });

  it("every suggestion is true: it removes that many, adds none, changes one appliance and nothing else", () => {
    let some = 0;
    const words = new Set<string>();
    const all: KitchenSpec[] = [];
    for (let w = 72; w <= 168; w += 6) all.push(kitchen({ shape: "one-wall", walls: [w] }).kitchen!);
    for (let a = 72; a <= 132; a += 12) for (let b = 72; b <= 120; b += 12) all.push(kitchen({ shape: "L", walls: [a, b] }).kitchen!, kitchen({ shape: "galley", walls: [a, b] }).kitchen!);
    for (let a = 72; a <= 120; a += 24) for (let b = 84; b <= 120; b += 12) all.push(kitchen({ shape: "U", walls: [a, b, a] }).kitchen!);
    for (const k of all) {
      const before = JSON.stringify(k);
      const area = { id: "k", kind: "kitchen" as const, name: "Kitchen", kitchen: k };
      const fix = suggestFix(area);
      expect(JSON.stringify(k)).toBe(before);
      const was = misses(area);
      if (!fix) continue;
      some++;
      words.add(fix.button);
      const now = misses({ ...area, kitchen: fix.kitchen });
      const tag = `${k.shape} ${k.walls}: ${fix.button}`;
      expect([tag, was.length - now.length, now.length]).toEqual([tag, fix.removes, fix.left]);
      expect([tag, now.filter((id) => !was.includes(id))]).toEqual([tag, []]);
      expect({ ...fix.kitchen, appliances: k.appliances }).toEqual(k);
      const changed = Object.keys(fix.kitchen.appliances).filter((key) => (fix.kitchen.appliances as Record<string, unknown>)[key] !== (k.appliances as Record<string, unknown>)[key]);
      expect([tag, changed.length]).toEqual([tag, 1]);
      // what the button says is what stands in the kitchen
      const pieces = layoutArea({ ...area, kitchen: fix.kitchen }).runs.flatMap((r) => r.pieces);
      if (/fridge/.test(fix.button)) expect([tag, pieces.find((p) => p.kind === "fridge")?.label]).toEqual([tag, `REF${fix.kitchen.appliances.fridgeWidth}`]);
      if (/stove/.test(fix.button)) expect([tag, pieces.find((p) => p.kind === "range")?.label]).toEqual([tag, `R${fix.kitchen.appliances.rangeWidth}`]);
    }
    expect(some).toBeGreaterThan(20);
    for (const w of words) expect(["Use a 36 in fridge", "Use a 30 in fridge", "Use a 24 in fridge", "Use a 30 in stove", "Use a 24 in stove", "Leave out the dishwasher"]).toContain(w);
  });

  it("leaving out the dishwasher has to help something else", () => {
    for (let w = 78; w <= 168; w += 3) {
      const a = kitchen({ shape: "one-wall", walls: [w] });
      const fix = suggestFix(a);
      if (fix?.id !== "dishwasher") continue;
      const now = misses({ ...a, kitchen: fix.kitchen });
      expect([w, misses(a).some((id) => id !== "dw" && !now.includes(id))]).toEqual([w, true]);
    }
  });

  it("a big kitchen is never told to give up its dishwasher or take a small stove", () => {
    for (const walls of [[180, 144], [216, 168], [240, 108]])
      for (const island of [undefined, { length: 96, depth: 40, seats: true }]) {
        const fix = suggestFix(kitchen({ shape: "L", walls, island, tallUnits: 2 }));
        if (fix) expect(fix.button).toMatch(/fridge|30 in stove/);
      }
  });
});
