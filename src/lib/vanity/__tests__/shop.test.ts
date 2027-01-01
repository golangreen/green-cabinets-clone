// What the cabinet maker reads, point by point. Each test is one thing the shop had to call about.
import { describe, expect, it } from "vitest";
import { isFlatMirror, layoutCabinet, mirrorName } from "../cabinet";
import { FINISHES } from "../catalog";
import { DEFAULT_DESIGN as D } from "../defaults";
import { frontDrawing, notchDrawing } from "../drawing";
import { countFronts, layoutVanity } from "../layout";
import { fromOld, fromQuery, openLink, toQuery } from "../link";
import { vanityParts } from "../parts";
import { priceOf } from "../price";
import { STYLES, canHaveTwoSinks, fit, heightRange, sinkSides, styleOf, withStyle, withWidth } from "../rules";
import { finishKind, finishWords, notInPrice } from "../say";
import { checks, frontsText, shopSheet, shopText } from "../sheet";
import type { VanityDesign } from "../types";

const of = (p: Partial<VanityDesign>) => fit({ ...withStyle(D, p.style ?? D.style), ...p });
const mirror = (c: Partial<VanityDesign["cabinet"]>, piece: VanityDesign["piece"] = "cabinet") => of({ piece, cabinet: { ...D.cabinet, ...c } });
const row = (d: VanityDesign, label: string, section?: string) =>
  shopSheet(d)
    .sections.filter((s) => !section || s.title === section)
    .flatMap((s) => s.rows)
    .find(([l]) => l === label)?.[1];
const text = (d: VanityDesign) => shopText(d, priceOf(d), "https://greencabinetsny.com/designer");

