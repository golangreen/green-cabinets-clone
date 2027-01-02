import { describe, expect, it } from "vitest";
import type { Area, AreaLayout, DrawnKitchen, KitchenSpec, Piece, ProjectSpec } from "@plans/types.ts";
import { layoutArea } from "@plans/layout.ts";
import { takeoff } from "@plans/takeoff.ts";
import { counterSpans, openSides } from "@plans/spans.ts";
import { cleanDrawn, DRAWN_FLOOR, DRAWN_ISLAND, DRAWN_UPPER, drawnAppliances, drawnCheck, drawnFromLayout, drawnWords, layDrawn, syncDrawn, usesDrawn, wallEnds, withDrawn } from "@plans/drawn.ts";
import { kitchenArea, someKitchen } from "./fixtures/kitchenSpecs";
import { drawnKitchen, floor, floorOf, upper, upperOf } from "./fixtures/drawnWords";

const lay = (k: KitchenSpec) => layoutArea(kitchenArea(k));
const spec = (k: KitchenSpec): ProjectSpec => ({ version: 1, areas: [kitchenArea(k)], materials: { door: "shaker", finish: "paint:white", counter: "raphael-montreux", hardware: "brass" } });
const lines = (k: KitchenSpec) => takeoff(spec(k));
const line = (k: KitchenSpec, key: string) => lines(k).find((l) => l.key === key)?.qty ?? 0;
const ids = (l: AreaLayout) => l.checks.filter((c) => !c.ok).map((c) => c.id);
/** Runs without the ids and the order of the keys. */
const plainRuns = (l: AreaLayout) =>
  l.runs.map((r) => ({ origin: r.origin, angle: r.angle, length: r.length, counter: r.counter, ends: r.finishedEnds, pieces: r.pieces.map(({ id: _id, ...p }: Piece) => p).sort((a, b) => a.elevation - b.elevation || a.x - b.x) }));

describe("a kitchen without a drawn arrangement", () => {
  it("is planned as before, also when what came in as drawn cannot be used", () => {
    const junk = [null, 5, "x", {}, { walls: [] }, { walls: [{ floor: [{ kind: "sofa", width: 30 }] }] }, { walls: [{ floor: "no" }, {}, {}] }];
    for (let n = 0; n < 60; n++) {
      const k = someKitchen(n);
      const own = lay(k);
      expect(own.drawn).toBeUndefined();
      expect(own.runs.every((r) => !r.gaps)).toBe(true);
      expect(lay({ ...k, drawn: junk[n % junk.length] as DrawnKitchen })).toEqual(own);
    }
  });
});

describe("our own plan written down as drawn", () => {
  it("gives the same pieces, places and price for every shape and size", () => {
    for (let n = 0; n < 260; n++) {
      const k = someKitchen(n);
      const own = lay(k);
      for (const uppers of n % 4 ? [false] : [false, true]) {
        const drawn = drawnFromLayout(own, k, { uppers });
        const again = { ...k, drawn };
        const l = lay(again);
        expect(l.drawn, `kitchen ${n}`).toBe(true);
        expect(plainRuns(l), `kitchen ${n}`).toEqual(plainRuns(own));
        expect(l.bounds).toEqual(own.bounds);
        expect(l.leftOut).toEqual(own.leftOut ?? []);
        expect(lines(again), `kitchen ${n}`).toEqual(lines(k));
        // safe to send away and back
        expect(cleanDrawn(JSON.parse(JSON.stringify(drawn)), k)).toEqual(drawn);
        if (!uppers) expect(l.window).toEqual(own.window);
      }
    }
  }, 60_000);
  it("is the same again when it is already drawn", () => {
    const k = drawnKitchen("one-wall", [120], ["fridge:36 sink:36 dishwasher:24 base:24"]);
    expect(drawnFromLayout(lay(k), k)).toEqual(k.drawn);
  });
  it("every wall is full, and nothing is wrong with it", () => {
    for (let n = 0; n < 120; n++) {
      const k = someKitchen(n);
      const d = drawnFromLayout(lay(k), k);
      d.walls.forEach((w, r) => expect(Math.abs(w.floor.reduce((t, f) => t + f.width, 0) - k.walls[r])).toBeLessThan(0.03));
      expect(drawnCheck({ ...k, drawn: d }).filter((x) => x.off !== 0)).toEqual([]);
    }
  });
});

