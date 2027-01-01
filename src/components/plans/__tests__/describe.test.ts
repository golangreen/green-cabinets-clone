import { describe, expect, it } from "vitest";
import { areaSummary, formatRange } from "../describe";
import { makeArea } from "@/lib/plans/store";

describe("areaSummary", () => {
  it("says a kitchen in plain words", () => {
    const k = makeArea("kitchen");
    k.kitchen = { ...k.kitchen!, shape: "L", walls: [144, 108], island: { length: 96, depth: 36, seats: true } };
    expect(areaSummary(k)).toBe("Cabinets along 2 walls: 12 ft and 9 ft. Island: 8 ft, with seats. Wall cabinets above.");
  });
  it("covers every kind without jargon", () => {
    for (const kind of ["kitchen", "vanity", "closet", "paneling", "builtin", "bar"] as const) {
      const s = areaSummary(makeArea(kind));
      expect(s.length).toBeGreaterThan(5);
      expect(s).not.toMatch(/linear|TFL|decor|SKU|—/i);
    }
    expect(areaSummary(makeArea("vanity"))).toBe("Vanity 3 ft wide, 1 sink, floating on the wall.");
  });
  it("formats a price range", () => {
    expect(formatRange({ low: 18500, high: 22000 })).toBe("$18,500 to $22,000");
    expect(formatRange({ low: 100, high: 100 })).toBe("About $100");
  });
});
