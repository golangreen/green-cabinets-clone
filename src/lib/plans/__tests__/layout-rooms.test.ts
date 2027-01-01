// Every room a customer can describe, laid out the way a good shop would build it.
// The small New York kitchens, side walls, windows, vanities, desks, and the promise that
// nothing that was asked for disappears from a room that shows a price.
import { describe, expect, it } from "vitest";
import { builtinHeight, defaultKitchen, deskLegs, islandAdvice, layoutArea, planPoint } from "@plans/layout.ts";
import { HAND_REASONS, handPricedReason } from "@plans/sell.ts";
import { takeoff } from "@plans/takeoff.ts";
import type { Area, AreaLayout, BuiltinSpec, KitchenSpec, Piece, ProjectSpec, Run, VanitySpec } from "@plans/types.ts";

const APPL = defaultKitchen().appliances;
type Over = Partial<Omit<KitchenSpec, "appliances">> & { appliances?: Partial<KitchenSpec["appliances"]> };
const kitchen = (over: Over = {}): Area => ({ id: "k", kind: "kitchen", name: "Kitchen", kitchen: { ...defaultKitchen(), ...over, appliances: { ...APPL, ...over.appliances } } });
const lay = (over: Over = {}) => layoutArea(kitchen(over));
const spec = (area: Area): ProjectSpec => ({ version: 1, areas: [area], materials: { door: "slab", finish: "tafisa-white--", counter: "raphael-calacatta-statuario", hardware: "brass" } });
const hand = (area: Area, l = layoutArea(area)) => handPricedReason(spec(area), [], 10000, [l]);
const pieces = (l: AreaLayout) => l.runs.flatMap((r) => r.pieces);
const has = (l: AreaLayout, kind: Piece["kind"]) => pieces(l).some((p) => p.kind === kind);
const check = (l: AreaLayout, id: string) => l.checks.find((c) => c.id === id);
const floor = (run: Run) => run.pieces.filter((p) => p.elevation < 1).sort((a, b) => a.x - b.x);
const uppers = (run: Run) => run.pieces.filter((p) => p.elevation >= 30).sort((a, b) => a.x - b.x);
const at = (l: AreaLayout, kind: Piece["kind"]) => l.runs.flatMap((run) => run.pieces.filter((p) => p.kind === kind).map((p) => ({ run, p })))[0];
const CABINETS = ["base", "drawer-base", "sink-base", "corner-base", "wall", "corner-wall", "tall"];

/** The corner square a run stops at (24 in), at each end: no piece stands there, the counter runs over it. */
function floorCovers(l: AreaLayout, run: Run, tag: string) {
  const f = floor(run);
  const cornerAt = (s: number) => l.runs.some((o) => {
    if (o === run || o.island) return false;
    const [x, y] = planPoint(run, s, 12);
    return [0, o.length].some((t) => Math.hypot(planPoint(o, t, 12)[0] - x, planPoint(o, t, 12)[1] - y) < 24.01);
  });
  let x = 0;
  f.forEach((p, i) => {
    const gap = p.x - x;
    if (i === 0 && gap > 1) expect(gap === 24 && cornerAt(0), `${tag} ${run.id} starts at ${p.x}`).toBe(true);
    else expect(Math.abs(gap), `${tag} ${run.id} ${p.label}@${p.x} after ${x}`).toBeLessThan(0.5);
    x = p.x + p.width;
  });
  const rest = run.length - x;
  if (rest > 1) expect(Math.abs(rest - 24) < 0.01 && cornerAt(run.length), `${tag} ${run.id} ends at ${x} of ${run.length}`).toBe(true);
  else expect(Math.abs(rest), `${tag} ${run.id} end`).toBeLessThan(0.5);
}

// every shape from 5 to 20 ft, with a 36, 30 and 24 in fridge
const feet = Array.from({ length: 16 }, (_, i) => (i + 5) * 12);
const rooms: Array<[string, Area]> = [];
for (const fridgeWidth of [36, 30, 24])
  for (const a of feet) {
    const add = (shape: KitchenSpec["shape"], walls: number[]) => rooms.push([`${shape} ${walls.map((w) => w / 12).join("x")} ft, ${fridgeWidth} in fridge`, kitchen({ shape, walls, appliances: { fridgeWidth } })]);
    add("one-wall", [a]);
    for (const b of feet) {
      add("L", [a, b]);
      add("galley", [a, b]);
      add("U", [a, b, a]);
    }
  }
const laid = rooms.map(([name, area]) => ({ name, area, l: layoutArea(area) }));

