import { describe, expect, it } from "vitest";
import { BACKSPLASH_IN, MIN_TOP_SF, areaLines, designHours, takeoff } from "@plans/takeoff.ts";
import { defaultKitchen, layoutArea } from "@plans/layout.ts";
import { parseCabinetCode } from "@plans/codes.ts";
import type { Area, AreaLayout, KitchenSpec, Line, LineKey, Materials, Piece, ProjectSpec, Run } from "@plans/types.ts";

const MATS: Materials = { door: "slab", finish: "tafisa-sheer-beauty", counter: "raphael-calacatta-statuario", hardware: "brass" };

const spec = (areas: Area[], materials: Partial<Materials> = {}): ProjectSpec => ({ version: 1, areas, materials: { ...MATS, ...materials } });

const kitchen = (over: Partial<KitchenSpec> = {}, id = "k"): Area => ({
  id,
  kind: "kitchen",
  name: "Kitchen",
  kitchen: { ...defaultKitchen(), walls: [144, 108], uppers: true, upperHeight: 36, island: { length: 96, depth: 36, seats: true }, ...over },
});

const qty = (lines: Line[], key: LineKey, areaId?: string) =>
  lines.filter((l) => l.key === key && (!areaId || l.areaId === areaId)).reduce((s, l) => s + l.qty, 0);

const SINK_ONLY = { sink: true, dishwasher: false, range: false, fridge: false, hood: false };

