import { describe, expect, it } from "vitest";
import { DEFAULT_DESIGN } from "@/lib/vanity/defaults";
import { fromQuery, toQuery } from "@/lib/vanity/link";
import { fit, withStyle } from "@/lib/vanity/rules";
import { wantsFor } from "../contact";
import { designLink } from "../store";
import { fronts, short, summary } from "../words";

describe("the words say what is really there", () => {
  it("counts the drawers and doors on the vanity", () => {
    expect(fronts(DEFAULT_DESIGN)).toBe("2 drawers");
    expect(fronts(fit({ ...DEFAULT_DESIGN, mount: "standing" }))).toBe("3 drawers");
    expect(fronts(fit({ ...DEFAULT_DESIGN, openBase: true }))).toBe("1 drawer");
    expect(fronts(withStyle(DEFAULT_DESIGN, "doors"))).toMatch(/^\d doors?$/);
    for (const d of [fit({ ...DEFAULT_DESIGN, mount: "standing" }), fit({ ...DEFAULT_DESIGN, openBase: true })]) {
      expect(short(d).join()).not.toMatch(/two drawers/i);
      expect(JSON.stringify(summary(d))).not.toMatch(/two drawers/i);
    }
  });
});

describe("the link in the emails", () => {
  it("always holds the design, also the one nobody changed", () => {
    const q = new URL(designLink(DEFAULT_DESIGN)).search;
    expect(q).toBe(`?w=${DEFAULT_DESIGN.width}`);
    expect(toQuery(fromQuery(q)!)).toBe(toQuery(DEFAULT_DESIGN));
  });
});

describe("what we also price", () => {
  it("does not price stone for people who bring their own top", () => {
    expect(wantsFor({ ...DEFAULT_DESIGN, counter: "own" }).map((w) => w.id)).toEqual(["install", "sink", "splash", "remove"]);
  });
  it("has no stone, sink or faucet for a mirror cabinet alone", () => {
    expect(wantsFor({ piece: "cabinet", counter: "own" }).map((w) => w.id)).toEqual(["install", "remove"]);
    expect(wantsFor({ ...DEFAULT_DESIGN, piece: "set" })).toHaveLength(5);
  });
});
