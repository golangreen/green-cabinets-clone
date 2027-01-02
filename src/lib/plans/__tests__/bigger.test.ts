// A bigger kitchen never costs less: a longer wall or an added pantry, same shape, same choices.
import { describe, expect, it } from "vitest";
import { sellTable } from "@plans/engine.ts";
import { customerPrice, priceCents } from "@plans/sell.ts";
import { DEFAULT_MATERIALS } from "@plans/catalog.ts";
import { defaultKitchen, layoutArea } from "@plans/layout.ts";
import { drawnFromLayout } from "@plans/drawn.ts";
import type { Area, KitchenSpec, ProjectSpec } from "@plans/types.ts";

const table = sellTable();
type K = Pick<KitchenSpec, "shape" | "walls"> & Partial<KitchenSpec>;
const area = (k: K): Area => ({ id: "a", kind: "kitchen", name: "Kitchen", kitchen: { ...defaultKitchen(), island: undefined, tallUnits: 0, ...k } });
const spec = (k: K): ProjectSpec => ({ version: 1, materials: DEFAULT_MATERIALS, areas: [area(k)] });
/** The price shown, or undefined when the screens say "we price this one by hand" (it does not fit, or something is missing). */
const price = (k: K) => {
  const p = customerPrice(spec(k), table);
  return p.handPriced ? undefined : p.total;
};
const range = (from: number, to: number, step = 6) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);
const island = { length: 72, depth: 36, seats: true };
const ft = (w: number[]) => w.map((x) => `${Math.floor(x / 12)}'${x % 12}"`).join(" x ");

/** Every step where a wall grows 6 in and the price goes down. */
function dips(shape: KitchenSpec["shape"], axes: number[][], over: Partial<KitchenSpec> = {}) {
  const out: string[] = [];
  const memo = new Map<string, ReturnType<typeof price>>();
  const at = (w: number[]) => {
    if (!memo.has(w.join())) memo.set(w.join(), price({ shape, walls: w, ...over }));
    return memo.get(w.join());
  };
  const walk = (i: number, w: number[]): void => {
    if (i < axes.length) return axes[i].forEach((v) => walk(i + 1, [...w, v]));
    w.forEach((v, a) => {
      if (v + 6 > axes[a][axes[a].length - 1] + 6) return;
      const w2 = w.map((x, j) => (j === a ? v + 6 : x));
      const [p, q] = [at(w), at(w2)];
      if (p && q && (q.low < p.low || q.high < p.high || q.mid < p.mid)) out.push(`${shape} ${ft(w)} -> ${ft(w2)}`);
    });
  };
  walk(0, []);
  return out;
}

const WITH: Array<[string, Partial<KitchenSpec>]> = [
  ["plain", {}],
  ["no wall cabinets", { uppers: false }],
  ["a pantry", { tallUnits: 1 }],
  ["an island", { island }],
  ["a window", { window: { wall: 0, width: 36 } }],
];

describe("a longer wall never lowers the price", () => {
  for (const [name, over] of WITH) {
    it(`one wall, ${name}`, () => expect(dips("one-wall", [range(84, 234)], over)).toEqual([]));
    it(`L, ${name}`, () => expect(dips("L", [range(60, 138), range(60, 126)], over)).toEqual([]), 30000);
    it(`galley, ${name}`, () => expect(dips("galley", [range(84, 162, 12), range(84, 162, 12)], over)).toEqual([]), 30000);
    it(`U, ${name}`, () => expect(dips("U", [range(60, 108, 24), range(84, 156, 6), range(72, 120, 24)], over)).toEqual([]), 60000);
  }
});

describe("one inch more", () => {
  // Cabinets come in 3 in steps: a 90 in wall can be a perfect fit and a 91 in one not.
  const steps = (shape: KitchenSpec["shape"], rest: number[], from: number, to: number, over: Partial<KitchenSpec>, counter: string) => {
    const out: number[] = [];
    let last: number | undefined;
    for (let w = from; w <= to; w++) {
      const p = customerPrice({ ...spec({ shape, walls: [w, ...rest], ...over }), materials: { ...DEFAULT_MATERIALS, counter } }, table);
      const now = p.handPriced ? undefined : priceCents({ ...spec({ shape, walls: [w, ...rest], ...over }), materials: { ...DEFAULT_MATERIALS, counter } }, table).total;
      if (now && last) out.push(now / last - 1);
      last = now ?? last;
    }
    return out;
  };
  for (const counter of [DEFAULT_MATERIALS.counter, "none"])
    for (const [name, over] of WITH)
      it(`hardly ever lowers the price, and never by much: ${name}, ${counter === "none" ? "without stone" : "with stone"}`, () => {
        const all = [
          ...steps("one-wall", [], 84, 240, over, counter),
          ...steps("L", [90], 72, 144, over, counter),
          ...steps("L", [108], 72, 144, over, counter),
          ...steps("galley", [108], 84, 144, over, counter),
          ...steps("U", [96, 96], 84, 120, over, counter),
        ];
        const less = all.filter((d) => d < -0.005);
        expect(Math.min(...all)).toBeGreaterThan(-0.03);
        expect(less.length / all.length).toBeLessThan(0.012);
      }, 60000);

  it("8 ft 1 in is not cheaper than 8 ft", () => {
    const at = (w: number[], over: Partial<KitchenSpec>) => price({ shape: "L", walls: w, ...over })!.mid!;
    const window = { window: { wall: 0, width: 36 } };
    expect(at([97, 108], window)).toBeGreaterThanOrEqual(at([96, 108], window));
    expect(at([94, 96], { uppers: false })).toBeGreaterThanOrEqual(at([93, 96], { uppers: false }));
  });
});