describe("kitchen takeoff", () => {
  it("L kitchen 12 ft + 9 ft with uppers and an 8 ft island", () => {
    const lines = takeoff(spec([kitchen({ appliances: SINK_ONLY })]));
    // base: both runs (the left run stops at the top run's face) plus the island
    expect(qty(lines, "base-lf")).toBeCloseTo((144 + 108 - 24 + 96) / 12, 1);
    // wall: 144 on the top run, 108 - 12 on the left run, all 36 in high
    expect(qty(lines, "wall-lf")).toBeCloseTo((144 + 96) / 12, 1);
    expect(qty(lines, "tall-lf")).toBe(0);
    expect(qty(lines, "end-panel-ea")).toBe(4); // one open end per run, two island ends
    expect(qty(lines, "island-back-sf")).toBeCloseTo((96 * 36) / 144, 2);
    // counters: both runs at 25.5 in, corner square once, island 96 x its whole top depth (36, min 25),
    // plus a 4 in backsplash along both wall runs (not on the island)
    const splash = ((144 + 108) * BACKSPLASH_IN) / 144;
    expect(qty(lines, "counter-sf")).toBeCloseTo(((144 + 108) * 25.5 - 25.5 * 25.5 + 96 * 36) / 144 + splash, 1);
    expect(qty(lines, "hardware-ea")).toBeGreaterThan(20);
    const counter = lines.find((l) => l.key === "counter-sf")!;
    expect(counter.option).toBe("stone");
    expect(counter.label).toMatch(/^Countertop and 4 in backsplash, \d+ sq ft$/);
    // one sink cutout, one corner cabinet with fittings (the corner base on the top run)
    expect(qty(lines, "sink-cutout-ea")).toBe(1);
    expect(qty(lines, "corner-ea")).toBe(1);
    expect(lines.find((l) => l.key === "hardware-ea")!.option).toBe("brass");
  });

  it("appliances are not priced as cabinets", () => {
    const lines = takeoff(spec([kitchen()]));
    // dishwasher 24, range 30, fridge 36 and the fridge's 3/4 in side panel come out of the base run
    expect(qty(lines, "base-lf")).toBeCloseTo((144 + 108 - 24 + 96 - 24 - 30 - 36 - 0.75) / 12, 1);
    // full-height panels count as two: the fridge is enclosed by the open-end panel and the
    // panel on its counter side (carrying the 24 in deep cabinet above): 2 + 2, plus the left
    // run's open end (1) and the island's two ends (2)
    expect(qty(lines, "end-panel-ea")).toBe(7);
    // the range opening has no stone, top or backsplash
    // the range opening has no stone, top or backsplash: one 120 in wall run with a 30 in range
    // in the middle of its counter; swapping the range for a base adds exactly its top and splash
    const area = kitchen({ shape: "one-wall", walls: [120] });
    const piece = (kind: Piece["kind"], x: number, width: number, appliance = false): Piece => ({ id: `${kind}${x}`, kind, x, width, height: 34.5, depth: 24, elevation: 0, doors: 2, drawers: 1, label: kind, appliance });
    const run = (pieces: Piece[]): Run => ({ id: "r0", index: 0, length: 120, origin: [0, 0], angle: 0, pieces, counter: { from: 0, to: 120, depth: 25.5 }, finishedEnds: [] });
    const lay = (pieces: Piece[]): AreaLayout => ({ areaId: area.id, kind: "kitchen", runs: [run(pieces)], ceiling: 96, bounds: { w: 120, d: 25.5 }, checks: [] });
    const withRange = qty(areaLines(spec([area]), area, lay([piece("base", 0, 45), piece("range", 45, 30, true), piece("base", 75, 45)])), "counter-sf");
    const noRange = qty(areaLines(spec([area]), area, lay([piece("base", 0, 45), piece("base", 45, 30), piece("base", 75, 45)])), "counter-sf");
    expect(noRange - withRange).toBeCloseTo((30 * 25.5 + 30 * BACKSPLASH_IN) / 144, 1);
    // and the real layout never puts stone under its range
    const real = layoutArea(kitchen());
    for (const r of real.runs) for (const p of r.pieces) if (p.kind === "range" && r.counter) {
      const covered = Math.max(0, Math.min(r.counter.to, p.x + p.width) - Math.max(r.counter.from, p.x));
      expect(covered === 0 || covered === p.width).toBe(true); // either outside the counter span or subtracted by takeoff
    }
  });

  it("no sink, no cutout; no stone, no cutout", () => {
    const dry = takeoff(spec([kitchen({ appliances: { ...SINK_ONLY, sink: false } })]));
    expect(qty(dry, "sink-cutout-ea")).toBe(0);
    expect(qty(takeoff(spec([kitchen()], { counter: "own" })), "sink-cutout-ea")).toBe(0);
    expect(qty(takeoff(spec([kitchen()], { counter: "none" })), "sink-cutout-ea")).toBe(0);
  });

  it("tall units are height weighted at 90 in", () => {
    const lines = takeoff(spec([kitchen({ tallUnits: 1, ceiling: 96, upperHeight: 36 })]));
    // layout tops tall units at the wall cabinet top (54 + 36 = 90)
    expect(qty(lines, "tall-lf")).toBeCloseTo(24 / 12, 2);
  });

  it("no uppers, no counter for own or none", () => {
    const own = takeoff(spec([kitchen({ uppers: false })], { counter: "own" }));
    expect(qty(own, "wall-lf")).toBe(0);
    expect(qty(own, "counter-sf")).toBe(0);
    expect(qty(takeoff(spec([kitchen()], { counter: "none" })), "counter-sf")).toBe(0);
  });

  it("push to open uses latches", () => {
    const lines = takeoff(spec([kitchen()], { hardware: "push" }));
    const hw = lines.find((l) => l.key === "hardware-ea")!;
    expect(hw.option).toBe("push");
    expect(hw.label).toMatch(/^Push to open latches, \d+$/);
  });

  it("uses cabinet codes from the plan when present", () => {
    const cabinets = ["B24", "DB30", "SB36", "W3036", "W3018", "TP2496", "F3", "REF36", "DW"].map((c) => parseCabinetCode(c)!);
    const lines = takeoff(spec([kitchen({ cabinets })]));
    expect(qty(lines, "base-lf")).toBeCloseTo((24 + 30 + 36 + 3) / 12, 2);
    expect(qty(lines, "wall-lf")).toBeCloseTo((30 + 30 * (18 / 36)) / 12, 2);
    expect(qty(lines, "tall-lf")).toBeCloseTo((24 * (96 / 90)) / 12, 2);
    // B24 3, DB30 3, SB36 2, W3036 2, W3018 2, TP2496 4
    expect(qty(lines, "hardware-ea")).toBe(16);
    // counters and ends still come from the layout
    expect(qty(lines, "counter-sf")).toBeGreaterThan(30);
    expect(qty(lines, "end-panel-ea")).toBeGreaterThan(0);
    // no corner cabinet in the list, one sink
    expect(qty(lines, "corner-ea")).toBe(0);
    expect(qty(lines, "sink-cutout-ea")).toBe(1);
  });

  it("corner cabinets and sinks from codes", () => {
    const cabinets = ["LS36/42", "BBC42", "BLS36", "SB36", "SB30", "B24", "W3036"].map((c) => parseCabinetCode(c)!);
    const lines = takeoff(spec([kitchen({ cabinets })]));
    expect(qty(lines, "corner-ea")).toBe(3);
    expect(qty(lines, "sink-cutout-ea")).toBe(2); // a main sink and a prep sink
    // the corners are still base cabinet feet too
    expect(qty(lines, "base-lf")).toBeCloseTo((36 + 42 + 36 + 36 + 30 + 24) / 12, 2);
    const two = takeoff(spec([kitchen({ cabinets: [{ ...parseCabinetCode("LS36")!, qty: 2 }] })]));
    expect(qty(two, "corner-ea")).toBe(2);
  });

  it("deep wall cabinets weigh 1.3", () => {
    const cabinets = [parseCabinetCode("W361824")!];
    const lines = takeoff(spec([kitchen({ cabinets })]));
    expect(qty(lines, "wall-lf")).toBeCloseTo((36 * (18 / 36) * 1.3) / 12, 2);
  });

  it("a real client plan list prices sensibly", () => {
    const plan = [
      "WC2442", "LS36/42", "DB36", "DB18", "W1842", "W3018", "MICRO30", "W1542", "TB18", "SB33", "DW", "DB24", "W2742",
      "TP301294", "TP241294", "TP301294", "WC3042", "TP302494.8", "TP182494.8", "B24", "DB30", "Oven 30", "B24",
      "DB30", "W301718", "W304218", "DB33", "DB33", "W3342", "W2742", "SB24", "W2436", "TB15", "W1542", "FRIDGE 36",
    ];
    const cabinets = plan.map((c) => parseCabinetCode(c)!);
    const lines = takeoff(spec([kitchen({ cabinets, walls: [247, 72], shape: "L" })]));
    const base = 36 + 36 + 18 + 18 + 33 + 24 + 24 + 30 + 24 + 30 + 33 + 33 + 24 + 15;
    expect(qty(lines, "base-lf")).toBeCloseTo(base / 12, 2);
    expect(qty(lines, "tall-lf")).toBeCloseTo((30 * 94 + 24 * 94 + 30 * 94 + 30 * 94.8 + 18 * 94.8) / 90 / 12, 2);
    expect(qty(lines, "wall-lf")).toBeGreaterThan(10);
  });
});