describe("every kitchen from 5 to 20 ft", () => {
  it(`${rooms.length} rooms: no sink, stove or fridge is missing where a price shows, and anything missing is named`, () => {
    const lost: string[] = [];
    for (const { name, area, l } of laid) {
      const miss = ([["sink", "sink-base"], ["range", "range"], ["fridge", "fridge"], ["dishwasher", "dishwasher"]] as const).filter(([, kind]) => !has(l, kind)).map(([id]) => id);
      if (miss.some((m) => m !== "dishwasher") && !hand(area, l)) lost.push(`${name}: no ${miss.join(", ")}`);
      expect(l.leftOut || [], name).toEqual(["sink", "dishwasher", "range", "fridge"].filter((m) => (miss as string[]).includes(m)));
      if (miss.length) expect(l.checks.map((c) => c.text).join(" "), name).not.toMatch(/Room for everything/);
    }
    expect(lost).toEqual([]);
  });

  it("only kitchens with 6 ft legs or less lose the sink, stove or fridge", () => {
    for (const { name, area, l } of laid) if (l.leftOut?.some((x) => x !== "dishwasher")) expect(Math.min(...area.kitchen!.walls), name).toBeLessThanOrEqual(72);
    expect(laid.filter(({ l }) => l.leftOut).length / laid.length).toBeLessThan(0.03);
  });

  it("every cabinet is a size we build", () => {
    for (const { name, l } of laid)
      for (const p of pieces(l)) {
        if (!CABINETS.includes(p.kind)) continue;
        if (p.width < 9 || p.width > 45 || p.width % 3) throw new Error(`${name}: ${p.label} is ${p.width} in`);
      }
  });

  it("every floor dimension chain adds up to the wall", () => {
    for (const { name, l } of laid) for (const run of l.runs) floorCovers(l, run, name);
  });

  it("nothing stands on top of anything else", () => {
    for (const { name, l } of laid)
      for (const run of l.runs)
        for (const row of [floor(run), uppers(run)])
          row.forEach((p, i) => {
            if (i && p.x < row[i - 1].x + row[i - 1].width - 0.01) throw new Error(`${name}: ${run.id} ${row[i - 1].label} and ${p.label} overlap`);
          });
  });

  it("wall cabinet joints mostly stand over the joints below", () => {
    let joints = 0;
    let over = 0;
    for (const { l } of laid)
      for (const run of l.runs) {
        const below = floor(run).flatMap((p) => [p.x, p.x + p.width]);
        for (const p of uppers(run).filter((q) => q.kind === "wall" && q.x > 1)) {
          joints++;
          if (below.some((v) => Math.abs(v - p.x) <= 1.51)) over++;
        }
      }
    expect(over / joints).toBeGreaterThan(0.7);
  });
});

