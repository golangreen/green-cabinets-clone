// What the plan reader answers about "what stands where", turned into a drawn kitchen: every side of
// the page, lists read the other way round, corners, things that do not add up, and nothing made up.
import { describe, expect, it } from "vitest";
import { layoutArea } from "@plans/layout.ts";
import { cleanDrawn, drawnFromLayout, usesDrawn, withDrawn } from "@plans/drawn.ts";
import type { DrawnFloor, DrawnKitchen, KitchenSpec } from "@plans/types.ts";
import { SAYS } from "../../../../supabase/functions/plan-read/arrange.ts";
import { CHECKS, finalizeAreas, mergeAreas, normArea, normRead } from "../../../../supabase/functions/plan-read/normalize.ts";
import { KIND_ITEMS, READ_PROMPT } from "../../../../supabase/functions/plan-read/prompts.ts";
import { asRead, type AsReadOptions } from "./fixtures/asRead";
import { kitchenArea, someKitchen } from "./fixtures/kitchenSpecs";

const APPLIANCES = { sink: true, dishwasher: true, range: true, fridge: true, hood: true };
const base = { uppers: true, upperHeight: 36, ceiling: 96, tallUnits: 0, island: null, peninsula: null, appliances: APPLIANCES, cabinets: [] };

/** One kitchen item through the normalizer, as the function does it. */
function read(item: Record<string, unknown>) {
  const a = normArea({ kind: "kitchen", name: "Kitchen", sources: [{ page: 0, box: [100, 100, 400, 500] }], basis: "printed", confidence: 0.95, kitchen: { ...base, ...item } }, new Set([0]))!;
  return { k: a.kitchen!, check: a.check || "", confidence: a.confidence!, area: a };
}
const words = (list: DrawnFloor[] | undefined) => (list || []).map((f) => `${f.kind} ${f.width}`).join(", ");
const wall = (back: string, floor: string[], extra: Record<string, unknown> = {}) => ({ wall: `${back} wall`, back, length: 0, floorFrom: "plan", floor, upperFrom: "plan", upper: [], ...extra });

describe("a plan turned to any side of the page is the same kitchen", () => {
  /** Our own plans as plans someone else drew, with listed wall cabinets on some. */
  function drawnKitchen(n: number): KitchenSpec | undefined {
    const k = someKitchen(n);
    const layout = layoutArea(kitchenArea(k));
    if (layout.leftOut?.length) return undefined;
    const { window: _w, stops: _s, across: _a, cabinets: _c, ...plain } = k;
    const drawn = drawnFromLayout(layout, k, { uppers: n % 2 === 0 });
    const kit = withDrawn({ ...plain, walls: drawn.walls.map((w) => Math.round(w.floor.reduce((t, f) => t + f.width, 0) * 100) / 100) }, drawn);
    // one size on the plan: what the pieces add up to
    const len = (l?: DrawnFloor[]) => Math.round((l || []).reduce((t, f) => t + f.width, 0) * 100) / 100;
    if (kit.island && drawn.island?.length) kit.island = { ...kit.island, length: len(drawn.island) };
    if (kit.peninsula && drawn.peninsula?.length) kit.peninsula = { ...kit.peninsula, length: len(drawn.peninsula) };
    return kit;
  }
  const kitchens = Array.from({ length: 240 }, (_, n) => [n, drawnKitchen(n)] as const).filter((x): x is [number, KitchenSpec] => !!x[1]);

  /** Where every wall cabinet and hood hangs, in inches from the left end. */
  const hung = (d: DrawnKitchen) =>
    d.walls.map((w) => {
      let x = 0;
      return (w.upper || []).flatMap((u) => {
        x += u.width;
        return u.kind === "open" ? [] : [`${u.kind} ${u.width}@${Math.round((x - u.width) * 10) / 10}`];
      });
    });

  const same = (k: KitchenSpec, opts: AsReadOptions, n: number) => {
    const got = read(asRead(k, opts)).k;
    const want = cleanDrawn(k.drawn, k)!;
    const label = `${n} ${JSON.stringify(opts)}`;
    expect(got.shape, label).toBe(k.shape);
    expect(got.walls.map((w) => Math.round(w * 8)), label).toEqual(k.walls.map((w) => Math.round(w * 8)));
    expect(got.drawn!.walls.map((w) => w.floor), label).toEqual(want.walls.map((w) => w.floor));
    expect(hung(got.drawn!), label).toEqual(hung(want));
    expect(got.drawn!.island, label).toEqual(want.island);
    expect(got.drawn!.peninsula, label).toEqual(want.peninsula);
    expect(got.drawn!.peninsulaEnd, label).toBe(want.peninsulaEnd);
  };

  it("has enough kitchens of every shape", () => {
    expect(kitchens.length).toBeGreaterThan(120);
    for (const shape of ["one-wall", "L", "U", "galley"]) expect(kitchens.filter(([, k]) => k.shape === shape).length).toBeGreaterThan(10);
    expect(kitchens.filter(([, k]) => k.peninsula).length).toBeGreaterThan(3);
  });

  it("reads the floor the same from the plan, on all four sides of the page", () => {
    for (const [n, k] of kitchens) for (const turn of [0, 1, 2, 3]) same(k, { turn }, n);
  });

  it("reads it the same when walls come from elevations, or in another order", () => {
    for (const [n, k] of kitchens) {
      same(k, { turn: n % 4, elevation: [n % k.walls.length] }, n);
      same(k, { turn: (n + 2) % 4, uppersFromElevation: true }, n);
      if (k.walls.length > 1 && !k.peninsula && k.shape !== "galley") same(k, { turn: n % 4, order: k.walls.map((_, i) => i).reverse() }, n);
    }
  });

  it("works out which wall is which from the corners when there is no plan view", () => {
    for (const [n, k] of kitchens) if ((k.shape === "L" || k.shape === "U") && !k.peninsula) same(k, { noPlan: true, order: k.walls.map((_, i) => i).reverse() }, n);
  });
});