describe("other areas", () => {
  it("48 in floating vanity with a top", () => {
    const lines = takeoff(spec([{ id: "v", kind: "vanity", name: "Vanity", vanity: { width: 48, depth: 21, sinks: 1, mount: "floating" } }]));
    expect(qty(lines, "vanity-lf")).toBeCloseTo(4, 2);
    expect(qty(lines, "vanity-float-ea")).toBe(1);
    // a 48 in top is 7 sq ft: a small piece is priced at the minimum
    expect((48 * 21.5) / 144).toBeLessThan(MIN_TOP_SF);
    expect(qty(lines, "counter-sf")).toBeCloseTo(MIN_TOP_SF, 2);
    expect(lines.find((l) => l.key === "counter-sf")!.label).toBe("Vanity top, 7 sq ft, priced as a small piece");
    expect(qty(lines, "sink-cutout-ea")).toBe(1);
    expect(qty(lines, "hardware-ea")).toBe(6); // the sink's bay and a drawer bay on each side, two drawers each
    const standing = takeoff(spec([{ id: "v", kind: "vanity", name: "Vanity", vanity: { width: 48, depth: 21, sinks: 1, mount: "standing" } }]));
    expect(qty(standing, "vanity-float-ea")).toBe(0);
  });

  it("small and double vanities", () => {
    const powder = takeoff(spec([{ id: "v", kind: "vanity", name: "Powder", vanity: { width: 30, depth: 18, sinks: 1, mount: "floating" } }]));
    expect(qty(powder, "counter-sf")).toBe(MIN_TOP_SF);
    expect(qty(powder, "sink-cutout-ea")).toBe(1);
    const double = takeoff(spec([{ id: "v", kind: "vanity", name: "Primary", vanity: { width: 72, depth: 21, sinks: 2, mount: "standing" } }]));
    expect(qty(double, "counter-sf")).toBeCloseTo((72 * 21.5) / 144, 2); // over the minimum
    expect(double.find((l) => l.key === "counter-sf")!.label).toBe("Vanity top, 11 sq ft");
    expect(qty(double, "sink-cutout-ea")).toBe(2);
    const own = takeoff(spec([{ id: "v", kind: "vanity", name: "Powder", vanity: { width: 30, depth: 18, sinks: 1, mount: "floating" } }], { counter: "own" }));
    expect(qty(own, "counter-sf") + qty(own, "sink-cutout-ea")).toBe(0);
  });

  it("8 ft reach-in closet with doors", () => {
    const lines = takeoff(spec([{ id: "c", kind: "closet", name: "Closet", closet: { type: "reach-in", walls: [96], height: 84, doors: true } }]));
    expect(qty(lines, "closet-lf")).toBeCloseTo(8, 2);
    expect(qty(lines, "closet-door-sf")).toBeCloseTo((96 * 84) / 144, 1);
    expect(qty(lines, "counter-sf")).toBe(0);
    expect(qty(lines, "hardware-ea")).toBe(10); // 6 doors + one drawer section of 4
    const open = takeoff(spec([{ id: "c", kind: "closet", name: "Closet", closet: { type: "reach-in", walls: [96], height: 96, doors: false } }]));
    expect(qty(open, "closet-lf")).toBeCloseTo((8 * 96) / 84, 2);
    expect(qty(open, "closet-door-sf")).toBe(0);
  });

  it("paneling by style", () => {
    for (const style of ["flat", "shaker", "fluted"] as const) {
      const lines = takeoff(spec([{ id: "p", kind: "paneling", name: "Wall", paneling: { length: 144, height: 96, style } }]));
      expect(qty(lines, `panel-${style}-sf` as LineKey)).toBeCloseTo(96, 2);
      expect(qty(lines, "hardware-ea")).toBe(0);
      expect(qty(lines, "counter-sf")).toBe(0);
    }
  });

  it("fluted paneling is painted or veneer slats, never a flat laminate panel", () => {
    const wall = (finish: string) =>
      takeoff(spec([{ id: "p", kind: "paneling", name: "Wall", paneling: { length: 144, height: 96, style: "fluted" } }], { finish })).find((l) => l.key === "panel-fluted-sf")!;
    for (const finish of ["tafisa-sheer-beauty", "egger-u961-st2", "wilsonart-7949", "agt-1001", "shinnoki-s4-pure-walnut"]) {
      const l = wall(finish);
      expect(l.tier, finish).toBe("veneer");
      expect(l.label, finish).toBe("Fluted wall panels, 96 sq ft, fluted slats in a matching veneer");
    }
    const painted = wall("paint:navy");
    expect(painted.tier).toBe("paint");
    expect(painted.label).toBe("Fluted wall panels, 96 sq ft");
    // flat and shaker keep the finish picked
    const flat = takeoff(spec([{ id: "p", kind: "paneling", name: "Wall", paneling: { length: 144, height: 96, style: "flat" } }], { finish: "egger-u961-st2" }));
    expect(flat[0].tier).toBe("egger");
  });

  it("built-ins and benches", () => {
    const book = takeoff(spec([{ id: "b", kind: "builtin", name: "Bookcase", builtin: { type: "bookcase", length: 96, height: 90, depth: 14 } }]));
    expect(qty(book, "builtin-lf")).toBeCloseTo(8, 2);
    const low = takeoff(spec([{ id: "b", kind: "builtin", name: "Media", builtin: { type: "media", length: 96, height: 45, depth: 16 } }]));
    expect(qty(low, "builtin-lf")).toBeCloseTo(4, 2);
    const bench = takeoff(spec([{ id: "b", kind: "builtin", name: "Bench", builtin: { type: "bench", length: 72, height: 18, depth: 18 } }]));
    expect(qty(bench, "bench-lf")).toBeCloseTo(6, 2);
    expect(qty(bench, "builtin-lf")).toBe(0);
  });

  it("bar with a back bar", () => {
    const lines = takeoff(spec([{ id: "r", kind: "bar", name: "Bar", bar: { length: 96, backBar: true, seats: true } }]));
    expect(qty(lines, "base-lf")).toBeCloseTo(16, 2);
    expect(qty(lines, "island-back-sf")).toBeCloseTo((96 * 42) / 144, 2);
    // bar top: 1 in over the cabinets + 12 in knee overhang for guests (37 in), back bar 25.5 in (no backsplash on bars)
    expect(qty(lines, "counter-sf")).toBeCloseTo((96 * 37 + 96 * 25.5) / 144, 2);
    expect(qty(lines, "builtin-lf")).toBeCloseTo((96 * (30 / 90)) / 12, 2);
    expect(qty(lines, "end-panel-ea")).toBe(4);
  });
});