describe("small New York kitchens", () => {
  it("L 8 x 6, L 8 x 7 and U 6 x 8 x 6 keep the sink, dishwasher, stove and fridge", () => {
    for (const [shape, walls] of [["L", [96, 72]], ["L", [96, 84]], ["U", [72, 96, 72]]] as const) {
      const l = lay({ shape, walls: [...walls] });
      for (const kind of ["sink-base", "dishwasher", "range", "fridge"] as const) expect(has(l, kind), `${shape} ${walls} ${kind}`).toBe(true);
      expect(l.leftOut).toBeUndefined();
    }
  });

  it("a closed corner is counter over an empty corner: a filler on both walls, no corner cabinet to pay for", () => {
    const l = lay({ shape: "L", walls: [96, 84] });
    expect(has(l, "corner-base")).toBe(false);
    const [top, left] = l.runs;
    expect(floor(top)[0]).toMatchObject({ kind: "filler", x: 24, width: 3 });
    expect(floor(left).at(-1)).toMatchObject({ kind: "filler", x: 84 - 27, width: 3 });
    expect(top.counter!.from).toBe(0);
    expect(left.counter!.to).toBe(84);
    expect(takeoff(spec(kitchen({ shape: "L", walls: [96, 84] }))).some((x) => x.key === "corner-ea")).toBe(false);
  });

  it("one wall of 7 ft keeps the sink, stove and fridge with a smaller fridge, and says so", () => {
    const l = lay({ shape: "one-wall", walls: [84] });
    expect(at(l, "fridge").p.label).toBe("REF24");
    for (const kind of ["sink-base", "range"] as const) expect(has(l, kind)).toBe(true);
    expect(l.leftOut).toEqual(["dishwasher"]);
    expect(check(l, "compact")!.text).toBe("Smaller appliances: a 24 in stove and a 24 in fridge");
    expect(hand(kitchen({ shape: "one-wall", walls: [84] }))).toBeUndefined();
  });

  it("the oven door never opens into the fridge on the next wall", () => {
    for (const { name, area, l } of laid) {
      if (area.kitchen!.shape !== "U" || hand(area, l)) continue;
      const stove = at(l, "range");
      const fridge = at(l, "fridge");
      if (stove.run === fridge.run) continue;
      const box = (run: Run, a: number, b: number, z0: number, z1: number) => {
        const [p, q] = [planPoint(run, a, z0), planPoint(run, b, z1)];
        return [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1])];
      };
      const door = box(stove.run, stove.p.x + 0.5, stove.p.x + stove.p.width - 0.5, 26, 44);
      const f = box(fridge.run, fridge.p.x, fridge.p.x + fridge.p.width, 0, 30);
      expect(door[0] < f[2] && f[0] < door[2] && door[1] < f[3] && f[1] < door[3], name).toBe(false);
    }
  });

  it("with no room for the sink, stove or fridge we price it by hand", () => {
    const area = kitchen({ shape: "one-wall", walls: [60] });
    expect(layoutArea(area).leftOut!.length).toBeGreaterThan(0);
    expect(hand(area)).toBe(HAND_REASONS.tight);
  });

  it("a room that holds everything keeps the fridge size it was asked for", () => {
    for (const walls of [[120, 96], [144, 108]]) expect(at(lay({ shape: "L", walls }), "fridge").p.label).toBe("REF36");
  });

  it("the default kitchen keeps its cabinets, and the wall cabinets line up with them", () => {
    const [top, left] = lay().runs;
    const row = (ps: Piece[]) => ps.filter((p) => p.kind !== "filler").map((p) => p.label).join(" ");
    expect(row(floor(top))).toBe("BBC45 SB36 DW24 REP2490 REF36");
    expect(row(floor(left))).toBe("B36 R30 DB15");
    expect(row(uppers(top))).toBe("WBC2436 W2136 W3636 W2436 W361824");
    expect(row(uppers(left))).toBe("W3336 HOOD30 W2436");
  });
});

describe("the fridge opening", () => {
  it("is 1/2 in wider than the fridge, and the cabinet over it stays a standard size", () => {
    for (const fridgeWidth of [24, 30, 36]) {
      const { run, p } = at(lay({ shape: "one-wall", walls: [192], appliances: { fridgeWidth } }), "fridge");
      expect(p.width).toBe(fridgeWidth + 0.5);
      expect(p.label).toBe(`REF${fridgeWidth}`);
      const over = uppers(run).find((q) => q.kind === "wall" && q.depth === 24)!;
      expect(over.width).toBe(fridgeWidth);
    }
  });
});

describe("the hood", () => {
  it("has the same filler on both sides on a 16 ft wall (it was 3 in and 1 in)", () => {
    const run = lay({ shape: "one-wall", walls: [192] }).runs[0];
    const up = uppers(run);
    const i = up.findIndex((p) => p.kind === "hood");
    expect(up[i - 1].kind).toBe("filler");
    expect(up[i + 1].kind).toBe("filler");
    expect(up[i - 1].width).toBeCloseTo(up[i + 1].width, 2);
  });
});