describe("pieces stand where the plan has them", () => {
  it("one wall, left to right, nothing moved", () => {
    const l = lay(drawnKitchen("one-wall", [150], ["fridge:36 base:15 sink:33 dishwasher:24 base:12 range:30"]));
    expect(floorOf(l, 0)).toBe("REF36@0 B15@36 SB33@51 DW24@84 B12@108 R30@120");
    expect(l.runs[0].counter).toEqual({ from: 36, to: 150, depth: 25.5 });
  });
  it("keeps odd widths and the plan's own codes", () => {
    const l = lay(drawnKitchen("one-wall", [150], ["base:27.5 drawers:30:3DB30 sink:36:SB36 dishwasher:24 base:32.5"]));
    expect(floorOf(l, 0)).toBe("B27.5@0 3DB30@27.5 SB36@57.5 DW24@93.5 B32.5@117.5");
    expect(l.runs[0].pieces.find((p) => p.label === "3DB30")).toMatchObject({ kind: "drawer-base", drawers: 3, doors: 0 });
  });
  it("an L: blind corner cabinet on the wall that says so", () => {
    const main = lay(drawnKitchen("L", [120, 99], ["corner:42 sink:36 dishwasher:24 base:18", "fridge:36 base:36 filler:3 corner:24"]));
    expect(floorOf(main, 0)).toBe("BBC42@0 SB36@42 DW24@78 B18@102");
    expect(floorOf(main, 1)).toBe("REF36@0 B36@36 F3@72");
    const other = lay(drawnKitchen("L", [99, 120], ["corner:24 filler:3 sink:36 base:36", "fridge:36 base:18 dishwasher:24 corner:42"]));
    expect(floorOf(other, 0)).toBe("F3@24 SB36@27 B36@63");
    expect(floorOf(other, 1)).toBe("REF36@0 B18@36 DW24@54 BBC42@78");
  });
  it("an L: one lazy susan, whichever wall it was read on", () => {
    for (const lists of [["corner:36:LS36 sink:36", "base:36 corner:36"], ["corner:36 sink:36", "base:36 corner:36:LS36"], ["corner:36:LS36 sink:36", "base:36"]]) {
      const l = lay(drawnKitchen("L", [72, 72], lists));
      const all = l.runs.flatMap((r) => r.pieces).filter((p) => p.elevation < 1);
      expect(all.filter((p) => p.kind === "corner-base"), lists.join(" / ")).toHaveLength(1);
      expect(all.filter((p) => p.label === "LS36")).toHaveLength(2);
      expect(line(drawnKitchen("L", [72, 72], lists), "corner-ea")).toBe(1);
    }
  });
  it("an L with nothing in the corner: the counter still goes around", () => {
    const l = lay(drawnKitchen("L", [96, 96], ["corner:24 sink:36 base:36", "range:30 base:42 corner:24"]));
    expect(l.runs.flatMap((r) => r.pieces).some((p) => p.kind === "corner-base")).toBe(false);
    expect([l.runs[0].counter?.from, l.runs[1].counter?.to]).toEqual([0, 96]);
  });
  it("a U with the sink in a leg and the stove at an end", () => {
    const l = lay(drawnKitchen("U", [123, 120, 96], ["range:30 base:12 sink:30 dishwasher:24 filler:3 corner:24", "corner:42 base:36 corner:42", "corner:24 filler:3 base:33 fridge:36"]));
    expect(floorOf(l, 0)).toBe("R30@0 B12@30 SB30@42 DW24@72 F3@96");
    expect(floorOf(l, 1)).toBe("BBC42@0 B36@42 BBC42@78");
    expect(floorOf(l, 2)).toBe("F3@24 B33@27 REF36@60");
  });
  it("a galley: the second wall is read after turning around", () => {
    const l = lay(drawnKitchen("galley", [120, 90], ["fridge:36 base:24 range:30 base:30", "sink:36 dishwasher:24 base:30"], { across: 108 }));
    expect(floorOf(l, 1)).toBe("SB36@0 DW24@36 B30@60");
    expect([l.runs[1].angle, l.runs[1].origin]).toEqual([180, [120, 108]]);
  });
  it("an island and a peninsula with a sink or a stove in them", () => {
    const k = drawnKitchen("L", [144, 108], ["corner:42 base:36 range:30 base:36", "fridge:36 base:45 filler:3 corner:24"], { island: { length: 84, depth: 40, seats: true } }, { island: floor("drawers:24 sink:36 dishwasher:24") });
    const l = lay(k);
    const isl = l.runs.findIndex((r) => r.island);
    expect(floorOf(l, isl)).toBe("DB24@0 SB36@24 DW24@60");
    expect(l.leftOut).toEqual([]);
    const p = lay(drawnKitchen("one-wall", [120], ["fridge:36 base:36 base:6 corner:42"], { peninsula: { length: 66, depth: 36, seats: true } }, { peninsula: floor("filler:3 range:30 drawers:33") }));
    expect(floorOf(p, 1)).toBe("F3@24 R30@27 DB33@57");
  });
  it("has seats at the island and the peninsula only when the plan shows them", () => {
    const seated = (l: AreaLayout) => l.runs.filter((r) => r.seats).map((r) => (r.peninsula ? "peninsula" : "island"));
    const k = (seats: boolean) => drawnKitchen("one-wall", [180], ["fridge:36 base:36 sink:36 base:36 range:36"], { island: { length: 72, depth: 40, seats } }, { island: floor("base:36 base:36") });
    expect([seated(lay(k(true))), seated(lay(k(false)))]).toEqual([["island"], []]);
    const pen = (seats: boolean, end?: "left") => drawnKitchen("one-wall", [120], [end ? "corner:42 base:6 base:36 fridge:36" : "fridge:36 base:36 base:6 corner:42"], { peninsula: { length: 66, depth: 36, seats } }, { peninsula: floor("filler:3 range:30 drawers:33"), ...(end ? { peninsulaEnd: end } : {}) });
    expect([seated(lay(pen(true))), seated(lay(pen(true, "left"))), seated(lay(pen(false)))]).toEqual([["peninsula"], ["peninsula"], []]);
  });
  it("a peninsula on the left is the mirror of one on the right", () => {
    const right = drawnKitchen("L", [132, 99], ["corner:42 sink:36 dishwasher:12 corner:42", "fridge:36 base:36 filler:3 corner:24"], { peninsula: { length: 60, depth: 36, seats: true } }, { peninsula: floor("filler:3 base:24 base:33") });
    const left = drawnKitchen("L", [132, 99], ["corner:42 dishwasher:12 sink:36 corner:42", "corner:24 filler:3 base:36 fridge:36"], { peninsula: { length: 60, depth: 36, seats: true } }, { peninsula: floor("filler:3 base:24 base:33"), peninsulaEnd: "left" });
    expect(wallEnds(left)).toEqual([{ left: "peninsula", right: "corner" }, { left: "corner", right: "open" }]);
    const l = lay(left);
    expect(floorOf(l, 0)).toBe("BBC42@0 DW12@42 SB36@54 BBC42@90");
    expect(floorOf(l, 1)).toBe("F3@24 B36@27 REF36@63");
    expect(l.bounds).toEqual(lay(right).bounds);
    const key = (k: KitchenSpec) => lines(k).map((x) => `${x.key}:${x.qty}`);
    expect(key(left)).toEqual(key(right));
  });
  it("wall cabinets exactly as listed: shorter ones over the stove, none over the window", () => {
    const l = lay(drawnKitchen("one-wall", [144], ["fridge:36 base:24 sink:36 range:30 base:18 | wall:36:15 wall:24 open:36 wall:30:18 wall:18"], { window: { wall: 0, width: 36 } }));
    expect(l.runs[0].pieces.filter((p) => p.elevation >= 1).map((p) => `${p.label}@${p.x}+${p.elevation}`)).toEqual(["W361524@0+75", "W2436@36+54", "W3018@96+72", "W1836@126+54"]);
    expect(l.window).toMatchObject({ from: 60, to: 96 });
  });
  it("no wall cabinets on one wall only", () => {
    const l = lay(drawnKitchen("L", [96, 96], ["corner:42 sink:36 base:18 |", "range:30 base:39 filler:3 corner:24"]));
    expect(upperOf(l, 0)).toBe("");
    expect(upperOf(l, 1)).not.toBe("");
  });
});