describe("project lines and labels", () => {
  it("delivery and design", () => {
    const one = takeoff(spec([kitchen()]));
    expect(qty(one, "delivery-ea", "project")).toBe(1);
    // 4 hours to measure the site, 8 per kitchen
    expect(qty(one, "design-hr", "project")).toBe(12);
    expect(one.find((l) => l.key === "design-hr")!.label).toBe("Measuring, design and drawings, 12 hours");
    // three big kitchens: well over 80 ft of cabinets
    const big = takeoff(spec([kitchen({}, "a"), kitchen({}, "b"), kitchen({}, "c")]));
    const feet = big.filter((l) => ["base-lf", "wall-lf", "tall-lf"].includes(l.key)).reduce((s, l) => s + l.qty, 0);
    expect(qty(big, "delivery-ea")).toBe(1 + Math.floor((feet - 40) / 40));
    expect(qty(big, "design-hr")).toBe(4 + 3 * 8);
    // 3 per other area
    const mixed = takeoff(
      spec([
        kitchen(),
        { id: "v", kind: "vanity", name: "Vanity", vanity: { width: 36, depth: 21, sinks: 1, mount: "floating" } },
        { id: "c", kind: "closet", name: "Closet", closet: { type: "reach-in", walls: [72], height: 84, doors: true } },
      ]),
    );
    expect(qty(mixed, "design-hr")).toBe(4 + 8 + 3 + 3);
    const vanityOnly = takeoff(spec([{ id: "v", kind: "vanity", name: "Vanity", vanity: { width: 30, depth: 18, sinks: 1, mount: "floating" } }]));
    expect(qty(vanityOnly, "design-hr")).toBe(7);
    expect(designHours([])).toBe(0);
    expect(takeoff(spec([]))).toEqual([]);
  });

  it("every line carries tier, door and plain words", () => {
    const lines = takeoff(
      spec(
        [
          kitchen(),
          { id: "v", kind: "vanity", name: "Vanity", vanity: { width: 36, depth: 21, sinks: 1, mount: "standing" }, materials: { finish: "shinnoki-s4-pure-walnut", door: "shaker" } },
          { id: "c", kind: "closet", name: "Closet", closet: { type: "walk-in", walls: [72, 96, 72], height: 90, doors: false } },
          { id: "p", kind: "paneling", name: "Wall", paneling: { length: 120, height: 48, style: "fluted" } },
          { id: "b", kind: "builtin", name: "Desk", builtin: { type: "desk", length: 72, height: 30, depth: 24 } },
          { id: "r", kind: "bar", name: "Bar", bar: { length: 120, backBar: false, seats: true } },
        ],
        { finish: "paint:navy", door: "slim-shaker" },
      ),
    );
    for (const l of lines) {
      expect(l.qty).toBeGreaterThan(0);
      expect(l.tier).toBeTruthy();
      expect(l.door).toBeTruthy();
      expect(l.label).toBeTruthy();
      expect(l.label).not.toMatch(/\u2014|\u2013|linear|TFL|decor|SKU/i);
    }
    expect(lines.find((l) => l.areaId === "k")!.tier).toBe("paint");
    const v = lines.find((l) => l.areaId === "v" && l.key === "vanity-lf")!;
    expect(v.tier).toBe("veneer");
    expect(v.door).toBe("shaker");
    expect(lines.find((l) => l.key === "base-lf")!.label).toMatch(/^Base cabinets and island, about \d+ ft$/);
  });
});