describe("a side wall stops the cabinets", () => {
  it("that end has a filler, no end panel and no counter overhang", () => {
    const free = lay({ shape: "one-wall", walls: [144] }).runs[0];
    expect(free.finishedEnds).toEqual(["start", "end"]);
    const l = lay({ shape: "one-wall", walls: [144], stops: { left: true, right: true } });
    const run = l.runs[0];
    expect(run.finishedEnds).toEqual([]);
    expect(l.stops).toEqual({ left: true, right: true });
    for (const p of [floor(run)[0], floor(run).at(-1)!]) {
      expect(p.kind).toBe("filler");
      expect(p.width).toBeGreaterThanOrEqual(1.5 - 0.01);
      expect(p.width).toBeLessThanOrEqual(3.5 + 0.01);
    }
    const panels = (over: Over) => takeoff(spec(kitchen(over))).find((x) => x.key === "end-panel-ea")?.qty || 0;
    expect(panels({ shape: "one-wall", walls: [144], stops: { left: true, right: true } })).toBeLessThan(panels({ shape: "one-wall", walls: [144] }));
  });

  it("a fridge beside a wall gets 3 in, full height, so its door opens", () => {
    for (const shape of ["one-wall", "L", "U", "galley"] as const) {
      const l = lay({ shape, walls: [144, 144, 144].slice(0, shape === "one-wall" ? 1 : shape === "U" ? 3 : 2), stops: { left: true, right: true } });
      const { run, p } = at(l, "fridge");
      const side = floor(run).find((q) => q.kind === "filler" && q.height > 60);
      expect(side, shape).toBeTruthy();
      expect(side!.width).toBeCloseTo(3, 2);
      expect(Math.min(Math.abs(side!.x + 3 - p.x), Math.abs(p.x + p.width - side!.x)), shape).toBeLessThan(0.01);
      for (const r of l.runs) floorCovers(l, r, `${shape} with side walls`);
    }
  });

  it("the stove never stands right against a side wall", () => {
    for (const window of [undefined, { wall: 0, width: 48 }]) {
      const { run, p } = at(lay({ shape: "one-wall", walls: [144], stops: { left: true, right: true }, window }), "range");
      expect(Math.min(p.x, run.length - p.x - p.width)).toBeGreaterThanOrEqual(6);
    }
  });

  it("the filler at the side wall takes the odd inches, not one between the cabinets", () => {
    const l = lay({ shape: "galley", walls: [144, 144], stops: { left: true, right: false } });
    for (const run of l.runs) {
      const row = floor(run);
      const inside = row.filter((p, i) => p.kind === "filler" && i > 0 && i < row.length - 1);
      expect(inside.every((p) => p.width <= 1 + 0.01), inside.map((p) => `${p.label}@${p.x}`).join(" ")).toBe(true);
    }
  });
});

describe("wall cabinets", () => {
  it("no joint over the middle of the sink in the usual rooms", () => {
    for (const [shape, walls] of [["U", [120, 144, 120]], ["L", [144, 108]], ["L", [96, 84]], ["one-wall", [144]], ["galley", [144, 144]]] as Array<[KitchenSpec["shape"], number[]]>) {
      const { run, p } = at(lay({ shape, walls }), "sink-base");
      const near = uppers(run).filter((q) => Math.abs(q.x - p.x - p.width / 2) < 6);
      expect(near.map((q) => `${q.label}@${q.x}`), `${shape} ${walls}`).toEqual([]);
    }
  });

  it("a 9 in place beside the hood gets a cabinet, not a wide board", () => {
    const l = lay({ shape: "one-wall", walls: [144], window: { wall: 0, width: 48 }, stops: { left: true, right: true } });
    expect(Math.max(...uppers(l.runs[0]).filter((p) => p.kind === "filler" && p.height < 60).map((p) => p.width))).toBeLessThanOrEqual(3);
  });
});

describe("a window above the counter", () => {
  for (const [name, over] of [
    ["L 12 x 9", { shape: "L", walls: [144, 108], window: { wall: 0, width: 36 } }],
    ["L 12 x 9, side wall", { shape: "L", walls: [144, 108], window: { wall: 1, width: 48 } }],
    ["U 10 x 12 x 10", { shape: "U", walls: [120, 144, 120], window: { wall: 1, width: 48 } }],
    ["galley 12 x 12", { shape: "galley", walls: [144, 144], window: { wall: 1, width: 36 } }],
  ] as Array<[string, Over]>) {
    it(`${name}: no wall cabinets there, and the sink is under its middle`, () => {
      const l = lay(over);
      const w = l.window!;
      expect(w.run).toBe(over.window!.wall);
      expect(w.to - w.from).toBeCloseTo(over.window!.width, 2);
      for (const p of uppers(l.runs[w.run])) expect(p.x >= w.to - 0.01 || p.x + p.width <= w.from + 0.01, p.label).toBe(true);
      const { run, p } = at(l, "sink-base");
      expect(l.runs.indexOf(run)).toBe(w.run);
      expect(Math.abs(p.x + p.width / 2 - (w.from + w.to) / 2)).toBeLessThanOrEqual(1.5);
      expect(check(l, "window")!.ok).toBe(true);
      expect(w.sill).toBeGreaterThan(36);
      expect(w.head).toBeLessThanOrEqual(l.ceiling - 6);
    });
  }

  it("no window asked, none drawn", () => {
    expect(lay().window).toBeUndefined();
    expect(check(lay(), "window")).toBeUndefined();
  });
});