describe("what does not add up is shown, not hidden", () => {
  it("shorter than the wall: the cabinets end there", () => {
    const k = drawnKitchen("one-wall", [150], ["fridge:36 base:36 sink:36"]);
    const l = lay(k);
    expect(l.runs[0].length).toBe(108);
    expect(drawnCheck(k)).toEqual([{ wall: 0, off: -42, text: "42 in of this wall are still empty." }]);
  });
  it("between two corners: a filler for a little, bare floor for more", () => {
    const u = (mid: string) => lay(drawnKitchen("U", [66, 120, 66], ["sink:36 filler:6 corner:24", mid, "corner:24 filler:6 range:36"]));
    expect(floorOf(u("corner:42 base:33 corner:42"), 1)).toBe("BBC42@0 B33@42 F3@75 BBC42@78");
    const wide = u("corner:42 base:18 corner:42");
    expect(wide.runs[1].gaps).toEqual([[60, 78]]);
  });
  it("longer than the wall: every piece keeps its size and a check says so", () => {
    const k = drawnKitchen("one-wall", [120], ["fridge:36 base:36 sink:36 dishwasher:24"]);
    const l = lay(k);
    expect(floorOf(l, 0)).toBe("REF36@0 B36@36 SB36@72 DW24@108");
    expect(l.checks.find((c) => c.id === "drawn-length")).toMatchObject({ ok: false, value: 12 });
    expect(drawnCheck(k)[0]).toMatchObject({ wall: 0, off: 12 });
  });
  it("honest advice, nothing moved", () => {
    const l = lay(drawnKitchen("one-wall", [156], ["sink:36 base:36 range:30 dishwasher:24 base:30"]));
    expect(l.checks.find((c) => c.id === "dw")).toMatchObject({ ok: false, why: "The dishwasher is not beside the sink." });
    const none = lay(drawnKitchen("one-wall", [96], ["base:36 range:30 base:30"]));
    expect(ids(none)).toContain("drawn-sink");
    const island = lay(drawnKitchen("one-wall", [120], ["base:36 range:30 base:54"], { island: { length: 72, depth: 36, seats: false } }, { island: floor("sink:36 dishwasher:24 base:12") }));
    expect(ids(island)).not.toContain("drawn-sink");
    expect(island.checks.find((c) => c.id === "dw")).toMatchObject({ ok: true });
  });
});