// ---------------------------------------------------------------- layout-driven (peninsulas, corner pieces, fridge panels)

const piece = (over: Partial<Piece> & Pick<Piece, "kind" | "x" | "width">): Piece => ({
  id: `t-${over.kind}-${over.x}`,
  height: 34.5,
  depth: 24,
  elevation: 0,
  doors: over.kind === "drawer-base" ? 0 : 2,
  drawers: 1,
  label: "B",
  ...over,
});

/** A one-wall kitchen layout with a peninsula run added, the way layout.ts marks it (island + peninsula). */
function withPeninsula(length = 72, depth = 36): { area: Area; layout: AreaLayout } {
  const area: Area = { id: "k", kind: "kitchen", name: "Kitchen", kitchen: { ...defaultKitchen(), shape: "one-wall", walls: [144], appliances: SINK_ONLY, peninsula: { length, depth, seats: true } } };
  const base = layoutArea({ ...area, kitchen: { ...area.kitchen!, peninsula: undefined } });
  const pen: Run = {
    id: "rp",
    index: base.runs.length,
    length,
    origin: [144, 24],
    angle: 90,
    pieces: [piece({ kind: "base", x: 0, width: 36 }), piece({ kind: "base", x: 36, width: 36 })],
    counter: { from: 0, to: length, depth },
    finishedEnds: ["start", "end"],
    island: true,
    peninsula: true,
  };
  return { area, layout: { ...base, runs: [...base.runs, pen] } };
}