describe("walkways are only praised when the room was measured", () => {
  const island = { length: 72, depth: 40, seats: true };

  it("a galley and an island say nothing about walkways without the room depth", () => {
    for (const over of [{ shape: "galley", walls: [144, 144] }, { shape: "L", walls: [144, 120], island }] as Over[]) {
      const l = lay(over);
      expect(check(l, "aisle")).toBeUndefined();
      expect(check(l, "island")).toBeUndefined();
    }
    // the two legs of a U face each other across a wall the customer did measure
    expect(check(lay({ shape: "U", walls: [120, 144, 120] }), "aisle")!.ok).toBe(true);
  });

  it("a galley is drawn at the depth the customer measured, and a tight one says so", () => {
    const l = lay({ shape: "galley", walls: [144, 144], across: 110 });
    expect(l.across).toBe(110);
    expect(l.runs[1].origin[1]).toBe(110);
    expect(check(l, "aisle")).toMatchObject({ ok: true, value: 110 - 30 - 25.5 });
    const tight = lay({ shape: "galley", walls: [144, 144], across: 90 });
    expect(check(tight, "aisle")).toMatchObject({ ok: false, why: "The tightest walkway is 34 in; 42 in is comfortable." });
    expect(hand(kitchen({ shape: "galley", walls: [144, 144], across: 80 }))).toBe(HAND_REASONS.sizes);
  });

  it("an island needs room behind it", () => {
    const roomy = { shape: "L", walls: [144, 120], island, across: 160 } as Over;
    expect(check(lay(roomy), "island")!.ok).toBe(true);
    expect(check(lay(roomy), "aisle")!.ok).toBe(true);
    const shallow = { ...roomy, across: 130 } as Over;
    expect(check(lay(shallow), "island")!.ok).toBe(false);
    expect(hand(kitchen(shallow))).toBe(HAND_REASONS.island);
  });

  it("counts the counter overhang at the ends: the island stands 42 in clear of it", () => {
    const l = lay({ shape: "L", walls: [144, 120], island });
    const isl = l.runs.find((r) => r.island)!;
    const left = isl.origin[0] - isl.length - 1.5;
    expect(left - 25.5).toBeGreaterThanOrEqual(42 - 0.01);
  });

  it("cabinets longer than the room is deep are not priced", () => {
    const area = kitchen({ shape: "L", walls: [144, 120], across: 100 });
    expect(check(layoutArea(area), "depth")!.ok).toBe(false);
    expect(hand(area)).toBe(HAND_REASONS.sizes);
  });
});

describe("island advice", () => {
  const k = (over: Over) => kitchen(over).kitchen!;
  it("says nothing without an island and ok when it fits", () => {
    expect(islandAdvice(k({}))).toBeUndefined();
    expect(islandAdvice(k({ shape: "L", walls: [168, 144], island: { length: 72, depth: 40, seats: true } }))).toEqual({ ok: true });
  });

  it("names what is in the way and an island that does fit", () => {
    const sides = k({ shape: "U", walls: [120, 216, 120], island: { length: 96, depth: 40, seats: true } });
    const across = k({ shape: "L", walls: [168, 144], across: 130, island: { length: 72, depth: 40, seats: true } });
    for (const [spec2, reason] of [[sides, "sides"], [across, "across"]] as const) {
      const a = islandAdvice(spec2)!;
      expect(a).toMatchObject({ ok: false, reason });
      expect(a.fits!.length).toBeGreaterThanOrEqual(36);
      expect(islandAdvice({ ...spec2, island: a.fits })).toEqual({ ok: true });
    }
    expect(islandAdvice(k({ shape: "galley", walls: [144, 144], island: { length: 72, depth: 40, seats: true } }))).toEqual({ ok: false, reason: "facing" });
  });
});