describe("countertop and finished sides", () => {
  const k = drawnKitchen("one-wall", [174], ["base:36 fridge:36 sink:36 open:30 base:36"]);
  it("stops at a fridge in the middle and at bare floor", () => {
    const run = lay(k).runs[0];
    expect(counterSpans(run)).toEqual([[0, 36], [72, 108], [138, 174]]);
    expect(openSides(run).map((s) => [s.at, s.side])).toEqual([[108, "right"], [138, "left"]]);
  });
  it("and the price counts what is there", () => {
    // three tops of 36 x 25.5 in with their backsplash are three small pieces
    expect(line(k, "counter-sf")).toBe(30);
    // two run ends and the two sides at the bare floor
    expect(line(k, "end-panel-ea")).toBe(4);
    expect(line(k, "base-lf")).toBe(9);
  });
  it("an oven tower between two counters is a tall cabinet", () => {
    const t = drawnKitchen("one-wall", [150], ["sink:36 base:24 oven:30 base:36 dishwasher:24"]);
    const l = lay(t);
    expect(l.runs[0].pieces.find((p) => p.kind === "tall")).toMatchObject({ width: 30, doors: 2, drawers: 2, x: 60 });
    expect(counterSpans(l.runs[0])).toEqual([[0, 60], [90, 150]]);
    expect(t.tallUnits).toBe(1);
  });
});

describe("the plan's cabinet codes and the drawn pieces", () => {
  const codes = [{ code: "B36", kind: "base" as const, width: 36, qty: 9 }];
  it("the drawn pieces set the price, so it says what the picture shows", () => {
    const k = drawnKitchen("one-wall", [120], ["fridge:36 base:24 sink:36 dishwasher:24"]);
    expect(lines({ ...k, cabinets: codes })).toEqual(lines(k));
    const { drawn: _d, ...bare } = k;
    expect(line({ ...bare, cabinets: codes }, "base-lf")).toBe(27);
  });
});

