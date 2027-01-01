// Plan reader normalization: merging the same area seen twice, the cabinet-code cross-check,
// peninsulas, the printed-scale cap, highlight boxes and vanity mounts. Inputs are hand-written
// model answers in the shape READ_SCHEMA asks for, plus one coded kitchen taken from a recorded
// read (client details removed).
import { describe, expect, it } from "vitest";
import type { Area } from "@plans/types.ts";
import { combineReads } from "../readPlans";
import {
  CHECKS,
  FRIDGE_WIDTHS,
  MAX_COUNT,
  RANGE_WIDTHS,
  areaLength,
  codeRatio,
  countCheck,
  countInText,
  finalizeAreas,
  fitBox,
  guessKind,
  lookalikeCheck,
  mergeAreas,
  normArea,
  normCabinets,
  normRead,
  projectTypeOf,
  vanityFiller,
  vanityMount,
  wallFit,
} from "../../../../supabase/functions/plan-read/normalize.ts";
import { KIND_ITEMS, READ_PROMPT, READ_SCHEMA } from "../../../../supabase/functions/plan-read/prompts.ts";
import { parseCabinetCode } from "@plans/codes.ts";
import { FRIDGE_WIDTHS as LAYOUT_FRIDGE, RANGE_WIDTHS as LAYOUT_RANGE, layoutArea } from "@plans/layout.ts";

const APPL = { sink: true, dishwasher: true, range: true, rangeWidth: 30, fridge: true, fridgeWidth: 36, hood: true };

/** A kitchen item as the model answers it. */
const kitchenItem = (extra: Record<string, unknown>) => ({
  name: "Kitchen",
  sources: [{ page: 0, box: [100, 100, 400, 500] }],
  measure: "printed",
  basis: "printed",
  shape: "L",
  walls: [150, 96],
  uppers: true,
  upperHeight: 36,
  ceiling: 96,
  tallUnits: 0,
  island: null,
  peninsula: null,
  appliances: APPL,
  cabinets: [],
  confidence: 0.92,
  ...extra,
});

const vanityItem = (extra: Record<string, unknown>) => ({
  name: "Primary bath vanity",
  sources: [{ page: 0, box: [500, 100, 600, 300] }],
  measure: `30" VANITY label`,
  basis: "printed",
  width: 30,
  depth: 21,
  sinks: 1,
  mountCue: "gap under the box on elevation 2",
  mount: "floating",
  confidence: 0.93,
  ...extra,
});

const answer = (lists: Record<string, unknown[]>, pages: Array<{ index: number; kind: string }> = [{ index: 0, kind: "cabinet-plan" }]) => ({
  pages: pages.map((p) => ({ ...p, millwork: true })),
  kitchens: [],
  vanities: [],
  closets: [],
  paneling: [],
  builtins: [],
  bars: [],
  notes: [],
  ...lists,
});

const PLAN_AND_ELEVATION = [
  { index: 0, kind: "floor-plan" },
  { index: 1, kind: "elevation" },
];

describe("one area seen on two drawings is one area", () => {
  it("merges a kitchen from the plan page and its elevation page: plan lengths, elevation heights, codes once", () => {
    const r = normRead(
      answer(
        {
          kitchens: [
            kitchenItem({ walls: [150, 96], upperHeight: 36, tallUnits: 1, cabinets: ["B24", "DB30", "SB36", "B18", "DB24", "W3036"] }),
            kitchenItem({
              sources: [{ page: 1, box: [200, 100, 600, 900] }],
              shape: "one-wall",
              walls: [148],
              upperHeight: 42,
              ceiling: 108,
              tallUnits: 2,
              cabinets: ["B24", "DB30", "SB36", "W3042"],
              confidence: 0.95,
            }),
          ],
        },
        PLAN_AND_ELEVATION,
      ),
      [0, 1],
      "m",
    );
    expect(r.areas).toHaveLength(1);
    const a = r.areas[0];
    expect(a.name).toBe("Kitchen");
    expect(a.sources!.map((s) => s.page)).toEqual([0, 1]);
    const k = a.kitchen!;
    expect(k.shape).toBe("L");
    expect(k.walls).toEqual([150, 96]);
    expect(k.upperHeight).toBe(42);
    expect(k.ceiling).toBe(108);
    expect(k.tallUnits).toBe(2);
    const qty = Object.fromEntries(k.cabinets!.map((c) => [c.code, c.qty]));
    expect(qty).toEqual({ B24: 1, DB30: 1, SB36: 1, B18: 1, DB24: 1, W3036: 1, W3042: 1 });
    // The lengths came from the plan read, so its confidence stands.
    expect(a.confidence).toBe(0.92);
    expect(a.check).toBeUndefined();
  });

  it("takes the vanity mount and height from the elevation, the width from the plan", () => {
    const r = normRead(
      answer(
        {
          vanities: [
            vanityItem({ width: 30, mountCue: "plan only, no note", mount: "standing" }),
            vanityItem({ sources: [{ page: 1, box: [300, 300, 500, 600] }], width: 30, height: 20, mountCue: "gap under the box, no toe kick", mount: "standing" }),
          ],
        },
        PLAN_AND_ELEVATION,
      ),
      [0, 1],
      "m",
    );
    expect(r.areas).toHaveLength(1);
    expect(r.areas[0].vanity).toEqual({ width: 30, depth: 21, sinks: 1, mount: "floating", height: 20 });
  });

  it("flags a vanity whose plan and elevation widths differ a little", () => {
    const r = normRead(
      answer({ vanities: [vanityItem({ width: 30 }), vanityItem({ sources: [{ page: 1, box: [300, 300, 500, 600] }], width: 31.5 })] }, PLAN_AND_ELEVATION),
      [0, 1],
      "m",
    );
    expect(r.areas).toHaveLength(1);
    expect(r.areas[0].vanity!.width).toBe(30);
    expect(r.areas[0].confidence).toBeLessThanOrEqual(0.6);
    expect(r.areas[0].check).toBe(`Please check the vanity width. ${CHECKS.twoSizes}`);
  });

  it("keeps different vanities apart: other names, or the same name with clearly different sizes", () => {
    const r = normRead(
      answer({
        vanities: [
          vanityItem({ name: "Primary bath vanity", width: 30 }),
          vanityItem({ name: "Hall bath vanity", width: 30, sources: [{ page: 0, box: [700, 100, 800, 300] }] }),
          vanityItem({ name: "Bathroom vanity", width: 24, sources: [{ page: 0, box: [100, 700, 200, 800] }] }),
          vanityItem({ name: "Bathroom vanity", width: 60, sources: [{ page: 0, box: [300, 700, 400, 900] }] }),
        ],
      }),
      [0],
      "m",
    );
    expect(r.areas.map((a) => a.name)).toEqual(["Primary bath vanity", "Hall bath vanity", "Bathroom vanity", "Bathroom vanity 2"]);
  });

  it("merges the same kitchen across reads, lengths from the cabinet plan", () => {
    const r1 = normRead(answer({ kitchens: [kitchenItem({ walls: [150, 96], confidence: 0.8 })] }, [{ index: 0, kind: "cabinet-plan" }]), [0], "m");
    const r2 = normRead(
      answer({ kitchens: [kitchenItem({ sources: [{ page: 3, box: [100, 100, 500, 900] }], shape: "one-wall", walls: [140], upperHeight: 42, confidence: 0.95 })] }, [{ index: 3, kind: "elevation" }]),
      [3],
      "m",
    );
    const out = combineReads([r1, r2]);
    expect(out.areas).toHaveLength(1);
    expect(out.areas[0].kitchen!.walls).toEqual([150, 96]);
    expect(out.areas[0].kitchen!.upperHeight).toBe(42);
    expect(out.areas[0].sources).toHaveLength(2);
  });

  it("still merges overlapping boxes on one page whatever the names", () => {
    const a = normArea({ kind: "vanity", name: "Vanity", vanity: { width: 30 }, sources: [{ page: 0, box: [100, 100, 300, 300] }], confidence: 0.9 }, new Set([0]))!;
    const b = normArea({ kind: "vanity", name: "Bath vanity", vanity: { width: 30 }, sources: [{ page: 0, box: [110, 110, 290, 290] }], confidence: 0.8 }, new Set([0]))!;
    expect(mergeAreas([[a, b]])).toHaveLength(1);
  });
});