describe("what the sheet says about the cabinet", () => {
  it("channel: a 1/2 rail with its face 1 in behind the back of the fronts", () => {
    expect(row(D, "Channel rails")).toMatch(/^34 1\/2 x 1 7\/8 x 1\/2, 2 pieces\. Same finish\. One over each row, its face 1 behind the back of the fronts/);
    expect(row(of({ handle: "bar" }), "Channel rails")).toBeUndefined();
  });
  it("both hanging rails are 3/4 plywood, and the 1/4 back is never what holds the stone", () => {
    expect(row(D, "Hanging rail, top")).toMatch(/^34 1\/2 x 5 x 3\/4 plywood, 1 piece/);
    expect(row(D, "Hanging rail, bottom")).toMatch(/^34 1\/2 x 3 x 3\/4 plywood, 1 piece/);
    expect(row(D, "Screws")).toContain("both hanging rails");
  });
  it("the two rails really have wood in the wall behind them", () => {
    for (const d of [D, of({ style: "powder", width: 24 }), of({ style: "stone-apron", width: 60, sinks: 2 }), of({ style: "four-drawer", width: 72, sinks: 2 })]) {
      const L = layoutVanity(d);
      const top = row(d, "Blocking at the top")!;
      const low = row(d, "Blocking at the bottom")!;
      const num = (t: string) => t.split(" ").reduce((n, p) => n + (p.includes("/") ? Number(p.split("/")[0]) / Number(p.split("/")[1]) : Number(p)), 0);
      // the middle of each rail, where the lags go
      const [hi, lo] = top.match(/from ([\d /]+?) down to ([\d /]+?) above/)!.slice(1).map(num);
      const rail = vanityParts(d, L).filter((p) => p.name === "Hanging rail, top").flatMap((p) => p.solids);
      const mid = Math.max(...rail.map((q) => q.y1)) - 1.25;
      expect(hi).toBeGreaterThanOrEqual(mid);
      expect(lo).toBeLessThanOrEqual(mid);
      expect(Math.abs(num(low.match(/centered ([\d /]+?) above/)![1]) - (L.y0 + 1.5))).toBeLessThan(0.1);
    }
  });
  it("finished ends run to the floor with a toe notch, and a base holds the bottom", () => {
    const d = of({ mount: "standing" });
    expect(row(d, "Ends")).toContain("They run to the floor. Toe notch at the front, 3 deep x 4 high");
    for (const l of ["Toe kick", "Back board of the base", "Cross pieces in the base"]) expect(row(d, l), l).toBeTruthy();
    expect(row(D, "Ends")).not.toContain("floor");
  });
  it("a wall at a side: the space, the smaller cabinet, the strip, and a stone from a template", () => {
    const d = of({ wallLeft: true });
    expect(row(d, "Space the customer gave")).toContain("36 wide");
    expect(row(d, "Cabinet")).toMatch(/^35 1\/2 wide/);
    expect(row(d, "Scribe strips") ?? row(d, "Scribe strip")).toContain("1/2");
    expect(row(d, "At the wall") ?? row(d, "At the walls")).toContain("template");
    expect(priceOf(d).total).toBe(priceOf(D).total);
    expect(row(D, "Space the customer gave")).toBeUndefined();
  });
  it("walls nobody marked are not called open", () => {
    expect(row(D, "Left end")).toMatch(/^Not marked by the customer\. Check at the measure\./);
    expect(row(of({ wallLeft: true }), "Left end")).toBe("Against a wall");
    expect(row(of({ wallLeft: true }), "Right end")).toMatch(/^Not marked by the customer/);
  });
  it("says what the color really is", () => {
    for (const f of FINISHES) {
      expect(finishKind(f.id), f.id).toBe(f.real ? "real wood veneer" : f.wood ? "wood look panel" : f.group === "stone" ? "stone look panel" : "one-color panel");
      expect(finishWords(f.id)).toBe(`${f.name} by ${f.brand}, ${finishKind(f.id)}`);
      expect(row(of({ finish: f.id }), "Finish")).toBe(`${f.brand} ${f.name}, ${finishKind(f.id)}`);
    }
    expect([finishKind("nope"), finishWords("nope")]).toEqual(["", "To choose"]);
  });
  it("handles: how many, how long, and where they go", () => {
    expect(row(of({ style: "doors", handle: "bar" }), "Where the handles go")).toContain("1 3/4 in from the free edge");
    expect(row(of({ width: 48, handle: "knob" }), "Handles")).toBe("Knobs, 1 1/4, brass: 4 in all (two on a front over 30 wide)");
    expect(row(of({ handle: "bar" }), "Where the handles go")).toContain("half way up, in the middle");
  });
  it("names every shop standard it assumes", () => {
    for (const l of ["Fronts", "Panels", "Wood nobody sees", "Drawer boxes"]) expect(row(D, l, "How it is built (shop standard)"), l).toBeTruthy();
  });
  it("the email about the price and the sheet say the same about what is not in it", () => {
    expect(notInPrice("vanity")).toBe("Not in this price: stone top, sink, faucet, mirror, delivery, installation, connecting the water and sales tax. Your quote will list them.");
    expect(notInPrice("set")).not.toContain("mirror");
    expect(notInPrice("cabinet")).toBe("Not in this price: delivery, installation and sales tax. Your quote will list them.");
    expect(text(D)).toContain(`Total: $648. ${notInPrice("vanity")}`);
  });
  it("nothing for the customer talks about traps, and nothing anywhere has a long dash", () => {
    for (const d of [D, of({ width: 24 }), of({ drain: "floor" }), of({ style: "six-drawer", width: 96 }), mirror({ style: "led" }, "set")]) {
      expect(checks(d).join(" ")).not.toMatch(/P-trap|U-cut|[\u2013\u2014]/);
      expect(text(d)).not.toMatch(/[\u2013\u2014]/);
    }
  });
});

describe("the mirror cabinet and the lighted mirror", () => {
  it("lists every part of a mirror cabinet", () => {
    const d = mirror({ style: "framed", width: 48 });
    for (const l of ["Ends", "Top and bottom", "Back", "Uprights", "Shelves behind the doors", "Mirror doors", "Hinges", "Opening the doors", "Screws", "Weight to hold"]) expect(row(d, l, "Mirror cabinet"), l).toBeTruthy();
    expect(row(d, "Mirror doors")).toMatch(/^14 3\/4 x 30 1\/4, 3 pieces\. Inset, 1\/8 gap all around/);
  });
  it("the lighted mirror is flat, hard-wired, and waits for the office", () => {
    const d = mirror({ style: "led", width: 36 });
    expect([isFlatMirror(d.cabinet), mirrorName(d.cabinet), mirrorName(D.cabinet)]).toEqual([true, "Lighted mirror, no storage", "Mirror cabinet"]);
    const all = text(d);
    for (const w of ["CONFIRM WITH THE OFFICE", "Light strip", "Power supply", "Hard-wired by a licensed electrician", "1 3/4 in all"]) expect(all).toContain(w);
    expect(all).not.toMatch(/hinge|shelves behind/i);
    expect(layoutCabinet(d.cabinet).doors).toHaveLength(1);
    expect(mirror({ style: "led", mount: "recessed" }).cabinet.mount).toBe("surface");
    expect(frontDrawing(d)).toContain("Lighted mirror 36 wide x 32 high x 1 3/4 thick");
    expect(checks(d)).toContain("The lighted mirror is flat. There is no storage behind it.");
  });
});