describe("lists read the other way round", () => {
  const top = ["corner 24", "base 18 B18", "range 30", "drawers 30 DB30", "fridge 36"];

  it("turns a left wall listed from the corner instead of top to bottom", () => {
    // the cabinets on the left side of the page end at the top, where they meet the top wall
    const right = read({ shape: "L", sides: [wall("top", top), wall("left", ["corner 42 BBC42", "sink 36 SB36", "dishwasher 24 DW"])] });
    const wrong = read({ shape: "L", sides: [wall("top", top), wall("left", ["dishwasher 24 DW", "sink 36 SB36", "corner 42 BBC42"])] });
    expect(words(right.k.drawn!.walls[1].floor)).toBe("dishwasher 24, sink 36, corner 42");
    expect(wrong.k.drawn).toEqual(right.k.drawn);
  });

  it("turns wall cabinets read from an elevation when the hood says so", () => {
    const floor = ["fridge 36", "base 24", "range 30", "base 54"];
    const want = ["open 60", "hood 30", "wall 27", "wall 27"];
    const k = read({ shape: "one-wall", sides: [wall("top", floor, { length: 144, upper: [...want].reverse() })] }).k;
    expect(k.drawn!.walls[0].upper!.map((u) => `${u.kind} ${u.width}`)).toEqual(want);
  });

  it("hangs the hood over the stove when the list starts late", () => {
    const k = read({ shape: "one-wall", sides: [wall("top", ["fridge 36", "base 24", "range 30", "base 30"], { length: 120, upper: ["hood 30", "wall 30"] })] }).k;
    expect(k.drawn!.walls[0].upper!.map((u) => `${u.kind} ${u.width}`)).toEqual(["open 60", "hood 30", "wall 30"]);
  });

  it("asks when two elevations both start in the corner", () => {
    const e = (floor: string[]) => ({ ...wall("none", floor), floorFrom: "elevation" });
    const r = read({ shape: "L", sides: [e(["corner 24", "sink 36", "base 30"]), e(["corner 24", "range 30", "base 24"])] });
    expect(r.check).toContain(SAYS.mirror);
    expect(r.confidence).toBeLessThan(0.7);
  });
});