// A one-page coded kitchen plan as the reader returned it on 2026-11-27 (client details removed).
const RECORDED_CODED_KITCHEN = {
  kind: "kitchen",
  name: "Kitchen",
  kitchen: {
    shape: "U",
    walls: [72.75, 380.75, 204.875],
    uppers: true,
    upperHeight: 42,
    ceiling: 96,
    tallUnits: 5,
    appliances: APPL,
    island: { length: 108, depth: 43.25, seats: false },
    cabinets: [
      "TP302494.8", "TP182494.8", 'F5/8"94.8', "WC2442", "WC3042", "LS36/42", "F1.8/42", "F1.4/34", "F334", "DB36", "W1842", "DB18",
      "W3018", "W3018", "MICRO30", "MICRO30", "TB18", "W1542", "W1542", 'F3-1/2"32', 'F3-1/2"32', 'F.7/8"34', "SB33", "DW", "W2742",
      "W2742", "DB24", 'F.7/16"', 'F1-3/16"94', "TP301294", "TP301294", "TP241294", "B24", "B24", "DB30", "DB30", "DB30", "OVEN 30",
      'F1"94.8', 'F1"94.8', 'F1"94.8', "W301718", "W304218", "DB33", "DB33", "W3342", 'F1-7/8"42', "SB24", "W2436", "TB15", "FRIDGE 36",
    ],
  },
  sources: [{ page: 0, box: [105, 52, 845, 915] }],
  confidence: 0.95,
};

