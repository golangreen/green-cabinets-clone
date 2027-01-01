// The customer's design page says what works and what we still work out, and never claims more.
import { describe, expect, it } from "vitest";
import type { Area } from "@plans/types.ts";
import { makeArea } from "@/lib/plans/areas";
import { layoutNotes } from "../ProposalRoom";

const kitchen = (walls: number[], shape: "one-wall" | "L"): Area => {
  const a = makeArea("kitchen");
  return { ...a, kitchen: { ...a.kitchen!, shape, walls, island: undefined } };
};

describe("the kitchen notes on the design page", () => {
  it("a 9 ft wall misses some guidelines, so the page does not say it follows them", () => {
    const n = layoutNotes(kitchen([108], "one-wall"));
    expect(n.open.length).toBeGreaterThan(0);
    expect(n.intro).not.toMatch(/follows/);
    expect(n.open.join(" ")).not.toMatch(/We will suggest/);
  });
  it("a roomy kitchen says so", () => {
    const n = layoutNotes(kitchen([168, 132], "L"));
    expect(n.open).toEqual([]);
    expect(n.good.length).toBeGreaterThan(2);
    expect(n.intro).toMatch(/follows the planning guidelines/);
  });
  it("other rooms have none", () => {
    expect(layoutNotes(makeArea("closet"))).toEqual({ good: [], open: [], intro: "" });
  });
});