describe("corners are counted once, on both walls", () => {
  it("adds the corner the other wall takes when the list leaves it out", () => {
    const k = read({ shape: "L", sides: [wall("top", ["base 42 BBC42", "range 30", "base 30"], { length: 102 }), wall("left", ["fridge 36", "sink 36"], { length: 96 })] }).k;
    expect(words(k.drawn!.walls[0].floor)).toBe("corner 42, range 30, base 30");
    expect(k.walls).toEqual([102, 96]);
    expect(words(k.drawn!.walls[1].floor)).toBe("sink 36, fridge 36, corner 24");
  });

  it("gives a lazy susan the same room on the other wall", () => {
    const k = read({ shape: "L", sides: [wall("top", ["corner 36 LS36", "range 30", "base 30"]), wall("left", ["sink 36", "dishwasher 24"], { length: 96 })] }).k;
    expect(words(k.drawn!.walls[1].floor)).toBe("dishwasher 24, sink 36, corner 36");
  });

  it("counts the corner when the plan measures to the face of the other cabinets", () => {
    const r = read({ shape: "L", sides: [wall("top", ["corner 24", "range 30", "base 30"], { length: 60 }), wall("left", ["corner 24", "sink 36", "fridge 36"], { length: 96 })] });
    expect(r.k.walls).toEqual([84, 96]);
    expect(r.check).not.toContain("than the wall");
  });

  it("says when two cabinets want one corner", () => {
    const r = read({ shape: "L", sides: [wall("top", ["corner 42 BBC42", "range 30", "base 30"]), wall("left", ["corner 42 BBC42", "sink 36", "fridge 36"])] });
    expect(r.check).toContain(SAYS.corner);
  });
});

describe("what cannot be read is said, never made up", () => {
  const good = ["base 30 B30", "sink 36 SB36", "dishwasher 24", "range 30", "fridge 36"];

  it("keeps the pieces and asks when they do not add up to the wall", () => {
    const r = read({ shape: "one-wall", sides: [wall("top", good, { length: 168 })] });
    expect(words(r.k.drawn!.walls[0].floor)).toBe("base 30, sink 36, dishwasher 24, range 30, fridge 36");
    expect(r.k.walls).toEqual([168]);
    expect(r.check).toContain("12 in shorter than the wall");
    expect(r.confidence).toBeLessThan(0.7);
  });

  it("is quiet when everything adds up", () => {
    const r = read({ shape: "one-wall", sides: [wall("top", good, { length: 156 })] });
    expect(r.check).toBe("");
    expect(r.confidence).toBe(0.95);
  });

  it("takes the wall's length from the pieces when none is printed", () => {
    expect(read({ shape: "one-wall", walls: [0], sides: [wall("top", good)] }).k.walls).toEqual([156]);
  });

  it("works out one missing width from the wall, and asks about more", () => {
    const one = read({ shape: "one-wall", sides: [wall("top", ["base B30", "sink 36", "base", "range 30"], { length: 120 })] });
    expect(words(one.k.drawn!.walls[0].floor)).toBe("base 30, sink 36, base 24, range 30");
    expect(one.check).not.toContain("wide");
    const two = read({ shape: "one-wall", sides: [wall("top", ["tall", "sink 36", "base", "range 30"], { length: 120 })] });
    expect(two.check).toContain(SAYS.width("tall pantry"));
  });

  it("puts plain cabinets on a wall it cannot read, and says so", () => {
    const r = read({ shape: "galley", sides: [wall("top", good), wall("bottom", [], { wall: "pantry wall", length: 120 })] });
    expect(r.k.drawn!.walls[1].floor.every((f) => f.kind === "base")).toBe(true);
    expect(r.k.drawn!.walls[1].floor.reduce((t, f) => t + f.width, 0)).toBe(120);
    expect(r.check).toContain(SAYS.wall("pantry wall"));
  });

  it("plans the kitchen itself when nothing can be read, and says so", () => {
    const r = read({ shape: "L", walls: [150, 96], sides: [] });
    expect(r.k.drawn).toBeUndefined();
    expect(r.k.walls).toEqual([150, 96]);
    expect(r.check).toContain(SAYS.unread);
  });

  it("asks about an appliance the plan has and no list shows", () => {
    const r = read({ shape: "one-wall", sides: [wall("top", ["base 30", "range 30", "fridge 36"])] });
    expect(r.check).toContain("where the sink and dishwasher stand");
    expect(r.k.appliances).toMatchObject({ sink: false, dishwasher: false, range: true, fridge: true });
  });

  it("names printed cabinets that no list shows", () => {
    const r = read({ shape: "one-wall", sides: [wall("top", good)], cabinets: ["B30", "SB36", "DB24", "B30"] });
    expect(r.check).toContain("DB24");
    expect(r.check).toContain("B30");
    expect(r.check).not.toContain("SB36");
  });

  it("leaves an answer without these lists exactly as before", () => {
    const r = read({ shape: "L", walls: [150, 96] });
    expect(r.k.drawn).toBeUndefined();
    expect(r.check).toBe("");
    expect(r.confidence).toBe(0.95);
  });
});