describe("the price lines", () => {
  it("add up to the total, in whole dollars, for every color, width and piece", () => {
    for (const f of FINISHES)
      for (const width of [30.5, 36, 41.0625, 47.3125])
        for (const piece of ["vanity", "set", "cabinet"] as const)
          for (const qty of [1, 3]) {
            const p = priceOf(of({ finish: f.id, width, piece, qty, shelf: "left", cabinet: { ...D.cabinet, width: 30.5, style: "led" } }));
            const amounts = p.lines.map((l) => l.amount);
            expect(amounts.every(Number.isInteger), f.id).toBe(true);
            expect(amounts.reduce((a, b) => a + b, 0), `${f.id} ${width} ${piece} ${qty}`).toBe(p.total);
          }
  });
  it("the total is still the same sum, rounded once", () => {
    const d = of({ finish: "shinnoki-s4-natural-oak", width: 30.5, piece: "set", cabinet: { ...D.cabinet, width: 30.5, style: "framed" } });
    const rate = priceOf(of({ finish: d.finish, width: 36 })).total / 36;
    expect(priceOf(d).total).toBe(Math.round(30.5 * rate * 2));
  });
});

describe("links", () => {
  it("every drain answer survives a link, and nobody asked means not sure", () => {
    expect(D.drain).toBe("unsure");
    for (const drain of ["wall", "floor", "unsure"] as const) expect(fromQuery(`?w=36&${toQuery({ ...D, drain })}`)!.drain).toBe(drain);
    expect(fromQuery("?w=48&dr=wall")!.drain).toBe("wall");
    expect(fromOld({ vW: 48, trap: "strap" })!.drain).toBe("floor");
    expect(fromOld({ vW: 48, trap: "ptrap" })!.drain).toBe("unsure");
  });
  it("the first design needs no words in its link", () => {
    expect(toQuery(fit(D))).toBe("");
    expect(toQuery(fromQuery("?w=36")!)).toBe("");
    for (const s of STYLES) {
      const d = withStyle(D, s.id);
      expect(fit(d), s.id).toEqual(d);
      expect(fromQuery(`?w=${d.width}&${toQuery(d)}`), s.id).toEqual(d);
    }
  });
  it("tells what an old link asked for that cannot be built", () => {
    const old = (o: object) => openLink(`?s=${btoa(JSON.stringify(o)).replace(/=+$/, "")}`)!;
    const lost = old({ type: "vanity", vStyle: "float2", vW: 30, vshelf: "left" });
    expect(lost.design.shelf).toBe("none");
    expect(lost.left.join()).toMatch(/open shelf does not fit.*price is lower/);
    expect(old({ type: "vanity", vStyle: "float2", vW: 48, vshelf: "left" }).left).toEqual([]);
    expect(old({ type: "vanity", vStyle: "float4", vW: 48, sinks: "sink2" }).left.join()).toContain("Two sinks need 60 inches");
    expect(openLink("?w=48")!.left).toEqual([]);
    expect(openLink("?utm_source=x")).toBeNull();
    expect(openLink("?w=36&wr=1")!.design).toEqual(fromQuery("?w=36&wr=1"));
  });
});