describe("\"Move things around\" and nothing moved", () => {
  const moved = (k: K): K => {
    const a = area(k);
    return { ...a.kitchen!, drawn: drawnFromLayout(layoutArea(a), a.kitchen!) };
  };
  it("is the same kitchen at the same price", () => {
    const off: string[] = [];
    let held = 0;
    for (const shape of ["one-wall", "L", "galley"] as const)
      for (let a = 90; a <= 150; a += 5)
        for (const b of shape === "one-wall" ? [0] : [90, 96, 109, 120]) {
          const k: K = { shape, walls: b ? [a, b] : [a] };
          const [own, same] = [priceCents(spec(k), table), priceCents(spec(moved(k)), table)];
          if (own.heldAdded) held++;
          if (Math.abs(own.total - same.total) > 100) off.push(`${shape} ${ft(k.walls)}: ${own.total / 100} -> ${same.total / 100}`);
        }
    expect(held).toBeGreaterThan(10);
    expect(off).toEqual([]);
  });

  it("a kitchen that is really different is priced as it is drawn", () => {
    const k = moved({ shape: "L", walls: [91, 90] });
    const walls = k.drawn!.walls.map((w, i) => (i ? w : { ...w, upper: [] }));
    expect(priceCents(spec({ ...k, drawn: { ...k.drawn!, walls } }), table).heldAdded).toBe(0);
  });
});

describe("an added pantry never lowers the price", () => {
  it("a U with a 36 in stove: a shorter look back misses these", () => {
    const at = (w: number[], over: Partial<KitchenSpec>) => priceCents(spec({ shape: "U", walls: w, ...over }), table).total;
    const stove = { appliances: { ...defaultKitchen().appliances, rangeWidth: 36 } };
    expect(at([96, 102, 96], { ...stove, tallUnits: 1, uppers: false })).toBeGreaterThanOrEqual(at([96, 102, 96], { ...stove, tallUnits: 0, uppers: false }) - 100);
    expect(at([84, 96, 96], { ...stove, tallUnits: 1 })).toBeGreaterThanOrEqual(at([78, 96, 96], { ...stove, tallUnits: 1 }) - 100);
    expect(at([114, 102, 108], { ...stove, tallUnits: 2, uppers: false, window: { wall: 0, width: 36 } })).toBeGreaterThanOrEqual(at([114, 96, 108], { ...stove, tallUnits: 2, uppers: false, window: { wall: 0, width: 36 } }) - 100);
  });

  const sizes: Array<[KitchenSpec["shape"], number[][]]> = [
    ["one-wall", [range(108, 240)]],
    ["L", [range(84, 192, 12), range(84, 168, 12)]],
    ["galley", [range(96, 168, 12), range(96, 168, 12)]],
    ["U", [range(84, 132, 12), range(96, 156, 12), range(84, 132, 12)]],
  ];
  for (const [shape, axes] of sizes)
    for (const isl of [undefined, island])
      it(`${shape}${isl ? " with an island" : ""}`, () => {
        const bad: string[] = [];
        const walk = (i: number, w: number[]): void => {
          if (i < axes.length) return axes[i].forEach((v) => walk(i + 1, [...w, v]));
          const [p, q] = [price({ shape, walls: w, island: isl }), price({ shape, walls: w, island: isl, tallUnits: 1 })];
          if (p && q && (q.low < p.low || q.high < p.high)) bad.push(ft(w));
        };
        walk(0, []);
        expect(bad).toEqual([]);
      }, 30000);
});

describe("the layout itself does not flip from size to size", () => {
  const corners = (walls: number[], shape: KitchenSpec["shape"] = "U") => layoutArea(area({ shape, walls })).runs.flatMap((r) => r.pieces).filter((p) => p.kind === "corner-base").map((p) => p.width);

  it("a U keeps both corner cabinets when its middle wall grows from 7 ft to 7 ft 6 in", () => {
    expect(corners([108, 84, 108])).toEqual([42, 42]);
    expect(corners([108, 90, 108])).toEqual([45, 45]);
  });

  it("an L with both walls 10 ft or more keeps its corner cabinet, window or not", () => {
    for (const walls of [[120, 144], [126, 192], [132, 156], [180, 120]])
      for (const window of [undefined, { wall: 0, width: 36 }, { wall: 1, width: 48 }]) {
        const n = layoutArea(area({ shape: "L", walls, window })).runs.flatMap((r) => r.pieces).filter((p) => p.kind === "corner-base").length;
        expect([ft(walls), window?.wall, n]).toEqual([ft(walls), window?.wall, 1]);
      }
  });

  it("a pantry never pushes an island out that fits without it", () => {
    for (const walls of [[90, 156], [90, 174], [126, 108], [168, 144]]) {
      const has = (tallUnits: number) => layoutArea(area({ shape: "L", walls, island, tallUnits })).runs.some((r) => r.island);
      if (has(0)) expect([ft(walls), has(1)]).toEqual([ft(walls), true]);
    }
  });
});