describe("pieces in the reader's words", () => {
  const one = (text: unknown) => {
    const k = read({ shape: "one-wall", sides: [wall("top", ["sink 36", text as string, "base 30"])] }).k;
    return k.drawn!.walls[0].floor[1];
  };
  it("understands kinds, printed widths and codes", () => {
    expect(one("base 18 B18")).toEqual({ kind: "base", width: 18, code: "B18" });
    expect(one('drawers 27 1/2" DB27.5')).toEqual({ kind: "drawers", width: 27.5, code: "DB27.5" });
    // a label with no number in it says nothing new
    expect(one("dishwasher 18 D/W")).toEqual({ kind: "dishwasher", width: 18 });
    expect(one("fridge 30 REF.")).toEqual({ kind: "fridge", width: 30 });
    expect(one("fridge 36 REF36")).toEqual({ kind: "fridge", width: 36, code: "REF36" });
    expect(one("range 36\" RANGE")).toMatchObject({ kind: "range", width: 36 });
    expect(one("refrigerator 3'-0\"")).toEqual({ kind: "fridge", width: 36 });
    expect(one("tall 30 TP301294 12 deep")).toEqual({ kind: "tall", width: 30, code: "TP301294", depth: 12 });
    expect(one("oven 30 OV3084")).toMatchObject({ kind: "oven", width: 30 });
    expect(one("filler 3 F3")).toEqual({ kind: "filler", width: 3, code: "F3" });
    expect(one("open 32")).toEqual({ kind: "open", width: 32 });
  });
  it("believes the printed code over a general word", () => {
    expect(one("base 30 DB30").kind).toBe("drawers");
    expect(one("base 33 SB33").kind).toBe("sink");
    expect(one("base 30 TP302496").kind).toBe("tall");
    expect(one("base 3 F3").kind).toBe("filler");
  });
  it("takes a list of objects too", () => {
    expect(one({ kind: "drawers", width: 30, code: "DB30" })).toEqual({ kind: "drawers", width: 30, code: "DB30" });
  });
  it("makes cabinets of one long box of tall or wall cabinets too, never of a printed code", () => {
    const k = read({ shape: "one-wall", sides: [wall("top", ["tall 54", "sink 36", "base 60 B60", "fridge 30"], { upper: ["open 54", "wall 96 42 high", "wall 30 18 high"] })] }).k;
    expect(words(k.drawn!.walls[0].floor)).toBe("tall 27, tall 27, sink 36, base 60, fridge 30");
    expect(k.drawn!.walls[0].upper!.map((u) => `${u.kind} ${u.width}`)).toEqual(["open 54", "wall 33", "wall 33", "wall 30", "wall 30"]);
  });

  it("makes cabinets of a long stretch of counter with no lines in it", () => {
    const k = read({ shape: "one-wall", sides: [wall("top", ["sink 36", "base 70"])] }).k;
    expect(k.drawn!.walls[0].floor.slice(1).every((f) => f.kind === "base" && f.width <= 36)).toBe(true);
    expect(k.walls).toEqual([106]);
  });
  it("finds the window over the sink and the height of the wall cabinets", () => {
    const k = read({ shape: "one-wall", sides: [wall("top", ["base 30", "sink 36", "base 30", "fridge 36"], { upper: ["wall 30 W3042", "window 36", "wall 30 W3042", "wall 36 W361824"] })] }).k;
    expect(k.window).toEqual({ wall: 0, width: 36 });
    expect(k.upperHeight).toBe(42);
    expect(k.drawn!.walls[0].upper).toEqual([
      { kind: "wall", width: 30, code: "W3042" },
      { kind: "open", width: 36 },
      { kind: "wall", width: 30, code: "W3042" },
      { kind: "wall", width: 36, height: 18, code: "W361824" },
    ]);
  });
  it("hangs nothing where the drawing shows nothing", () => {
    const k = read({ shape: "one-wall", sides: [wall("top", ["sink 36", "range 30"], { upper: ["none"] })] }).k;
    expect(k.drawn!.walls[0].upper).toEqual([]);
    expect(k.uppers).toBe(false);
  });
});