describe("helpers for the page", () => {
  it("counts what is really on the front", () => {
    expect(countFronts(D)).toEqual({ drawers: 2, doors: 0, fixedFronts: 0, openShelves: 0 });
    expect(countFronts(of({ width: 24 }))).toEqual({ drawers: 1, doors: 0, fixedFronts: 1, openShelves: 0 });
    expect(countFronts(of({ style: "doors-drawers", width: 72, sinks: 2 }))).toEqual({ drawers: 2, doors: 4, fixedFronts: 0, openShelves: 0 });
    expect(countFronts(of({ width: 48, shelf: "left", openBase: true }))).toMatchObject({ openShelves: 2 });
    expect(countFronts(mirror({}))).toEqual({ drawers: 0, doors: 0, fixedFronts: 0, openShelves: 0 });
    expect(frontsText(of({ width: 24 }))).toMatch(/1 drawer/);
  });
  it("offers only the places a sink can go, and every offer is built there", () => {
    expect(sinkSides(D)).toEqual(["center"]);
    expect(sinkSides(of({ style: "four-drawer", width: 60 }))).toEqual(["left", "right"]);
    expect(sinkSides(of({ style: "stone-apron", width: 72 }))).toEqual(["left", "center", "right"]);
    expect(sinkSides(of({ style: "four-drawer", width: 72, sinks: 2 }))).toEqual([]);
    for (const s of STYLES)
      for (const width of [s.min, 36, 48, 60, 72, s.max]) {
        const d = of({ style: s.id, width, sinks: 1 });
        const sides = sinkSides(d);
        for (const side of ["left", "center", "right"] as const) {
          const built = fit({ ...d, sinkSide: side });
          expect(built.sinkSide, `${s.id} ${width} ${side}`).toBe(sides.includes(side) ? side : sides[0]);
          const L = layoutVanity(built);
          const x = L.sinks[0].x;
          expect(Math.abs(x) < 0.5 ? "center" : x < 0 ? "left" : "right", `${s.id} ${width} ${side}`).toBe(built.sinkSide);
        }
      }
  });
  it("heights a floating vanity can have keep 8 in of clear floor", () => {
    const d = of({ style: "two-drawer", counterHeight: 32 });
    const [lo, hi] = heightRange(d);
    expect(lo).toBe(styleOf("two-drawer").height[0]);
    expect(32 - 1.1875 - hi).toBeGreaterThanOrEqual(8);
    expect(fit({ ...d, height: 40 }).height).toBe(hi);
  });
  it("four drawers: the hint promises nothing about sinks", () => expect(styleOf("four-drawer").hint).toBe("Wide, with four drawers"));
  it("from under 60 to 60 or more brings the second sink, and only then", () => {
    expect(withWidth(D, 60)).toMatchObject({ style: "four-drawer", sinks: 2 });
    expect(withWidth(D, 54).sinks).toBe(1);
    const wide = of({ style: "four-drawer", width: 66, sinks: 1 });
    expect(withWidth(wide, 72).sinks).toBe(1);
    const shelf = of({ style: "four-drawer", width: 54, shelf: "left" });
    expect(shelf.shelf).toBe("left");
    expect(withWidth(shelf, 60).shelf).toBe("left");
    for (const s of STYLES) for (const w of [60, 72, 96]) { const d = withWidth(withStyle(D, s.id), w); if (d.sinks === 2) expect(canHaveTwoSinks(d)).toBe(true); }
  });
  it("one wall moves both sinks with the cabinet: each stays over its own drawers", () => {
    const d = of({ style: "four-drawer", width: 96, sinks: 2, wallRight: true });
    const L = layoutVanity(d);
    const [a, b] = L.sinks.map((s) => s.x);
    expect(a - L.cabX0).toBeCloseTo(L.cabX1 - b, 6);
  });
});

describe("the drawings show the same cabinet", () => {
  it("the space, the cabinet and its strip", () => {
    const d = of({ wallLeft: true, wallRight: true });
    for (const w of [">Cabinet 35<", ">Space 36, with a loose 1/2 strip at the left and the right wall<"]) expect(frontDrawing(d)).toContain(w);
    expect(notchDrawing(d)).toContain("from the left end of the cabinet, not from the wall");
    expect(frontDrawing(D)).not.toContain("Space");
  });
  it("both pieces of a wide one, and they add up", () => {
    const d = of({ style: "six-drawer", width: 96 });
    const L = layoutVanity(d);
    expect(L.split! - L.cabX0 + (L.cabX1 - L.split!)).toBe(96);
    for (const w of ["Left piece 34 11/16", "Right piece 61 5/16"]) {
      expect(frontDrawing(d)).toContain(`>${w}<`);
      expect(row(d, "Two pieces")).toContain(w.slice(w.indexOf("piece")));
    }
  });
  it("says in bold that nobody asked about the drain", () => {
    expect(notchDrawing(D)).toMatch(/font-weight="bold"[^>]*>Drain pipe: NOT ASKED/);
    expect(notchDrawing({ ...D, drain: "wall" })).toContain(">Drain pipe: Comes out of the wall.<");
  });
});