describe("peninsulas", () => {
  const plain = (() => {
    const area: Area = { id: "k", kind: "kitchen", name: "Kitchen", kitchen: { ...defaultKitchen(), shape: "one-wall", walls: [144], appliances: SINK_ONLY } };
    return areaLines(spec([area]), area, layoutArea(area));
  })();

  it("count base feet, the finished back, the seating top and one end panel at the free end", () => {
    const { area, layout } = withPeninsula(72, 36);
    const lines = areaLines(spec([area]), area, layout);
    expect(qty(lines, "base-lf") - qty(plain, "base-lf")).toBeCloseTo(72 / 12, 2);
    expect(qty(lines, "island-back-sf")).toBeCloseTo((72 * 36) / 144, 2);
    expect(lines.find((l) => l.key === "island-back-sf")!.label).toMatch(/^Finished back of the peninsula/);
    // the free end only (the start meets the wall run)
    expect(qty(lines, "end-panel-ea") - qty(plain, "end-panel-ea")).toBe(1);
    // its whole top (seating overhang included), with no backsplash
    expect(qty(lines, "counter-sf") - qty(plain, "counter-sf")).toBeCloseTo((72 * 36) / 144, 2);
    expect(lines.find((l) => l.key === "base-lf")!.label).toMatch(/^Base cabinets and peninsula, about \d+ ft$/);
  });

  it("the layout's own peninsula (when it builds one) prices the same way", () => {
    const area: Area = { id: "k", kind: "kitchen", name: "Kitchen", kitchen: { ...defaultKitchen(), shape: "L", appliances: SINK_ONLY, peninsula: { length: 72, depth: 36, seats: true } } };
    const layout = layoutArea(area);
    const pen = layout.runs.find((r) => r.peninsula);
    const lines = takeoff(spec([area]));
    if (!pen) return; // layout without peninsulas yet: nothing more to check
    expect(pen.island).toBe(true);
    // Was pen.length x 36: the first 24 in of the layout's peninsula run sit under the main
    // run's corner cabinet (whose side is already a finished end panel), so the back is the rest.
    expect(pen.length).toBe(24 + 72);
    expect(qty(lines, "island-back-sf")).toBeCloseTo(((pen.length - 24) * 36) / 144, 2);
    expect(qty(lines, "island-back-sf")).toBeCloseTo((72 * 36) / 144, 2);
  });

  it("a peninsula top joined to its wall run is one stone piece", () => {
    const area: Area = { id: "k", kind: "kitchen", name: "Kitchen", kitchen: { ...defaultKitchen(), shape: "one-wall", walls: [144], appliances: SINK_ONLY, peninsula: { length: 30, depth: 30, seats: false } } };
    const layout = layoutArea(area);
    const pen = layout.runs.find((r) => r.peninsula);
    if (!pen?.counter) return; // layout without a peninsula top here: nothing to check
    const lines = areaLines(spec([area]), area, layout);
    const counter = lines.find((l) => l.key === "counter-sf")!;
    // a short peninsula leg on its own would be under the minimum; joined to the wall run it is not
    expect(((pen.counter.to - pen.counter.from) * pen.counter.depth) / 144).toBeLessThan(MIN_TOP_SF);
    expect(counter.label).not.toMatch(/small piece/);
  });
});