describe("peninsulas and islands", () => {
  it("keeps a peninsula at the left end of its wall, and never counts it as a wall too", () => {
    // on the page: cabinets along the bottom, a counter leg going up at the right end
    const leg = ["sink 36", "dishwasher 24"];
    const item = {
      shape: "one-wall",
      sides: [wall("bottom", ["fridge 36", "base 24", "range 30", "base 18", "corner 24"]), { ...wall("right", leg), wall: "peninsula" }],
      peninsula: { length: 60, depth: 36, seats: true, wall: "bottom wall", end: "last", floor: leg },
    };
    const k = read(item).k;
    expect(k.shape).toBe("one-wall");
    // you look down the page: what is right on the page is on your left
    expect(k.drawn!.peninsulaEnd).toBe("left");
    expect(words(k.drawn!.walls[0].floor)).toBe("corner 24, base 18, range 30, base 24, fridge 36");
    expect(words(k.drawn!.peninsula)).toBe("sink 36, dishwasher 24");
  });

  it("puts the wall with the peninsula first in an L, whichever it is", () => {
    const k = read({
      shape: "L",
      sides: [wall("top", ["corner 24", "range 30", "fridge 36"]), wall("left", ["corner 42 BBC42", "base 24", "base 24"])],
      peninsula: { length: 60, depth: 36, seats: true, wall: "left wall", end: "last", floor: ["sink 36", "dishwasher 24"] },
    }).k;
    expect(words(k.drawn!.walls[0].floor)).toBe("base 24, base 24, corner 42");
    expect(k.drawn!.peninsulaEnd).toBe("left");
    expect(layoutArea(kitchenArea(k)).runs.map((r) => r.pieces.length > 0)).toEqual([true, true, true]);
  });

  it("turns an island whose doors face up the page", () => {
    const k = read({ shape: "one-wall", sides: [wall("top", ["range 30", "fridge 36"])], island: { length: 96, depth: 40, seats: true, back: "bottom", floor: ["sink 36", "dishwasher 24", "base 36"] } }).k;
    expect(words(k.drawn!.island)).toBe("base 36, dishwasher 24, sink 36");
    expect(k.island!.length).toBe(96);
  });
});