describe("vanities are built around the sinks", () => {
  const van = (width: number, sinks: 1 | 2, mount: VanitySpec["mount"] = "floating") => layoutArea({ id: "v", kind: "vanity", name: "Vanity", vanity: { width, depth: 21, sinks, mount } });
  it("every sink stands in the middle of its own cabinet, 24 to 108 in", () => {
    for (let w = 24; w <= 108; w += 1)
      for (const sinks of [1, 2] as const) {
        const run = van(w, sinks).runs[0];
        expect(run.sinks!.length, `${w} in`).toBe(sinks === 2 && w >= 60 ? 2 : 1);
        for (const s of run.sinks!) {
          const bay = run.pieces.find((p) => s > p.x && s < p.x + p.width)!;
          expect(Math.abs(bay.x + bay.width / 2 - s), `${w} in, sink at ${s}`).toBeLessThan(0.02);
          expect(bay.width).toBeGreaterThanOrEqual(21);
        }
        expect(run.pieces.reduce((t, p) => t + p.width, 0)).toBeCloseTo(w, 1);
        for (const p of run.pieces) expect(p.width, `${w} in`).toBeGreaterThanOrEqual(12 - 0.01);
        for (const p of run.pieces) expect(p.width, `${w} in`).toBeLessThanOrEqual(45);
      }
  });

  it("48 in with one sink: 12 in drawers, a 24 in sink cabinet, 12 in drawers", () => {
    expect(van(48, 1).runs[0].pieces.map((p) => p.width)).toEqual([12, 24, 12]);
  });

  it("two sinks in less than 60 in: one is drawn, and we price it by hand", () => {
    const area: Area = { id: "v", kind: "vanity", name: "Vanity", vanity: { width: 48, depth: 21, sinks: 2, mount: "floating" } };
    expect(check(layoutArea(area), "vanity-sinks")!.ok).toBe(false);
    expect(hand(area)).toBe(HAND_REASONS.twoSinks);
  });
});

describe("benches, desks and other built-ins", () => {
  const built = (type: BuiltinSpec["type"], length: number, height = 90): Area => ({ id: "b", kind: "builtin", name: "Built-in", builtin: { type, length, height, depth: 24 } });
  const feet = (a: Area) => takeoff(spec(a)).find((x) => x.key === "builtin-lf")!.qty;

  it("a desk is 30 in tall and priced that way, even in an old design that says 90", () => {
    expect(builtinHeight({ type: "desk", height: 90 })).toBe(30);
    expect(feet(built("desk", 72, 90))).toBeCloseTo(6 / 3, 2);
    expect(feet(built("desk", 72, 90))).toBe(feet(built("desk", 72, 30)));
    expect(feet(built("bookcase", 72, 90))).toBeCloseTo(6, 2);
  });

  it("a bench is a seat, not a wall of drawers", () => {
    expect(builtinHeight({ type: "bench", height: 90 })).toBe(18);
    expect(builtinHeight({ type: "bench", height: 20 })).toBe(20);
    for (const p of pieces(layoutArea(built("bench", 62)))) expect(p.height).toBe(18);
  });

  it("a desk of any length has an open place to sit, 24 in or wider", () => {
    for (let w = 30; w <= 144; w++) {
      const l = layoutArea(built("desk", w));
      const open = pieces(l).filter((p) => p.kind === "desk");
      expect(Math.max(...open.map((p) => p.width)), `${w} in desk`).toBeGreaterThanOrEqual(24);
    }
    expect(pieces(layoutArea(built("desk", 48))).map((p) => [p.kind, p.width])).toEqual([["drawer-base", 18], ["desk", 30]]);
  });

  it("an open desk bay at the end stands on a side panel", () => {
    const legs = (length: number) => deskLegs(layoutArea(built("desk", length)).runs[0]);
    expect(legs(36)).toEqual([0, 35.25]);
    expect(legs(48)).toEqual([47.25]);
    expect(legs(72)).toEqual([]);
  });

  it("odd lengths end where the customer said", () => {
    for (const type of ["bench", "desk", "pantry", "bookcase", "media", "mudroom"] as const)
      for (const w of [40, 62, 77, 125, 133.5]) {
        const total = floor(layoutArea(built(type, w)).runs[0]).reduce((s, p) => s + p.width, 0);
        expect(total, `${type} ${w}`).toBeCloseTo(w, 1);
      }
  });
});

describe("closets", () => {
  it("no rod is longer than 36 in", () => {
    for (const walls of [[48, 72], [72, 48], [96, 72], [72, 60, 72], [60, 72, 60], [84, 120, 84]]) {
      const l = layoutArea({ id: "c", kind: "closet", name: "Closet", closet: { type: "walk-in", walls, height: 84, doors: false } });
      for (const p of pieces(l)) if (p.kind === "closet-hang") expect(p.width, `${walls} ${p.label}`).toBeLessThanOrEqual(36 + 0.01);
    }
  });
});

describe("tall ceilings", () => {
  it("over 8 ft 6 in we offer options up to the ceiling", () => {
    expect(check(lay({ ceiling: 120, upperHeight: 42 }), "ceiling")).toMatchObject({ ok: true, text: "We will show you options up to the ceiling.", value: 24 });
    expect(check(lay({ ceiling: 96 }), "ceiling")).toBeUndefined();
  });
});