describe("pieces the layout adds", () => {
  it("fridge side panels (kind end-panel) count as full-height panels, once", () => {
    const area = kitchen({ appliances: SINK_ONLY, island: undefined });
    const layout = layoutArea(area);
    const before = qty(areaLines(spec([area]), area, layout), "end-panel-ea");
    const run = layout.runs[0];
    const end = Math.max(...run.pieces.filter((p) => p.elevation < 1).map((p) => p.x + p.width));
    // a panel at the open end of the top run, where an end panel was already counted
    const withPanel: AreaLayout = {
      ...layout,
      runs: layout.runs.map((r, i) => (i === 0 ? { ...r, pieces: [...r.pieces, piece({ kind: "end-panel", x: end, width: 0.75, height: 84, doors: 0, drawers: 0 })] } : r)),
    };
    const after = qty(areaLines(spec([area]), area, withPanel), "end-panel-ea");
    expect(after - before).toBe(2 - 1);
  });

  it("corner pieces in a layout get the corner premium, whatever their label", () => {
    const area = kitchen({ appliances: SINK_ONLY });
    const layout = layoutArea(area);
    const corners = layout.runs.flatMap((r) => r.pieces).filter((p) => p.kind === "corner-base").length;
    expect(corners).toBeGreaterThan(0);
    expect(qty(takeoff(spec([area])), "corner-ea")).toBe(corners);
    const u = takeoff(spec([kitchen({ shape: "U", walls: [108, 144, 108], appliances: SINK_ONLY })]));
    expect(qty(u, "corner-ea")).toBe(2);
  });
});

// ---------------------------------------------------------------- wave 2: connected stone tops, copies, guessed codes

describe("stone tops: the minimum is per connected top", () => {
  it("an L with a short leg is one piece, not a big piece plus a small one", () => {
    // 12 ft + 30 in L: the short leg alone is about 1.6 sq ft with its backsplash
    const area = kitchen({ walls: [144, 30], appliances: SINK_ONLY, island: undefined });
    const lines = takeoff(spec([area]));
    const counter = lines.find((l) => l.key === "counter-sf")!;
    const real = ((144 + 30) * 25.5 - 25.5 * 25.5 + (144 + 30) * BACKSPLASH_IN) / 144;
    const leg = (30 * 25.5 - 25.5 * 25.5 + 30 * BACKSPLASH_IN) / 144;
    expect(leg).toBeLessThan(2);
    // before: priced as real + (10 - leg), about 8 sq ft of stone nobody cuts
    expect(counter.qty).toBeCloseTo(real, 1);
    expect(counter.label).toMatch(/^Countertop and 4 in backsplash, \d+ sq ft$/);
  });

  it("the legs of a U are one piece; a separate island is its own piece", () => {
    const u = takeoff(spec([kitchen({ shape: "U", walls: [30, 144, 30], appliances: SINK_ONLY, island: undefined })]));
    expect(u.find((l) => l.key === "counter-sf")!.label).not.toMatch(/small piece/);
    // a 30 in island top (7.5 sq ft) stays a small piece next to an L
    const withIsland = takeoff(spec([kitchen({ walls: [144, 108], appliances: SINK_ONLY, island: { length: 36, depth: 30, seats: false } })]));
    const lay = layoutArea(kitchen({ walls: [144, 108], appliances: SINK_ONLY, island: { length: 36, depth: 30, seats: false } }));
    const isl = lay.runs.find((r) => r.island && !r.peninsula);
    if (isl?.counter) {
      const c = withIsland.find((l) => l.key === "counter-sf")!;
      expect(c.label).toMatch(/priced as a small piece$/);
    }
  });

  it("a galley's two counters stay two pieces", () => {
    const g = takeoff(spec([kitchen({ shape: "galley", walls: [144, 30], appliances: SINK_ONLY, island: undefined })]));
    const c = g.find((l) => l.key === "counter-sf")!;
    expect(c.label).toMatch(/priced as a small piece$/);
  });
});