describe("through the function and the browser", () => {
  const answer = (items: Record<string, unknown>[], kinds = ["cabinet-plan", "elevation"]) => ({
    pages: kinds.map((kind, index) => ({ index, kind, millwork: true })),
    projectType: "home",
    kitchens: items.map((i) => ({ name: "Kitchen", sources: [{ page: 0, box: [100, 100, 400, 500] }], measure: "", basis: "printed", count: 1, confidence: 0.9, ...base, ...i })),
  });
  const item = { shape: "L", sides: [wall("top", ["corner 42 BBC42", "range 30", "base 30 B30", "fridge 36"]), wall("left", ["corner 24", "sink 36 SB36", "dishwasher 24", "base 18"])] };

  it("is the same after the browser reads the function's answer again", () => {
    const first = normRead(answer([item]), [0, 1], "m");
    const again = normRead(JSON.parse(JSON.stringify(first)), [0, 1], "m");
    expect(first.areas[0].kitchen!.drawn).toBeTruthy();
    expect(again.areas).toEqual(first.areas);
  });

  it("does not ask about codes against wall lengths when the pieces are known", () => {
    const r = normRead(answer([{ ...item, cabinets: ["BBC42", "B30", "SB36"] }]), [0, 1], "m");
    expect(r.areas[0].check ?? "").not.toContain("do not add up");
  });

  it("keeps the plan's arrangement when an elevation shows the kitchen again, and takes its wall cabinets", () => {
    const plan = normRead(answer([item]), [0, 1], "m").areas[0];
    const ups = ["open 12", "wall 30 W3036", "hood 30", "wall 30 W3036", "wall 36 W361824"];
    const again = normRead(answer([{ ...item, sides: [{ ...item.sides[0], upper: ups }, item.sides[1]], sources: [{ page: 1, box: [100, 100, 400, 500] }] }]), [0, 1], "m").areas[0];
    const [one] = mergeAreas([[plan], [again]], [
      { index: 0, kind: "cabinet-plan", millwork: true },
      { index: 1, kind: "elevation", millwork: true },
    ]);
    expect(one.kitchen!.drawn!.walls.map((w) => w.floor)).toEqual(plan.kitchen!.drawn!.walls.map((w) => w.floor));
    expect(one.kitchen!.drawn!.walls[0].upper?.length).toBe(5);
    expect(usesDrawn(one.kitchen)).toBe(true);
  });

  it("takes the arrangement from the other read when the first has none", () => {
    const plain = normRead(answer([{ shape: "L", walls: [138, 102] }]), [0, 1], "m").areas[0];
    const full = normRead(answer([item]), [0, 1], "m").areas[0];
    const [one] = mergeAreas([[plain], [full]], [{ index: 0, kind: "cabinet-plan", millwork: true }]);
    expect(one.kitchen!.drawn).toEqual(full.kitchen!.drawn);
    expect(one.kitchen!.walls).toEqual(full.kitchen!.walls);
  });
});