describe("cabinet codes against the walls", () => {
  it("passes a recorded coded kitchen whose codes fit its runs, and reads TB as a tray base", () => {
    const a = finalizeAreas([normArea(RECORDED_CODED_KITCHEN, new Set([0]))!])[0];
    const r = codeRatio(a.kitchen!)!;
    expect(r).toBeGreaterThan(0.8);
    expect(r).toBeLessThan(1);
    expect(a.confidence).toBe(0.95);
    expect(a.check).toBeUndefined();
    expect(a.kitchen!.cabinets!.find((c) => c.code === "TB15")).toMatchObject({ kind: "base", width: 15 });
  });

  it("flags codes that do not add up to the walls, once", () => {
    const raw = { kind: "kitchen", name: "Kitchen", kitchen: { shape: "L", walls: [150, 150], appliances: APPL, cabinets: ["B24", "DB30", "SB36"] }, sources: [{ page: 0, box: [1, 1, 500, 500] }], confidence: 0.95 };
    const a = finalizeAreas([normArea(raw, new Set([0]))!])[0];
    expect(codeRatio(a.kitchen!)).toBeLessThan(0.8);
    expect(a.confidence).toBe(0.5);
    expect(a.check).toBe(CHECKS.codes);
    // Normalizing again (the browser does) changes nothing.
    const again = finalizeAreas([normArea(a, new Set([0]))!])[0];
    expect(again.check).toBe(CHECKS.codes);
    expect(again.confidence).toBe(0.5);
  });

  it("flags too many codes for the walls and keeps the model's own check", () => {
    const raw = {
      kind: "kitchen",
      name: "Kitchen",
      kitchen: { shape: "one-wall", walls: [120], appliances: { ...APPL, fridge: false }, cabinets: ["B36", "B36", "B36", "DB30", "DB30"] },
      sources: [{ page: 0, box: [1, 1, 500, 500] }],
      confidence: 0.9,
      check: "Please check the range width.",
    };
    const a = finalizeAreas([normArea(raw, new Set([0]))!])[0];
    expect(codeRatio(a.kitchen!)).toBeGreaterThan(1.25);
    expect(a.check).toBe(`Please check the range width. ${CHECKS.codes}`);
  });

  it("does not judge a kitchen with only a few codes or only appliance tags", () => {
    const raw = { kind: "kitchen", name: "Kitchen", kitchen: { shape: "L", walls: [150, 150], appliances: APPL, cabinets: ["DW", "B24", "FRIDGE 36"] }, sources: [{ page: 0, box: [1, 1, 500, 500] }], confidence: 0.95 };
    const a = finalizeAreas([normArea(raw, new Set([0]))!])[0];
    expect(codeRatio(a.kitchen!)).toBeUndefined();
    expect(a.confidence).toBe(0.95);
  });

  it("counts island and peninsula cabinets in the room for codes", () => {
    const a = normArea(
      {
        kind: "kitchen",
        name: "Kitchen",
        kitchen: { shape: "one-wall", walls: [120], appliances: { ...APPL, fridge: false }, peninsula: { length: 72, depth: 36, seats: true }, cabinets: ["B30", "B36", "DB30", "B36", "DB36"] },
        confidence: 0.9,
      },
      new Set([0]),
    )!;
    // 120 - 24 - 30 + 72 = 138 for 168 in of codes
    expect(codeRatio(a.kitchen!)).toBeCloseTo(1.22, 2);
  });
});

describe("peninsulas", () => {
  const read = (k: Record<string, unknown>) => normRead(answer({ kitchens: [kitchenItem(k)] }), [0], "m").areas[0];

  it("keeps an L kitchen with a peninsula and seats", () => {
    const a = read({ shape: "L", walls: [154, 50.25], peninsula: { length: 110, depth: 34, seats: true } });
    expect(a.kitchen!.shape).toBe("L");
    expect(a.kitchen!.walls).toEqual([154, 50.25]);
    expect(a.kitchen!.peninsula).toEqual({ length: 110, depth: 34, seats: true });
    expect(areaLength(a)).toBe(154 + 50.25 - 24 + 110);
  });

  it("turns a U whose leg is the peninsula into an L plus the peninsula", () => {
    const a = read({ shape: "U", walls: [50, 154, 134], peninsula: { length: 110, depth: 34, seats: true } });
    expect(a.kitchen!.shape).toBe("L");
    expect(a.kitchen!.walls).toEqual([154, 50]);
    expect(a.kitchen!.peninsula!.length).toBe(110);
    expect(a.confidence).toBe(0.92);
  });

  it("drops a one-wall kitchen's peninsula that was also listed as a run", () => {
    const a = read({ shape: "one-wall", walls: [139, 110], peninsula: { length: 108, depth: 30, seats: false } });
    expect(a.kitchen!.shape).toBe("one-wall");
    expect(a.kitchen!.walls).toEqual([139]);
    expect(a.kitchen!.peninsula!.length).toBe(108);
  });

  it("asks to check a peninsula that does not fit the shape", () => {
    const u = read({ shape: "U", walls: [96, 144, 96], peninsula: { length: 40, depth: 30, seats: false } });
    expect(u.kitchen!.peninsula).toBeUndefined();
    expect(u.kitchen!.shape).toBe("U");
    expect(u.confidence).toBeLessThanOrEqual(0.5);
    expect(u.check).toBe("Please check the peninsula.");
    const g = read({ shape: "galley", walls: [144, 144], peninsula: { length: 60, depth: 30, seats: false } });
    expect(g.kitchen!.peninsula).toBeUndefined();
  });

  it("survives being normalized again", () => {
    const a = read({ shape: "L", walls: [154, 50.25], peninsula: { length: 110, depth: 34, seats: true } });
    expect(normArea(a, new Set([0]))!.kitchen!.peninsula).toEqual({ length: 110, depth: 34, seats: true });
  });
});

describe("sizes measured off the drawing", () => {
  const read = (v: Record<string, unknown>) => normRead(answer({ vanities: [vanityItem(v)] }), [0], "m").areas[0];

  it("caps scale-measured sizes at 0.5 and says why", () => {
    const a = read({ basis: "scale", confidence: 0.9 });
    expect(a.confidence).toBe(0.5);
    expect(a.check).toBe(`Please check the vanity width. ${CHECKS.scale}`);
  });

  it("adds the reason to the model's own check for guesses", () => {
    const a = read({ basis: "guess", confidence: 0.7, check: "Please check the vanity depth." });
    expect(a.confidence).toBe(0.5);
    expect(a.check).toBe(`Please check the vanity depth. ${CHECKS.guess}`);
  });

  it("trusts printed sizes and lets calibrated ones stay fairly sure", () => {
    expect(read({ basis: "printed", confidence: 0.95 }).confidence).toBe(0.95);
    const c = read({ basis: "calibrated", confidence: 0.95 });
    expect(c.confidence).toBe(0.8);
    expect(c.check).toBeUndefined();
  });

  it("catches an older answer that only says it scaled the drawing, and stays the same when normalized again", () => {
    const a = normArea({ kind: "vanity", name: "Vanity", vanity: { width: 30, mount: "floating" }, sources: [{ page: 0, box: [1, 1, 300, 300] }], confidence: 0.9, notes: "Sizes: measured with the drawing scale" }, new Set([0]))!;
    expect(a.confidence).toBe(0.5);
    const again = normArea(a, new Set([0]))!;
    expect(again.check).toBe(a.check);
    expect(again.confidence).toBe(0.5);
  });
});