describe("repeated areas (Area.count)", () => {
  const unit = (count?: number): Area => ({ ...kitchen({ appliances: SINK_ONLY }), name: "Typical unit kitchen", count });

  it("multiplies every line of the area and says x 2 in the label", () => {
    const one = takeoff(spec([unit()]));
    const two = takeoff(spec([unit(2)]));
    for (const l of one.filter((x) => x.areaId === "k")) {
      const m = two.find((x) => x.areaId === "k" && x.key === l.key)!;
      expect(m.qty, l.key).toBeCloseTo(l.qty * 2, 2);
      expect(m.label, l.key).toBe(`${l.label}, x 2`);
    }
    expect(two.filter((x) => x.areaId === "k").length).toBe(one.filter((x) => x.areaId === "k").length);
    // designed once
    expect(qty(two, "design-hr")).toBe(qty(one, "design-hr"));
    // but twice the cabinets to deliver
    expect(qty(two, "delivery-ea")).toBeGreaterThanOrEqual(qty(one, "delivery-ea"));
  });

  it("8 units: x 8", () => {
    const eight = takeoff(spec([unit(8)]));
    expect(eight.find((l) => l.key === "base-lf")!.label).toMatch(/, x 8$/);
    expect(qty(eight, "sink-cutout-ea")).toBe(8);
  });

  it("missing, zero, negative or junk counts are one", () => {
    const one = takeoff(spec([unit()]));
    for (const c of [0, -3, Number.NaN, 1, 1.2] as number[]) expect(takeoff(spec([unit(c)])), String(c)).toEqual(one);
    expect(takeoff(spec([{ ...unit(), count: "3" as unknown as number }])).find((l) => l.key === "base-lf")!.label).toMatch(/x 3$/);
  });
});

describe("codes read by their first letter are priced, not dropped", () => {
  it("guessed base, wall, tall and vanity codes count as cabinet feet", () => {
    const known = ["B24", "W3036", "TP2496"].map((c) => parseCabinetCode(c)!);
    const guessed = ["BKS30", "WXR3036", "PNTRY24"].map((c) => parseCabinetCode(c)!);
    for (const g of guessed) expect(g.confidence).toBeLessThan(0.5);
    const lines = takeoff(spec([kitchen({ cabinets: [...known, ...guessed] })]));
    expect(qty(lines, "base-lf")).toBeCloseTo((24 + 30) / 12, 2);
    expect(qty(lines, "wall-lf")).toBeCloseTo((30 + 30) / 12, 2);
    expect(qty(lines, "tall-lf")).toBeCloseTo((24 * (96 / 90) + 24) / 12, 2);
  });

  it("farm sink bases bring their sink cutout", () => {
    const lines = takeoff(spec([kitchen({ cabinets: ["FSB36", "B24", "W3036"].map((c) => parseCabinetCode(c)!) })]));
    expect(qty(lines, "sink-cutout-ea")).toBe(1);
    expect(qty(lines, "base-lf")).toBeCloseTo(60 / 12, 2);
  });
});
