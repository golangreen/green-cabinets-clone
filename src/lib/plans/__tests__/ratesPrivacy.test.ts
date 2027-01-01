// The example rates (in git, for CI) must not lead back to our real rates (not in git).
// On the owner's machine both files exist and this compares them. In CI rates.ts IS a
// copy of the example, so only the shape checks run there.

import { describe, expect, it } from "vitest";
import { RATES } from "@plans/rates.ts";
import { RATES as EXAMPLE } from "@plans/rates.example.ts";
import { markup, sellTable } from "@plans/engine.ts";
import { customerPrice } from "@plans/sell.ts";
import { defaultKitchen } from "@plans/layout.ts";
import { DEFAULT_MATERIALS } from "@plans/catalog.ts";
import type { Rates } from "@plans/rates.ts";
import type { Area, ProjectSpec } from "@plans/types.ts";

const same = JSON.stringify(RATES) === JSON.stringify(EXAMPLE);

/** Every money and hour number, by its path. */
function numbers(r: Rates): Map<string, number> {
  const out = new Map<string, number>();
  const walk = (v: unknown, at: string) => {
    if (typeof v === "number") out.set(at, v);
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, at ? `${at}.${k}` : k);
  };
  walk({ doors: r.doors, hardware: r.hardware, recipes: r.recipes, paintPerFrontSf: r.paintPerFrontSf }, "");
  return out;
}

describe("example rates", () => {
  it("have the same shape as the real ones", () => {
    expect(Object.keys(EXAMPLE.recipes).sort()).toEqual(Object.keys(RATES.recipes).sort());
    expect(Object.keys(EXAMPLE.tiers).sort()).toEqual(Object.keys(RATES.tiers).sort());
    expect(Object.keys(EXAMPLE.hardware).sort()).toEqual(Object.keys(RATES.hardware).sort());
    expect(Object.keys(EXAMPLE.doors).sort()).toEqual(Object.keys(RATES.doors).sort());
    expect(EXAMPLE.version).toBe("example");
    expect(EXAMPLE.salt.length).toBeGreaterThanOrEqual(32);
  });

  it.skipIf(same)("pick their own install and design rates, margins and salt", () => {
    expect(EXAMPLE.salt).not.toBe(RATES.salt);
    expect(EXAMPLE.install.perFt).not.toBe(RATES.install.perFt);
    expect(EXAMPLE.install.minimum).not.toBe(RATES.install.minimum);
    expect(EXAMPLE.designHour).not.toBe(RATES.designHour);
    expect(EXAMPLE.overhead).not.toBe(RATES.overhead);
    expect(EXAMPLE.contingency).not.toBe(RATES.contingency);
    expect(EXAMPLE.profit).not.toBe(RATES.profit);
    expect(Math.abs(markup(EXAMPLE) / markup(RATES) - 1)).toBeGreaterThan(0.02);
  });

  it.skipIf(same)("are not a rescale of the real numbers", () => {
    const real = numbers(RATES);
    const ex = numbers(EXAMPLE);
    // an old generator scaled every money field by one factor and every area field by another:
    // check each group on its own
    const groups: Record<string, number[]> = { money: [], area: [] };
    for (const [at, v] of real) {
      const e = ex.get(at);
      if (!(v > 0) || !(typeof e === "number" && e > 0)) continue;
      const group = /frontSf|paintSf/.test(at) ? "area" : "money";
      groups[group].push(Math.log(e / v));
    }
    for (const [group, logs] of Object.entries(groups)) {
      expect(logs.length, group).toBeGreaterThan(group === "area" ? 8 : 15);
      const mean = logs.reduce((s, x) => s + x, 0) / logs.length;
      const sd = Math.sqrt(logs.reduce((s, x) => s + (x - mean) ** 2, 0) / logs.length);
      expect(sd, group).toBeGreaterThan(0.05);
      // no common factor explains most of the group
      const sorted = [...logs].sort((a, b) => a - b);
      const median = sorted[Math.floor(sorted.length / 2)];
      expect(logs.filter((x) => Math.abs(x - median) < 0.005).length / logs.length, group).toBeLessThan(0.3);
    }
  });
});

describe("the price in plain groups", () => {
  const spec = (areas: Area[]): ProjectSpec => ({ version: 1, areas, materials: DEFAULT_MATERIALS, projectType: "home" });
  const jobs: Record<string, ProjectSpec> = {
    "a kitchen": spec([{ id: "k", kind: "kitchen", name: "Kitchen", kitchen: defaultKitchen() }]),
    "a kitchen and a vanity": spec([
      { id: "k", kind: "kitchen", name: "Kitchen", kitchen: defaultKitchen() },
      { id: "v", kind: "vanity", name: "Bath", vanity: { width: 48, depth: 21, sinks: 1, mount: "floating" } },
    ]),
    "a bench at the minimum": spec([{ id: "b", kind: "builtin", name: "Bench", builtin: { type: "bench", length: 36, height: 18, depth: 18 } }]),
  };
  // the numbers themselves never reach the test output: only booleans are compared
  for (const [name, job] of Object.entries(jobs)) {
    it(`${name}: only rounded ranges that add up to the range on screen`, () => {
      const p = customerPrice(job, sellTable(RATES));
      const groups = p.groups!;
      expect(groups.length).toBeGreaterThan(1);
      expect(groups.every((g) => Object.keys(g).sort().join() === "high,id,low")).toBe(true);
      expect(groups.every((g) => g.low % 50 === 0 && g.high % 50 === 0 && g.low > 0 && g.high >= g.low)).toBe(true);
      expect(groups.reduce((s, g) => s + g.low, 0) === p.total.low).toBe(true);
      expect(groups.reduce((s, g) => s + g.high, 0) === p.total.high).toBe(true);
    });
  }
  it("names no rate, hour, margin or cost", () => {
    const text = JSON.stringify(customerPrice(jobs["a kitchen"], sellTable(RATES)).groups);
    expect(/rate|hour|labor|overhead|profit|margin|cost|qty|unit/i.test(text)).toBe(false);
  });
});