describe("highlight boxes", () => {
  it("shrinks a whole-view box to the cabinet runs", () => {
    expect(fitBox([50, 50, 950, 950], [[100, 100, 200, 600], [100, 500, 500, 600]])).toEqual([92, 92, 508, 608]);
  });

  it("keeps the box when there are no runs, when it is already small, or when the runs are no tighter", () => {
    expect(fitBox([50, 50, 950, 950], undefined)).toEqual([50, 50, 950, 950]);
    expect(fitBox([100, 100, 400, 500], [[120, 120, 200, 300]])).toEqual([100, 100, 400, 500]);
    expect(fitBox([50, 50, 950, 950], [[0, 0, 1000, 990]])).toEqual([50, 50, 950, 950]);
    expect(fitBox([50, 50, 950, 950], [[60, 60, 940, 940]])).toEqual([50, 50, 950, 950]);
  });

  it("uses the runs when the box is missing, and shrinks inside a real read", () => {
    expect(fitBox(undefined, [[100, 100, 200, 300]])).toEqual([92, 92, 208, 308]);
    const r = normRead(answer({ kitchens: [kitchenItem({ sources: [{ page: 0, box: [40, 30, 960, 970], runs: [[100, 100, 180, 700], [100, 100, 600, 180]] }] })] }), [0], "m");
    expect(r.areas[0].sources![0].box).toEqual([92, 92, 608, 708]);
  });
});

describe("vanity mount", () => {
  it("follows the cue the model wrote, not its answer", () => {
    expect(vanityMount("standing", "gap under the box on elevation 5")).toBe("floating");
    expect(vanityMount("standing", "no toe kick, box stops above the floor line")).toBe("floating");
    expect(vanityMount("standing", "WH note on plan")).toBe("floating");
    expect(vanityMount("floating", "toe kick on elevation 3")).toBe("standing");
    expect(vanityMount("floating", "legs to the floor")).toBe("standing");
  });

  it("is standing without a cue, unless the name or notes say floating", () => {
    expect(vanityMount("floating", "plan only, no note")).toBe("standing");
    expect(vanityMount("standing", "plan only", "Custom wall-hung vanity shelf")).toBe("floating");
    expect(vanityMount("floating", "", "Floor standing 30-inch vanity")).toBe("standing");
  });

  it("keeps the mount of an area that was already normalized (no cue)", () => {
    expect(vanityMount("floating", undefined)).toBe("floating");
    expect(vanityMount("standing", undefined)).toBe("standing");
  });

  it("writes the cue in the owner's notes", () => {
    const a = normRead(answer({ vanities: [vanityItem({ mountCue: "gap under the box on elevation 2", mount: "standing", notes: "Oak" })] }), [0], "m").areas[0];
    expect(a.vanity!.mount).toBe("floating");
    expect(a.notes).toBe(`Oak Sizes: 30" VANITY label Mount: gap under the box on elevation 2.`);
    // The browser normalizes again: the mount stays.
    expect(normArea(a, new Set([0]))!.vanity!.mount).toBe("floating");
  });
});

describe("recorded reads normalize again unchanged", () => {
  it("keeps a recorded multi-bath read as it was", () => {
    const recorded: Area[] = [
      { id: "a1", kind: "vanity", name: "Primary bath vanity", vanity: { width: 48, depth: 22, sinks: 1, mount: "floating", height: 19 }, sources: [{ page: 0, box: [545, 85, 800, 350] }, { page: 0, box: [550, 435, 810, 645] }], confidence: 0.95 },
      { id: "a2", kind: "vanity", name: "Secondary bath vanity", vanity: { width: 30, depth: 21, sinks: 1, mount: "standing", height: 32 }, sources: [{ page: 1, box: [515, 60, 825, 345] }], confidence: 0.95 },
      { id: "a3", kind: "vanity", name: "Powder room vanity", vanity: { width: 58, depth: 16, sinks: 1, mount: "floating" }, sources: [{ page: 2, box: [575, 60, 820, 255] }], confidence: 0.95 },
    ];
    const out = combineReads([{ pages: [0, 1, 2].map((index) => ({ index, kind: "elevation" as const, millwork: true })), areas: recorded, notes: [], model: "m" }]);
    expect(out.areas.map((a) => [a.name, a.vanity!.width, a.vanity!.mount, a.confidence])).toEqual([
      ["Primary bath vanity", 48, "floating", 0.95],
      ["Secondary bath vanity", 30, "standing", 0.95],
      ["Powder room vanity", 58, "floating", 0.95],
    ]);
  });
});

// ---------------------------------------------------------------- wave 2: project type, counts, kitchens read twice, widths, codes

const PLAN_PAGES = [
  { index: 0, kind: "cabinet-plan" },
  { index: 1, kind: "elevation" },
  { index: 2, kind: "elevation" },
  { index: 3, kind: "cabinet-plan" },
];
const src = (page: number, box = [100, 100, 400, 500]) => [{ page, box }];
const vanityRaw0 = (name: string, page: number) => ({ kind: "vanity", name, vanity: { width: 30, depth: 21, sinks: 1, mount: "floating" }, sources: src(page, [500, 100, 600, 300]), confidence: 0.93 });