describe("a plan that does not draw wall cabinets", () => {
  // a floor plan with every floor piece and nothing above them, as most floor plans are
  const floorPlan = {
    shape: "L",
    uppers: false,
    appliances: { ...APPLIANCES, hood: false },
    island: { length: 72, depth: 40, seats: false, back: "bottom", floor: ["base 36 B36", "base 36 B36"] },
    sides: [wall("top", ["corner 36 LS36", "dishwasher 24 DW", "sink 36 SB36", "drawers 18 3DB18", "range 30 RANGE 30"], { length: 144 }), wall("left", ["corner 36 LS36", "base 24 B24", "base 24 B24", "fridge 36 REF 36"], { length: 120 })],
  };
  const answer = (item: Record<string, unknown>, page = 0) =>
    normRead({ pages: [{ index: 0, kind: "floor-plan", millwork: true }, { index: 1, kind: "elevation", millwork: true }], projectType: "home", kitchens: [{ name: "Kitchen", sources: [{ page, box: [100, 100, 400, 500] }], measure: "", basis: "printed", count: 1, confidence: 0.95, ...base, ...item }] }, [0, 1], "m").areas[0];
  const withUpper = (i: number, upper: string[], upperFrom = "plan") => ({ ...floorPlan, sides: floorPlan.sides.map((x, at) => (at === i ? { ...x, upper, upperFrom } : x)) });

  it("follows the plan and says so, without doubting the sizes", () => {
    const a = answer(floorPlan);
    expect(a.kitchen!.uppers).toBe(false);
    expect(a.check).toBe(CHECKS.noUppers);
    expect(CHECKS.noUppers).toBe("Please check the wall cabinets. Your plan does not show any. If you want them, tap Check sizes and turn them on.");
    expect(a.confidence).toBe(0.95);
    expect(layoutArea(a).runs.flatMap((r) => r.pieces).some((p) => p.kind === "wall")).toBe(false);
  });
  it("says it once, also after the browser reads the answer again", () => {
    const first = normRead({ pages: [{ index: 0, kind: "floor-plan", millwork: true }], areas: [answer(floorPlan)] }, [0], "m").areas;
    expect(first[0].check).toBe(CHECKS.noUppers);
    expect(finalizeAreas(first)[0].check).toBe(CHECKS.noUppers);
  });
  it("turning them on hangs them over the base cabinets", () => {
    const a = answer(floorPlan);
    const on = layoutArea({ ...a, kitchen: { ...a.kitchen!, uppers: true } });
    expect(on.drawn).toBe(true);
    expect(on.runs.flatMap((r) => r.pieces).some((p) => p.kind === "wall")).toBe(true);
  });
  it("says nothing when the plan says there are none", () => {
    expect(answer(withUpper(0, ["none"])).check).toBeUndefined();
    // the front view of that wall: a window and a hood, and bare wall between them
    expect(answer(withUpper(0, ["open 60", "window 36", "open 18", "hood 30"], "elevation")).check).toBeUndefined();
  });
  it("says nothing when the plan shows them", () => {
    expect(answer(withUpper(0, ["open 12", "wall 24 W2430", "wall 24 W2430"])).check).toBeUndefined();
  });
  it("a window or a hood on the floor plan does not mean there are none", () => {
    const a = answer(withUpper(0, ["open 60", "window 36", "open 18", "hood 30"]));
    expect(a.check).toBe(CHECKS.noUppers);
    expect(a.kitchen!.window).toEqual({ wall: a.kitchen!.drawn!.walls.findIndex((w) => w.floor.some((f) => f.kind === "sink")), width: 36 });
    expect(a.kitchen!.appliances.hood).toBe(true);
    expect(a.kitchen!.uppers).toBe(false);
    const on = layoutArea({ ...a, kitchen: { ...a.kitchen!, uppers: true } });
    expect(on.runs.flatMap((r) => r.pieces).some((p) => p.kind === "wall")).toBe(true);
  });
  it("takes the sentence back when another page shows them", () => {
    const seen = answer({ ...withUpper(0, ["open 12", "wall 24 W2430", "wall 24 W2430"], "elevation"), uppers: true }, 1);
    const pages = [{ index: 0, kind: "floor-plan" as const, millwork: true }, { index: 1, kind: "elevation" as const, millwork: true }];
    const [one] = finalizeAreas(mergeAreas([[answer(floorPlan)], [seen]], pages), pages);
    expect(one.kitchen!.uppers).toBe(true);
    expect(one.check).toBeUndefined();
  });
  it("names wall cabinets that are only in the plan's list", () => {
    const a = answer({ ...floorPlan, cabinets: ["W2430 x 2"] });
    expect(a.check).toBe(SAYS.codes(["W2430"]));
  });
  it("never pushes out what could not be read", () => {
    const a = answer({ ...floorPlan, check: `${"We could not read the small print beside the sink wall. ".repeat(4).trim()}` });
    expect(a.check).toContain("We could not read the small print");
    expect(a.check!.length).toBeLessThanOrEqual(240);
  });
  it("leaves other rooms and kitchens with wall cabinets alone", () => {
    expect(answer({ ...floorPlan, uppers: true }).check).toBeUndefined();
  });
});

describe("the prompt and the answer's shape", () => {
  it("asks for every field the arrangement needs", () => {
    const k = KIND_ITEMS.kitchen.schema as unknown as { properties: Record<string, { items: { properties: Record<string, unknown>; required: string[] } }>; required: string[] };
    expect(k.required).toContain("sides");
    for (const f of ["wall", "back", "length", "floorFrom", "floor", "upperFrom", "upper"]) expect(k.properties.sides.items.properties).toHaveProperty(f);
    for (const w of ["sides", "back", "floorFrom", "upperFrom", "corner 24", "BBC42", "first", "last"]) expect(READ_PROMPT).toContain(w);
  });
  it("has no long dashes in what a customer reads", () => {
    const all = [...Object.values(CHECKS), SAYS.unread, SAYS.mirror, SAYS.corner, SAYS.extra, SAYS.wall("x"), SAYS.sum("x", 2), SAYS.sum("x", -2), SAYS.width("x"), SAYS.missing(["a", "b"]), SAYS.codes(["A"])].join(" ");
    expect(all).not.toMatch(/[\u2013\u2014]/);
  });
});
