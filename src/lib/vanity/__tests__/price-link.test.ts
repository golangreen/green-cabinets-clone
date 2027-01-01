import { describe, expect, it } from "vitest";
import { DEFAULT_DESIGN as D } from "../defaults";
import { fromOld, fromQuery, toQuery } from "../link";
import { inches, priceOf } from "../price";
import { fit, withStyle, withWidth } from "../rules";
import type { VanityDesign } from "../types";

const total = (p: Partial<VanityDesign>) => priceOf({ ...D, ...p }).total;

describe("the cabinet price (Golan's numbers)", () => {
  it.each([
    [{ width: 36, finish: "tafisa-muse" }, 648],
    [{ width: 48, finish: "tafisa-muse" }, 864],
    [{ width: 36, finish: "shinnoki-s4-pure-walnut" }, 900],
    [{ width: 48, finish: "egger-h1180-st37" }, 1056],
    [{ width: 48, finish: "agt-3092-tobac" }, 960],
    [{ width: 48, finish: "tafisa-muse", shelf: "both" as const }, 1164],
    [{ width: 48, finish: "tafisa-muse", shelf: "left" as const, openBase: true }, 1164],
    [{ width: 35.5, finish: "tafisa-muse" }, 639],
    [{ width: 48, finish: "tafisa-muse", qty: 3 }, 2592],
  ])("%o is $%i", (p, want) => expect(total(p)).toBe(want));
  it("adds the mirror cabinet and its light", () => {
    expect(total({ width: 36, finish: "tafisa-muse", piece: "set", cabinet: { ...D.cabinet, style: "led", width: 30 } })).toBe(648 + 540 + 150);
    expect(total({ finish: "tafisa-muse", piece: "cabinet", cabinet: { ...D.cabinet, style: "framed", width: 30 } })).toBe(540);
  });
  it("charges for handles by kind, metal and how many it takes", () => {
    const at = (p: Partial<VanityDesign>) => priceOf(fit({ ...D, width: 36, finish: "tafisa-muse", ...p }));
    // two drawers, 36 wide: 2 bars, 2 edge pulls, 4 knobs (two on a front over 30 wide)
    expect(at({ handle: "channel" }).total).toBe(648);
    expect(at({ handle: "bar", metal: "brass" }).total).toBe(648 + 2 * 33);
    expect(at({ handle: "edge", metal: "black" }).total).toBe(648 + 2 * 27);
    expect(at({ handle: "knob", metal: "nickel" }).total).toBe(648 + 4 * 26);
    expect(at({ handle: "push" }).total).toBe(648 + 2 * 42);
    expect(at({ handle: "bar", metal: "brass", qty: 3 }).total).toBe(3 * (648 + 2 * 33));
    expect(at({ handle: "knob", metal: "brass" }).lines.find((l) => /handle/i.test(l.label))).toEqual({ label: "4 round handles, brass", note: "$33 each", amount: 132 });
    expect(at({ handle: "push" }).lines.find((l) => /push/i.test(l.label))).toEqual({ label: "Push to open, 2 fronts", note: "$42 each", amount: 84 });
    expect(priceOf({ ...D, piece: "cabinet", handle: "bar" }).lines.some((l) => /handle/i.test(l.label))).toBe(false);
  });
  it("writes inches the way people say them", () => expect([48, 35.5, 41.0625, 0.75].map(inches)).toEqual(["48", "35 1/2", "41 1/16", "3/4"]));
});

describe("a design in a link", () => {
  it("is empty for the first design, short for a change, and comes back the same", () => {
    expect(toQuery(D)).toBe("");
    const d = fit({ ...withStyle(D, "four-drawer"), width: 72, sinks: 2, finish: "shinnoki-s4-pure-walnut", shelf: "middle", wallLeft: true, piece: "set", cabinet: { ...D.cabinet, width: 60, style: "framed" } });
    expect(fromQuery(toQuery(d))).toEqual(d);
    expect(toQuery({ ...D, width: 48, finish: "tafisa-muse" })).toBe("w=48&c=tafisa-muse");
  });
  it("ignores words it does not know and fixes sizes nobody can build", () => {
    const d = fromQuery("?w=900&c=nope&s=castle&t=tafisa-muse&p=rope&utm_source=x")!;
    expect([d.width, d.finish, d.style, d.counter, d.handle]).toEqual([48, D.finish, "two-drawer", D.counter, "channel"]);
    expect(fromQuery("?utm_source=x")).toBeNull();
  });
  it("opens a link from the old designer", () => {
    const old = { type: "both", vStyle: "float4", mStyle: "ledmirror", vW: 72, mW: 30, finish: "tafisa-kiss-curl", stone: "q-plata", vH: 22, vD: 21, sinks: "sink2", hardware: "none", hwfinish: "black", trap: "ptrap", vshelf: "none", vQty: 1, mQty: 1 };
    const d = fromQuery(`?s=${btoa(JSON.stringify(old)).replace(/=+$/, "")}`)!;
    expect([d.piece, d.style, d.width, d.sinks, d.finish, d.handle, d.metal, d.cabinet.style, d.cabinet.width]).toEqual(["set", "four-drawer", 72, 2, "tafisa-kiss-curl", "channel", "black", "led", 30]);
    expect(fromOld({ vStyle: "float2", vW: 60 })!.style).toBe("four-drawer");
    expect(fromQuery("?s=" + "a".repeat(60))).toBeNull();
  });
});

describe("changing the width", () => {
  it("moves to a style that can be built that wide", () => {
    expect(withWidth(D, 72)).toMatchObject({ width: 72, style: "four-drawer" });
    expect(withWidth(withStyle(D, "four-drawer"), 30)).toMatchObject({ width: 30, style: "two-drawer" });
    expect(withWidth(D, 18)).toMatchObject({ width: 18, style: "doors" });
    expect(withWidth(D, 200).width).toBe(96);
  });
});