describe("what comes in from outside", () => {
  const k = drawnKitchen("L", [96, 96], ["corner:42 sink:36 base:18", "range:30 base:39 filler:3 corner:24"]);
  it("keeps good data and cleans codes and sizes", () => {
    const raw = { walls: [{ floor: [{ kind: "corner", width: "42" }, { kind: "sink", width: 36, code: "SB36<script>", x: 1 }], upper: [{ kind: "wall", width: 30, height: 900 }] }, { floor: [{ kind: "range", width: 30, depth: 2 }] }], more: 1 };
    expect(cleanDrawn(raw, k)).toEqual({
      walls: [{ floor: [{ kind: "corner", width: 42 }, { kind: "sink", width: 36, code: "SB36script" }], upper: [{ kind: "wall", width: 30 }] }, { floor: [{ kind: "range", width: 30 }, { kind: "corner", width: 24 }] }],
    });
  });
  it("refuses what it cannot follow", () => {
    const one = (f: unknown) => ({ walls: [{ floor: f }, { floor: [] }] });
    for (const bad of [undefined, null, [], { walls: [{ floor: [] }] }, one([]), one([{ kind: "toString", width: 30 }]), one([{ kind: "base", width: -3 }]), one([{ kind: "base", width: NaN }]), one(Array(200).fill({ kind: "base", width: 9 }))]) {
      expect(cleanDrawn(bad, k)).toBeUndefined();
    }
  });
  it("is the same after a second cleaning, and a corner only stands in a corner", () => {
    const c = cleanDrawn({ walls: [{ floor: floor("base:30 corner:36 base:30") }, { floor: floor("sink:36") }] }, k)!;
    expect(c.walls[0].floor.map((f) => f.kind)).toEqual(["corner", "base", "base", "base"]);
    expect(cleanDrawn(c, k)).toEqual(c);
  });
  it("a middle wall with one corner piece gets its other one", () => {
    const u = { ...k, shape: "U" as const, walls: [96, 48, 96] };
    for (const mid of [[], floor("corner:24")]) expect(cleanDrawn({ walls: [{ floor: floor("sink:36") }, { floor: mid }, { floor: floor("range:30") }] }, u)!.walls[1].floor.map((f) => f.kind)).toEqual(["corner", "corner"]);
  });
  it("never breaks, whatever the list", () => {
    const kinds = Object.keys(DRAWN_FLOOR);
    const ups = Object.keys(DRAWN_UPPER);
    for (let n = 0; n < 250; n++) {
      const base = someKitchen(n);
      const at = (i: number, list: string[]) => list[(i * 7 + n * 3) % list.length];
      const d = { walls: base.walls.map((_, r) => ({ floor: Array.from({ length: (n + r) % 9 }, (_, i) => ({ kind: at(i + r, kinds), width: 3 + ((i * 17 + n) % 50) })), ...(n % 3 ? {} : { upper: Array.from({ length: n % 7 }, (_, i) => ({ kind: at(i, ups), width: 6 + ((i * 11 + n) % 40) })) }) })), island: n % 2 ? floor("sink:36 base:24") : undefined, peninsulaEnd: n % 5 ? "right" : "left" };
      const k2 = { ...base, drawn: d as DrawnKitchen };
      const l = lay(k2);
      expect(l.runs.every((r) => r.pieces.every((p) => p.width > 0 && Number.isFinite(p.x) && p.x >= -0.01 && p.x + p.width <= r.length + 0.02)), `kitchen ${n}`).toBe(true);
      expect(lines(k2).every((x) => x.qty > 0)).toBe(true);
      drawnCheck(k2);
      syncDrawn({ ...k2, walls: k2.walls.map((w) => w - 7) }, k2);
    }
  });
});

describe("words and answers that go with the pieces", () => {
  it("names a piece", () => {
    expect(drawnWords({ kind: "drawers", width: 27.5 })).toBe("Drawers, 27 1/2 in");
    expect(drawnWords({ kind: "wall", width: 30 }, true)).toBe("Wall cabinet, 30 in");
  });
  it("sink, stove and the rest follow what stands there", () => {
    const k = drawnKitchen("one-wall", [120], ["fridge:36.5 base:24 range:36"]);
    expect(k.appliances).toEqual({ sink: false, dishwasher: false, range: true, rangeWidth: 36, fridge: true, fridgeWidth: 36, hood: true });
    expect(drawnAppliances({ walls: [{ floor: floor("range:30"), upper: upper("wall:30:18") }] }, k.appliances).hood).toBe(false);
  });
  it("no trade words and no long dashes for customers", () => {
    const all = [...Object.values(DRAWN_FLOOR), ...Object.values(DRAWN_UPPER)].map((i) => i.name);
    const bad = drawnKitchen("L", [60, 60], ["corner:42 sink:12 tall:36 | wall:96", "base:3 range:12 corner:42"], { window: { wall: 0, width: 36 } });
    const said = [...all, ...drawnCheck(bad).map((c) => c.text), ...lay(bad).checks.flatMap((c) => [c.text, c.why || ""])];
    expect(drawnCheck(bad).length).toBeGreaterThan(4);
    expect(said.filter((s) => /[\u2013\u2014]|NKBA|blind|upper|run\b|lazy/i.test(s))).toEqual([]);
  });
});

