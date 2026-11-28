import { describe, expect, it } from "vitest";
import { LEAD_FINISHES, LEAD_COUNTERS, PAINT_COLORS, tierOf, DEFAULT_MATERIALS } from "@plans/catalog.ts";
import { lookupFinish } from "../finishLookup";

describe("catalog", () => {
  it("every lead finish and counter exists with a picture or a color", () => {
    for (const id of [...LEAD_FINISHES, ...LEAD_COUNTERS, DEFAULT_MATERIALS.finish, DEFAULT_MATERIALS.counter, ...PAINT_COLORS.map((p) => p.id)]) {
      const f = lookupFinish(id);
      expect(f, id).toBeTruthy();
      expect(Boolean(f!.image || f!.hex), id).toBe(true);
    }
  });
  it("tiers come from the supplier", () => {
    expect(tierOf("tafisa-white--")).toBe("tfl");
    expect(tierOf("shinnoki-s4-pure-walnut")).toBe("veneer");
    expect(tierOf("paint:navy")).toBe("paint");
    expect(tierOf("egger-u961-st2")).toBe("egger");
  });
});