describe("home or business", () => {
  it("takes the model's answer for a restaurant set and for a home with a wet bar", () => {
    const biz = normRead({ ...answer({ bars: [{ name: "Main bar", sources: src(0), measure: "46'-0\" bar front", basis: "printed", count: 1, length: 552, backBar: true, seats: true, confidence: 0.9 }] }), projectCue: "restaurant bid set with a bar and banquettes", projectType: "business" }, [0], "m");
    expect(biz.projectType).toBe("business");
    const home = normRead({ ...answer({ kitchens: [kitchenItem({ count: 1 }), kitchenItem({ name: "Wet bar", shape: "one-wall", walls: [72], sources: src(0, [600, 600, 800, 900]), count: 1 })] }), projectCue: "one apartment, kitchen and wet bar", projectType: "home" }, [0], "m");
    expect(home.projectType).toBe("home");
  });

  it("calls a developer's set of typical unit kitchens a business, whatever the model said", () => {
    const r = normRead({ ...answer({ kitchens: [kitchenItem({ name: "Typical unit kitchen", count: 8 })] }), projectCue: "apartment kitchen", projectType: "home" }, [0], "m");
    expect(r.areas[0].count).toBe(8);
    expect(r.projectType).toBe("business");
  });

  it("reads business words when an older answer has no project type, and is a home otherwise", () => {
    expect(normRead({ ...answer({}, [{ index: 0, kind: "elevation" }]), pages: [{ index: 0, kind: "elevation", millwork: true, title: "A-406 Restaurant bar elevations" }] }, [0], "m").projectType).toBe("business");
    expect(normRead(answer({ kitchens: [kitchenItem({})] }), [0], "m").projectType).toBe("home");
    expect(projectTypeOf(undefined, ["Lobby reception desk"], [])).toBe("business");
    expect(projectTypeOf(undefined, ["Home office desk", "Primary bath vanity"], [])).toBe("home");
    expect(projectTypeOf("Business", [], [])).toBe("business");
  });

  it("asks the model for it at the top level", () => {
    const schema = READ_SCHEMA as unknown as { properties: Record<string, { enum?: string[] }>; required: string[] };
    expect(schema.properties.projectType.enum).toEqual(["home", "business"]);
    expect(schema.required).toEqual(expect.arrayContaining(["projectCue", "projectType"]));
    expect(READ_PROMPT).toMatch(/projectType: "business" for anything that is not one family's home: restaurants, bars, cafes, offices/);
  });
});

describe("unit counts", () => {
  it("keeps the model's count and asks the customer to check it", () => {
    const a = normRead(answer({ kitchens: [kitchenItem({ name: "Typical unit kitchen", count: 8, measure: "(8) UNITS on the unit matrix" })] }), [0], "m").areas[0];
    expect(a.count).toBe(8);
    expect(a.confidence).toBe(0.92);
    expect(a.check).toBe(countCheck(8));
    // The browser normalizes again: one count line, same count.
    const again = normArea(a, new Set([0]))!;
    expect(again.count).toBe(8);
    expect(again.check).toBe(countCheck(8));
  });

  it("reads a count written in the name, and in the notes of an answer without a count", () => {
    expect(normRead(answer({ kitchens: [kitchenItem({ name: "Typical unit kitchen (12 units)", count: 1 })] }), [0], "m").areas[0].count).toBe(12);
    const noCount = normArea({ kind: "vanity", name: "Guest bath vanity", vanity: { width: 30 }, sources: src(0), confidence: 0.9, notes: "TYP. OF 4 UNITS" }, new Set([0]))!;
    expect(noCount.count).toBe(4);
    // The model said 1: notes do not overrule it ("(2) units of drawers" is not two vanities).
    const said = normRead(answer({ vanities: [vanityItem({ count: 1, notes: "(2) units of drawers" })] }), [0], "m").areas[0];
    expect(said.count).toBeUndefined();
    expect(said.check).toBeUndefined();
  });

  it("does not read a bare TYP. (a typical dimension) as a count", () => {
    expect(countInText(`36" TYP.`)).toBeUndefined();
    expect(countInText("Shaker doors, typ.")).toBeUndefined();
    expect(countInText("(8) UNITS")).toBe(8);
    expect(countInText("typical 10 units")).toBe(10);
    expect(countInText("3 identical baths")).toBe(3);
    expect(countInText("(1) unit")).toBeUndefined();
  });

  it("caps the count and takes the larger count when one piece is read twice", () => {
    expect(normArea({ kind: "vanity", name: "Hotel bath vanity", vanity: { width: 30 }, count: 4000, sources: src(0), confidence: 0.9 }, new Set([0]))!.count).toBe(MAX_COUNT);
    const r = normRead(
      answer(
        {
          vanities: [
            vanityItem({ name: "Unit bath vanity", count: 1 }),
            vanityItem({ name: "Unit bath vanity", count: 6, sources: src(1, [300, 300, 500, 600]) }),
          ],
        },
        PLAN_AND_ELEVATION,
      ),
      [0, 1],
      "m",
    );
    expect(r.areas).toHaveLength(1);
    expect(r.areas[0].count).toBe(6);
    expect(r.areas[0].check).toBe(countCheck(6));
  });

  it("asks for a count on every item", () => {
    for (const k of Object.values(KIND_ITEMS)) expect((k.schema as unknown as { required: string[] }).required).toContain("count");
    expect(READ_PROMPT).toMatch(/A bare "TYP\." next to a dimension/);
  });
});

describe("two kitchens with the same name", () => {
  it("keeps a second, bigger kitchen drawn on another plan page, and asks if it is the same", () => {
    const r = normRead(
      answer(
        {
          kitchens: [
            kitchenItem({ walls: [144, 108], sources: src(0) }),
            kitchenItem({ walls: [192, 120], sources: src(3, [500, 500, 800, 800]) }),
          ],
        },
        PLAN_PAGES,
      ),
      [0, 1, 2, 3],
      "m",
    );
    expect(r.areas.map((a) => [a.name, a.kitchen!.walls])).toEqual([
      ["Kitchen", [144, 108]],
      ["Kitchen 2", [192, 120]],
    ]);
    expect(r.areas[0].check).toBe(lookalikeCheck("Kitchen 2"));
    expect(r.areas[1].check).toBe(lookalikeCheck("Kitchen"));
    expect(r.areas[1].confidence).toBe(0.92);
  });

  it("across reads, needs the total run within 25% to be one kitchen", () => {
    const k = (walls: number[], page: number) => normArea({ kind: "kitchen", name: "Kitchen", kitchen: { shape: walls.length === 2 ? "L" : "one-wall", walls, appliances: APPL }, sources: src(page, [100 * page, 0, 100 * page + 50, 50]), confidence: 0.9 }, new Set([0, 1]))!;
    // No page kinds: 25%.
    expect(mergeAreas([[k([150, 96], 0)], [k([140, 100], 1)]])).toHaveLength(1);
    expect(mergeAreas([[k([150, 96], 0)], [k([200, 150], 1)]])).toHaveLength(2);
  });

  it("keeps two close-sized kitchens from one read on two floor plans, names them apart and asks on both", () => {
    // A two-family brownstone: "Kitchen" on the garden floor plan and on the parlor floor plan.
    const pages = [
      { index: 0, kind: "floor-plan" },
      { index: 1, kind: "floor-plan" },
    ];
    const r = normRead(
      answer(
        {
          kitchens: [
            kitchenItem({ walls: [144, 120], sources: src(0) }),
            kitchenItem({ walls: [150, 120], sources: src(1) }),
          ],
        },
        pages,
      ),
      [0, 1],
      "m",
    );
    expect(r.areas.map((a) => [a.name, a.kitchen!.walls])).toEqual([
      ["Kitchen", [144, 120]],
      ["Kitchen 2", [150, 120]],
    ]);
    expect(r.areas[0].check).toBe(lookalikeCheck("Kitchen 2"));
    expect(r.areas[1].check).toBe(lookalikeCheck("Kitchen"));
    // Normalizing again (the browser does) keeps both and does not repeat the lines.
    const again = combineReads([r]);
    expect(again.areas.map((a) => [a.name, a.check])).toEqual([
      ["Kitchen", lookalikeCheck("Kitchen 2")],
      ["Kitchen 2", lookalikeCheck("Kitchen")],
    ]);
    // No page kinds: still two.
    expect(mergeAreas([[r.areas[0], { ...r.areas[1], name: "Kitchen" }]])).toHaveLength(2);
  });

  it("still merges same-name kitchens in one read when the boxes overlap, or an elevation of one wall", () => {
    const overlap = normRead(
      answer({ kitchens: [kitchenItem({ walls: [144, 120], sources: src(0) }), kitchenItem({ walls: [150, 120], sources: src(0, [110, 110, 390, 490]) })] }, [{ index: 0, kind: "floor-plan" }]),
      [0],
      "m",
    );
    expect(overlap.areas).toHaveLength(1);
    expect(overlap.areas[0].check).toBeUndefined();
    const wall = normRead(
      answer({ kitchens: [kitchenItem({ walls: [144, 120], sources: src(0) }), kitchenItem({ shape: "one-wall", walls: [146], upperHeight: 42, sources: src(1) })] }, PLAN_AND_ELEVATION),
      [0, 1],
      "m",
    );
    expect(wall.areas).toHaveLength(1);
    expect(wall.areas[0].kitchen!.walls).toEqual([144, 120]);
    expect(wall.areas[0].kitchen!.upperHeight).toBe(42);
    expect(wall.areas[0].check).toBeUndefined();
  });

  it("never merges a numbered kitchen into the first one across reads", () => {
    const r1 = normRead(answer({ kitchens: [kitchenItem({ walls: [144, 108], sources: src(0) }), kitchenItem({ walls: [192, 120], sources: src(3, [500, 500, 800, 800]) })] }, PLAN_PAGES), [0, 1, 2, 3], "m");
    // The next read was told "Kitchen 2" and sees its elevations.
    const r2 = normRead(answer({ kitchens: [kitchenItem({ name: "Kitchen 2", walls: [192, 120], upperHeight: 42, sources: src(2) })] }, [{ index: 2, kind: "elevation" }]), [2], "m");
    expect(r2.areas[0].name).toBe("Kitchen 2");
    const out = combineReads([r1, r2]);
    expect(out.areas.map((a) => [a.name, a.kitchen!.walls, a.sources!.map((s) => s.page)])).toEqual([
      ["Kitchen", [144, 108], [0]],
      ["Kitchen 2", [192, 120], [3, 2]],
    ]);
    expect(out.areas[1].kitchen!.upperHeight).toBe(42);
  });

  it("matches a vanity the model named with a number to that vanity, not the first one", () => {
    // Two 30 in vanities numbered by the reader (finalizeAreas), then a read told "Bathroom vanity 2".
    const pages = [{ index: 0, kind: "floor-plan" as const, millwork: true }, { index: 1, kind: "floor-plan" as const, millwork: true }];
    const two = finalizeAreas([normArea(vanityRaw0("Bathroom vanity", 0), new Set([0, 1]))!, normArea(vanityRaw0("Bathroom vanity", 1), new Set([0, 1]))!]);
    const r1 = { pages, areas: two, notes: [], model: "m" };
    expect(r1.areas.map((a) => a.name)).toEqual(["Bathroom vanity", "Bathroom vanity 2"]);
    const r2 = normRead(answer({ vanities: [vanityItem({ name: "Bathroom vanity 2", height: 20, sources: src(4) })] }, [{ index: 4, kind: "elevation" }]), [4], "m");
    expect(r2.areas[0].name).toBe("Bathroom vanity 2");
    const out = combineReads([r1, r2]);
    expect(out.areas).toHaveLength(2);
    expect(out.areas[1].sources!.map((s) => s.page)).toEqual([1, 4]);
    expect(out.areas[0].sources!.map((s) => s.page)).toEqual([0]);
  });
});

describe("a kitchen elevation with its own name", () => {
  const plan = (extra: Record<string, unknown> = {}) => kitchenItem({ walls: [144, 108], sources: src(0), ...extra });

  it("joins the plan kitchen whose wall it shows: plan lengths, elevation heights, priced once", () => {
    const r = normRead(
      answer({ kitchens: [plan(), kitchenItem({ name: "Kitchen range wall", shape: "one-wall", walls: [146], upperHeight: 42, ceiling: 108, sources: src(1), confidence: 0.95 })] }, PLAN_PAGES),
      [0, 1, 2, 3],
      "m",
    );
    expect(r.areas).toHaveLength(1);
    const a = r.areas[0];
    expect(a.name).toBe("Kitchen");
    expect(a.kitchen!.shape).toBe("L");
    expect(a.kitchen!.walls).toEqual([144, 108]);
    expect(a.kitchen!.upperHeight).toBe(42);
    expect(a.kitchen!.ceiling).toBe(108);
    expect(a.sources!.map((s) => s.page)).toEqual([0, 1]);
    expect(a.check).toBeUndefined();
  });

  it("joins on the island too, and picks the plan kitchen it fits", () => {
    const r = normRead(
      answer(
        {
          kitchens: [
            plan({ island: { length: 108, depth: 42, seats: true } }),
            kitchenItem({ name: "Unit 3B kitchen", walls: [192, 120], sources: src(3, [500, 500, 800, 800]) }),
            kitchenItem({ name: "Island elevation", shape: "one-wall", walls: [110], sources: src(1) }),
            kitchenItem({ name: "Unit 3B sink wall", shape: "one-wall", walls: [190], sources: src(2) }),
          ],
        },
        PLAN_PAGES,
      ),
      [0, 1, 2, 3],
      "m",
    );
    expect(r.areas.map((a) => [a.name, a.sources!.map((s) => s.page)])).toEqual([
      ["Kitchen", [0, 1]],
      ["Unit 3B kitchen", [3, 2]],
    ]);
  });

  it("stays when it fits no wall, with a check line, and normalizing again does not repeat it", () => {
    const r = normRead(answer({ kitchens: [plan(), kitchenItem({ name: "Pantry wall", shape: "one-wall", walls: [60], sources: src(1) })] }, PLAN_PAGES), [0, 1, 2, 3], "m");
    expect(r.areas.map((a) => a.name)).toEqual(["Kitchen", "Pantry wall"]);
    expect(r.areas[1].check).toBe(lookalikeCheck("Kitchen"));
    expect(r.areas[1].confidence).toBe(0.92);
    const again = combineReads([r]);
    expect(again.areas[1].check).toBe(lookalikeCheck("Kitchen"));
    expect(again.areas[0].check).toBeUndefined();
  });

  it("is left alone when the set has no plan view of a kitchen", () => {
    const r = normRead(answer({ kitchens: [kitchenItem({ name: "Kitchen elevation", shape: "one-wall", walls: [146], sources: src(1) })] }, PLAN_PAGES), [0, 1, 2, 3], "m");
    expect(r.areas).toHaveLength(1);
    expect(r.areas[0].check).toBeUndefined();
  });

  it("fits runs within 10%", () => {
    const k = (walls: number[], island?: number) => ({ shape: "L" as const, walls, uppers: true, upperHeight: 36, ceiling: 96, tallUnits: 0, appliances: APPL, ...(island ? { island: { length: island, depth: 36, seats: false } } : {}) });
    expect(wallFit(k([150]), k([144, 108]))).toBeCloseTo(0.04, 2);
    expect(wallFit(k([165]), k([144, 108]))).toBeUndefined();
    expect(wallFit(k([150, 100]), k([144, 108]))).toBeCloseTo(0.074, 2);
    expect(wallFit(k([96]), k([144, 120], 100))).toBe(0.04);
  });
});

describe("range and fridge widths", () => {
  const appl = (rangeWidth: unknown, fridgeWidth: unknown) =>
    normArea({ kind: "kitchen", name: "Kitchen", kitchen: { shape: "L", walls: [200, 150], appliances: { ...APPL, rangeWidth, fridgeWidth } }, sources: src(0), confidence: 0.9 }, new Set([0]))!.kitchen!.appliances;

  it("keeps 24 and 48 inch ranges and 24, 42 and 48 inch fridges", () => {
    expect(appl(24, 24)).toMatchObject({ rangeWidth: 24, fridgeWidth: 24 });
    expect(appl(48, 42)).toMatchObject({ rangeWidth: 48, fridgeWidth: 42 });
    expect(appl(36, 48)).toMatchObject({ rangeWidth: 36, fridgeWidth: 48 });
  });

  it("snaps to the nearest size and defaults to 30 and 36", () => {
    expect(appl(31, 34)).toMatchObject({ rangeWidth: 30, fridgeWidth: 36 });
    expect(appl(60, 54)).toMatchObject({ rangeWidth: 48, fridgeWidth: 48 });
    expect(appl(undefined, undefined)).toMatchObject({ rangeWidth: 30, fridgeWidth: 36 });
  });

  it("rounds a tie up, as the layout does", () => {
    expect(appl(33, 33)).toMatchObject({ rangeWidth: 36, fridgeWidth: 36 });
    expect(appl(27, 27)).toMatchObject({ rangeWidth: 30, fridgeWidth: 30 });
    expect(appl(42, 45)).toMatchObject({ rangeWidth: 48, fridgeWidth: 48 });
    expect(appl(0, 0)).toMatchObject({ rangeWidth: 30, fridgeWidth: 36 });
    const upper = (upperHeight: number) => normArea({ kind: "kitchen", name: "Kitchen", kitchen: { shape: "L", walls: [200, 150], upperHeight, appliances: APPL }, sources: src(0), confidence: 0.9 }, new Set([0]))!.kitchen!.upperHeight;
    expect(upper(33)).toBe(36);
    expect(upper(39)).toBe(42);
    // The layout, given the raw width, draws the same range and fridge.
    const drawn = (w: number) => {
      const kitchen = { shape: "one-wall" as const, walls: [240], uppers: true, upperHeight: 36, ceiling: 96, tallUnits: 0, appliances: { ...APPL, rangeWidth: w, fridgeWidth: w } };
      const pieces = layoutArea({ id: "a1", kind: "kitchen", name: "Kitchen", kitchen }).runs.flatMap((r) => r.pieces);
      // the fridge's opening is 1/2 in wider than the fridge
      return [pieces.find((x) => x.kind === "range")?.width, pieces.find((x) => x.kind === "fridge")!.width - 0.5];
    };
    for (const w of [27, 33, 39, 45]) {
      const a = appl(w, w);
      expect([a.rangeWidth, a.fridgeWidth]).toEqual(drawn(w));
    }
  });

  it("uses the same sizes as the layout and tells the model", () => {
    expect(RANGE_WIDTHS).toEqual(LAYOUT_RANGE);
    expect(FRIDGE_WIDTHS).toEqual(LAYOUT_FRIDGE);
    expect(READ_PROMPT).toMatch(/rangeWidth \(24, 30, 36 or 48/);
    expect(READ_PROMPT).toMatch(/fridgeWidth \(24, 30, 36, 42 or 48/);
  });
});

describe("cabinet codes the parser does not know", () => {
  const odd = ["B#24", "W#3036", "W#2484", "U#18", "P/24", "T_24_90", "VAN#30", "ZZ12", "QQ"];

  it("are read by their first letter with low confidence, not as other", () => {
    for (const c of odd) expect(parseCabinetCode(c)).toBeNull();
    const cabs = normCabinets(odd);
    const by = (code: string) => cabs.find((c) => c.code === code);
    expect(by("B#24")).toMatchObject({ kind: "base", width: 24, label: "Base cabinet, 24 in", confidence: 0.4 });
    expect(by("W#3036")).toMatchObject({ kind: "wall", width: 30, height: 36 });
    expect(by("W#2484")).toMatchObject({ kind: "tall", width: 24, height: 84 });
    expect(by("U#18")).toMatchObject({ kind: "tall", width: 18 });
    expect(by("P/24")).toMatchObject({ kind: "tall", width: 24 });
    expect(by("T_24_90")).toMatchObject({ kind: "tall", width: 24 });
    expect(by("VAN#30")).toMatchObject({ kind: "vanity", width: 30, label: "Vanity, 30 in" });
    expect(by("ZZ12")).toMatchObject({ kind: "other", width: 12 });
    expect(by("QQ")).toBeUndefined();
  });

  it("uses codes.ts first: its own first-letter reading of an unknown code stands", () => {
    expect(normCabinets(["BZQ24"])[0]).toMatchObject({ kind: "base", width: 24, confidence: 0.4 });
    expect(normCabinets(["DB30"])[0].confidence).toBeUndefined();
  });

  it("keeps the model's own kind, and stays the same when normalized again", () => {
    expect(guessKind("ZQ30", "base")).toEqual({ kind: "base", name: "Cabinet" });
    expect(guessKind("B#30", "other")).toEqual({ kind: "base", name: "Base cabinet" });
    const once = normCabinets(["B#24", "B#24", { code: "ZQ30", kind: "wall", width: 30, height: 30 }]);
    expect(once.find((c) => c.code === "B#24")!.qty).toBe(2);
    expect(once.find((c) => c.code === "ZQ30")).toMatchObject({ kind: "wall", width: 30, height: 30 });
    expect(normCabinets(once)).toEqual(once);
  });

  it("reads VF (vanity filler) codes as filler strips, not vanities", () => {
    // codes.ts reads VF6 as a 6 in vanity and VF3 not at all; normalize reads them as F codes.
    const cabs = normCabinets(["VF6", "VF3", "(2) VF3-1/2", "VF330", { code: "VF 1.5", kind: "vanity" }, "V30", "VSB36", "VF30"]);
    const by = (code: string) => cabs.find((c) => c.code === code);
    expect(by("VF6")).toMatchObject({ kind: "filler", width: 6, qty: 1, label: "Filler strip, 6 in" });
    expect(by("VF6")!.confidence).toBeUndefined();
    expect(by("VF3")).toMatchObject({ kind: "filler", width: 3 });
    expect(by("VF3-1/2")).toMatchObject({ kind: "filler", width: 3.5, qty: 2 });
    expect(by("VF330")).toMatchObject({ kind: "filler", width: 3, height: 30 });
    expect(by("VF1.5")).toMatchObject({ kind: "filler", width: 1.5 });
    expect(by("V30")).toMatchObject({ kind: "vanity", width: 30 });
    expect(by("VSB36")).toMatchObject({ kind: "vanity", width: 36 });
    // Wider than any filler: left to codes.ts.
    expect(by("VF30")!.kind).not.toBe("filler");
    expect(cabs.filter((c) => c.kind === "vanity").map((c) => c.code)).not.toContain("VF6");
    expect(normCabinets(cabs)).toEqual(cabs);
    expect(vanityFiller("VFD30")).toBeNull();
    expect(vanityFiller("VF")).toBeNull();
  });

  it("counts toward the code cross-check as cabinets", () => {
    const a = normArea(
      { kind: "kitchen", name: "Kitchen", kitchen: { shape: "one-wall", walls: [120], appliances: { ...APPL, fridge: false, range: false, dishwasher: false }, cabinets: ["B#30", "B#30", "B#30", "B#30"] }, sources: src(0), confidence: 0.9 },
      new Set([0]),
    )!;
    expect(codeRatio(a.kitchen!)).toBe(1);
  });
});