describe("a size changed later", () => {
  const L = drawnKitchen("L", [144, 108], ["corner:42 dishwasher:24 sink:36 base:12 range:30", "fridge:36 base:36 base:9 filler:3 corner:24"]);
  const say = (k: KitchenSpec, r: number) => k.drawn!.walls[r].floor.map((f) => `${f.kind}:${f.width}`).join(" ");
  it("nothing to do", () => {
    expect(syncDrawn(L)).toEqual({ kitchen: L, result: "same" });
    expect(syncDrawn({ ...L, appliances: { ...L.appliances, hood: false } }, L).result).toBe("same");
    const { drawn: _d, ...plain } = L;
    expect(syncDrawn(plain).result).toBe("same");
  });
  it("a longer and a shorter wall: a plain cabinet takes it, the other wall stays", () => {
    const longer = syncDrawn({ ...L, walls: [150, 108] }, L);
    expect([longer.result, say(longer.kitchen, 0), say(longer.kitchen, 1)]).toEqual(["fitted", "corner:42 dishwasher:24 sink:36 base:18 range:30", say(L, 1)]);
    const shorter = syncDrawn({ ...L, walls: [144, 96] });
    expect(say(shorter.kitchen, 1)).toBe("fridge:36 base:27 base:9 corner:24");
  });
  it("much longer: new cabinets", () => {
    const k = syncDrawn({ ...L, walls: [210, 108] }, L).kitchen;
    expect(k.drawn!.walls[0].floor.reduce((t, f) => t + f.width, 0)).toBe(210);
    expect(k.drawn!.walls[0].floor.every((f) => f.kind !== "base" || f.width <= 36)).toBe(true);
  });
  it("too short for what stands there, or another shape: dropped, and it says so", () => {
    const short = syncDrawn({ ...L, walls: [90, 108] }, L);
    expect([short.result, short.kitchen.drawn, Boolean(short.text)]).toEqual(["dropped", undefined, true]);
    for (const shape of ["galley", "one-wall", "U"] as const) expect(syncDrawn({ ...L, shape, walls: shape === "U" ? [90, 90, 90] : shape === "galley" ? [144, 108] : [144] }).result, shape).toBe("dropped");
    expect(usesDrawn(short.kitchen)).toBe(false);
  });
  it("a wall the plan leaves partly empty stays so when something else changes", () => {
    const k = drawnKitchen("one-wall", [150], ["fridge:36 base:36 sink:36"]);
    expect(syncDrawn({ ...k, ceiling: 108 }, k).result).toBe("same");
  });
  it("the hood stays over the stove, or we hang the wall cabinets again", () => {
    const k = drawnKitchen("one-wall", [150], ["base:36 range:30 sink:36 base:24 dishwasher:24 | wall:36 hood:30 open:36 wall:24 wall:24"]);
    const s = syncDrawn({ ...k, walls: [141] }, k).kitchen.drawn!.walls[0];
    expect(s.floor[0].width).toBe(27);
    expect(s.upper![0].width).toBe(27);
    const lost = drawnKitchen("one-wall", [150], ["base:36 range:30 sink:36 base:24 dishwasher:24 | wall:12 wall:12 wall:12 hood:30"]);
    expect(syncDrawn({ ...lost, walls: [141] }, lost).kitchen.drawn!.walls[0].upper).toBeUndefined();
  });
  it("an island gets longer, and a peninsula comes and goes", () => {
    const k = drawnKitchen("one-wall", [144], ["fridge:36 base:36 range:30 base:42"], { island: { length: 72, depth: 40, seats: true } }, { island: floor("sink:36 base:30") });
    const long = syncDrawn({ ...k, island: { ...k.island!, length: 78 } }, k).kitchen;
    expect(long.drawn!.island!.map((f) => f.width)).toEqual([36, 36]);
    expect(syncDrawn({ ...k, island: undefined }, k).kitchen.drawn!.island).toBeUndefined();
    const pen = syncDrawn({ ...k, peninsula: { length: 48, depth: 36, seats: false } }, k).kitchen;
    expect(say(pen, 0)).toMatch(/corner:42$/);
    const back = syncDrawn({ ...pen, peninsula: undefined }, pen).kitchen;
    expect(say(back, 0)).not.toMatch(/corner/);
    expect(drawnCheck(back).filter((c) => c.off)).toEqual([]);
  });
});

it("a stove at an open end has no finished panel in the price", () => {
  const ends = (list: string) => line({ ...drawnKitchen("one-wall", [114], [list]), uppers: false }, "end-panel-ea");
  expect(ends("sink:36 dishwasher:24 range:30 base:24")).toBe(2);
  expect(ends("sink:36 dishwasher:24 base:24 range:30")).toBe(1);
  // a wall cabinet over that end still shows its side
  const k = drawnKitchen("one-wall", [114], ["sink:36 dishwasher:24 base:24 range:30"]);
  k.drawn!.walls[0].upper = upper("wall:36 wall:24 wall:24 wall:30");
  expect(line(k, "end-panel-ea")).toBe(2);
});

describe("two wall cabinets in one corner", () => {
  const SAME = "Two wall cabinets want the same corner, so we count that corner once.";
  const two = (a: string, b: string) => {
    const k = drawnKitchen("L", [120, 96], ["corner:36 sink:36 dishwasher:24 base:24", "base:36 base:36 corner:24"]);
    k.drawn!.walls[0].upper = upper(a);
    k.drawn!.walls[1].upper = upper(b);
    return k;
  };
  const L = (a: string, b: string) => drawnCheck(two(a, b)).filter((c) => c.text === SAME);
  it("is drawn and priced once: the other one starts past it, or is left out when too little is left", () => {
    const both = lay(two("wall:36 open:36 wall:24 wall:24", "wall:36 wall:36 wall:24"));
    expect(upperOf(both, 1)).toBe("W3636@0 W3636@36 WBC2436@72");
    expect(upperOf(both, 0)).toBe("W2436@12 W2436@72 W2436@96");
    expect(upperOf(lay(two("wall:18 wall:24 open:30 wall:24 wall:24", "wall:36 wall:36 wall:24")), 0)).toBe("W2436@18 W2436@72 W2436@96");
    expect(upperOf(lay(two("open:12 wall:24 open:36 wall:24 wall:24", "wall:36 wall:36 wall:24")), 0)).toBe("W2436@12 W2436@72 W2436@96");
  });
  it("is said once, and not when one of them leaves the corner open", () => {
    expect(L("wall:36 open:36 wall:24 wall:24", "wall:36 wall:36 wall:24")).toHaveLength(1);
    expect(L("wall:36 open:36 wall:24 wall:24", "wall:36 wall:36 open:24")).toEqual([]);
    expect(L("open:12 wall:24 open:36 wall:24 wall:24", "wall:36 wall:36 wall:24")).toEqual([]);
  });
  it("is never said about our own plans", () => {
    for (let n = 0; n < 200; n++) {
      const k = someKitchen(n);
      const d = drawnFromLayout(lay(k), k, { uppers: true });
      expect(drawnCheck({ ...k, drawn: d }).filter((c) => c.text === SAME), `kitchen ${n}`).toEqual([]);
    }
  });
});

it("the wall numbers of drawnCheck: the island has its own", () => {
  const k = drawnKitchen("one-wall", [96], ["base:36 range:30 base:30"], { island: { length: 48, depth: 36, seats: false } }, { island: floor("sink:12 base:36") });
  expect(drawnCheck(k)).toEqual([{ wall: DRAWN_ISLAND, off: 0, text: "Sink: 12 in is too narrow. It needs 15 in or more." }]);
  expect(layDrawn({ id: "a", kind: "kitchen", name: "K" } as Area, k).drawn).toBe(true);
  expect(withDrawn(k, k.drawn!)).toEqual(k);
});
