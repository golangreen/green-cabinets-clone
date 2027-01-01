import { describe, expect, it } from "vitest";
import { DEFAULT_DESIGN as D } from "../defaults";
import { layoutVanity } from "../layout";
import { STYLES, fit, shelfChoices, withStyle, withWalls } from "../rules";
import type { VanityDesign } from "../types";

const at = (p: Partial<VanityDesign>) => layoutVanity(fit({ ...D, ...p }));
const r2 = (v: number) => Math.round(v * 100) / 100;

describe("the vanity a shop would build", () => {
  it("48 in, two drawers: two fronts 46 1/4 x 9 over a cabinet 12 13/16 off the floor", () => {
    const L = at({ width: 48 });
    expect(L.fronts.map((f) => [r2(f.x1 - f.x0), r2(f.y1 - f.y0), r2(f.y0)])).toEqual([
      [46.25, 9, 22.81],
      [46.25, 9, 12.81],
    ]);
  });
  it("cuts the top drawer around the bowl and the bottom one around the trap", () => {
    const L = at({ width: 48 });
    expect(L.fronts[0].box!.notches).toEqual([{ around: "bowl", x: 0, w: 20.125, d: 13.5 }]);
    expect(L.fronts[1].box!.notches).toEqual([{ around: "trap", x: 0, w: 6, d: 8 }]);
    expect([r2(L.drain.low), r2(L.drain.high)]).toEqual([19.11, 22.25]);
  });
  it("a small vanity gets a fixed top front, not a drawer that hits the sink", () => {
    expect(at({ width: 24 }).fronts[0].kind).toBe("fixed");
  });
  it("two sinks need 60 in, 30 in apart and 15 in from the ends (NYC PC 405.3.1)", () => {
    expect(fit({ ...D, style: "four-drawer", width: 58, sinks: 2 }).sinks).toBe(1);
    expect(at({ style: "four-drawer", width: 60, sinks: 2 }).sinks.map((s) => s.x)).toEqual([-15, 15]);
  });
  it("72 in, six drawers: banks of 28 1/2, 12 and 28 1/2", () => {
    const L = at({ style: "six-drawer", width: 72, sinks: 2 });
    const top = L.fronts.filter((f) => f.row === 0).map((f) => r2(f.x1 - f.x0));
    expect(top).toEqual([28.69, 12.63, 28.69]);
  });
  it("four drawers really are four drawers", () => {
    expect(at({ style: "four-drawer", width: 60 }).fronts.filter((f) => f.kind !== "door")).toHaveLength(4);
  });
});

describe("a wall beside the vanity", () => {
  const wall = (L: ReturnType<typeof layoutVanity>, W: number) => [r2(L.sinks[0].x + W / 2), r2(W / 2 - L.sinks[0].x)];
  it("nobody picked a side for the sink yet: it goes to the end away from the only wall", () => {
    const d = fit({ ...D, style: "four-drawer", width: 54, wallLeft: true });
    expect(d.sinkSide).toBe("right");
    expect(wall(layoutVanity(d), 54)[0]).toBeGreaterThanOrEqual(15);
    expect(fit({ ...D, style: "four-drawer", width: 54, wallRight: true }).sinkSide).toBe("left");
  });
  it("one wall on the side of the sink moves the sink to the other end", () => {
    const d = fit({ ...withStyle(D, "doors-drawers"), width: 72, sinks: 1, sinkSide: "left" });
    expect(withWalls(d, true, false).sinkSide).toBe("right");
    expect(withWalls(d, false, true).sinkSide).toBe("left");
    expect(withWalls(d, true, true).sinkSide).toBe("left");
    expect(withWalls(fit({ ...D, width: 36 }), true, false)).toMatchObject({ sinkSide: "center", wallLeft: true, wallRight: false });
  });
});

describe("on the floor", () => {
  it("over an open bottom shelf there are two rows of drawers, not one giant one", () => {
    const L = at({ mount: "standing", openBase: true, width: 42, handle: "bar" });
    expect(L.fronts).toHaveLength(2);
    for (const f of L.fronts) expect(f.y1 - f.y0).toBeLessThan(12);
  });
  it("the gap over the top drawer is the 1/8 the sheet says", () => {
    for (const handle of ["bar", "push", "channel"] as const)
      for (const p of [{}, { openBase: true }, { sink: "vessel" as const, counterHeight: 29.5 }, { counterHeight: 35.5 }]) {
        const d = fit({ ...D, mount: "standing", width: 42, handle, ...p });
        const L = layoutVanity(d);
        expect(r2(L.y1 - Math.max(...L.fronts.map((f) => f.y1))), `${handle} ${JSON.stringify(p)}`).toBe(handle === "channel" ? 1 : 0.13);
      }
  });
});

describe("whatever a customer picks", () => {
  const all: VanityDesign[] = [];
  for (const s of STYLES)
    for (const width of [s.min, 30, 41.0625, 48, 60, 66, 73.5, s.max])
      for (const sinks of [1, 2] as const)
        for (const shelf of ["none", "left", "right", "both", "middle"] as const)
          for (const extra of [{}, { handle: "bar" as const }, { mount: "standing" as const }, { openBase: true }, { depth: 18, rowSplit: "deep-bottom" as const }, { wallLeft: true, wallRight: true }]) all.push(fit({ ...withStyle(D, s.id), width, sinks, shelf, ...extra }));

  it(`every one of ${all.length} designs has parts that fit`, () => {
    for (const d of all) {
      const L = layoutVanity(d);
      const id = `${d.style} ${d.width} sinks ${d.sinks} shelf ${d.shelf} ${d.mount} ${d.handle} base ${d.openBase} depth ${d.depth}`;
      expect(L.fronts.length, id).toBeGreaterThan(0);
      for (const f of L.fronts) {
        expect(f.x1 - f.x0, `${id}: front width`).toBeGreaterThan(8.9);
        expect(f.y1 - f.y0, `${id}: front height`).toBeGreaterThan(4.9);
        expect(f.x0, id).toBeGreaterThan(-L.W / 2 + 0.7);
        expect(f.x1, id).toBeLessThan(L.W / 2 - 0.7);
        expect(f.y0, id).toBeGreaterThanOrEqual(L.y0 - 1e-6);
        expect(f.y1, id).toBeLessThanOrEqual(L.y1);
        // fronts never overlap each other or an open shelf
        for (const g of L.fronts) if (g !== f) expect(f.x0 < g.x1 - 0.01 && g.x0 < f.x1 - 0.01 && f.y0 < g.y1 - 0.01 && g.y0 < f.y1 - 0.01, `${id}: overlap`).toBe(false);
        for (const b of L.bays) expect(f.x0 < b.x1 && b.x0 < f.x1, `${id}: front over shelf`).toBe(false);
      }
      const xs = L.sinks.map((s) => s.x);
      for (const s of L.sinks) {
        expect(Math.abs(s.x) + s.w / 2, `${id}: sink off the top`).toBeLessThan(L.W / 2);
        for (const b of L.bays) expect(s.x > b.x0 && s.x < b.x1, `${id}: sink over an open shelf`).toBe(false);
      }
      if (xs.length === 2) expect(xs[1] - xs[0], `${id}: sinks too close`).toBeGreaterThanOrEqual(29.99);
      expect(L.y0, `${id}: height over the floor`).toBeGreaterThanOrEqual(d.mount === "standing" ? 3.99 : 7.9);
      expect(shelfChoices(d)).toContain(d.shelf);
    }
  });
  it("no drain comes down on an upright, and every box the pipe meets is cut", () => {
    for (const d of all) {
      const L = layoutVanity(d);
      for (const s of L.sinks) {
        for (const x of L.dividers) expect(Math.abs(x - s.x), JSON.stringify([d.style, d.width, d.sinks, d.shelf, d.sink])).toBeGreaterThan(3);
        for (const f of L.fronts) {
          const b = f.box;
          if (!b || s.x < b.x0 || s.x > b.x1 || b.y1 <= L.drain.trapBottom || b.y0 >= L.y1 - s.h) continue;
          expect(b.notches.some((n) => Math.abs(n.x - s.x) < 0.01), JSON.stringify([d.style, d.width, d.sink, f.row])).toBe(true);
          expect(L.D - L.t - b.length).toBeGreaterThanOrEqual(4);
        }
      }
    }
  });
  it("one stone sink in the middle sits over one drawer, in the middle of the vanity", () => {
    const L = at({ style: "stone-apron", width: 72, sinks: 1 });
    expect(L.sinks.map((s) => s.x)).toEqual([0]);
    expect(L.fronts).toHaveLength(3);
  });
  it("with an open shelf at the bottom the trap is measured from that shelf", () => {
    const L = at({ openBase: true });
    expect(L.drain.low).toBeGreaterThan(L.base!.y1 + 5);
  });
  it("a mirror cabinet made narrower by its vanity keeps doors of a real width", () => {
    const d = fit({ ...D, piece: "set", width: 24, cabinet: { ...D.cabinet, style: "framed-shelf", width: 54, shelf: "both", shelfWidth: 14 } });
    expect(d.cabinet.shelf).toBe("right");
    expect(d.cabinet.width - d.cabinet.shelfWidth).toBeGreaterThanOrEqual(15);
  });
  it("never breaks on junk from an old link", () => {
    const d = fit({ ...D, width: NaN, height: "x" as unknown as number, style: "nope" as never, shelfWidth: -4, qty: 9999 });
    expect([d.style, d.width, d.height, d.qty]).toEqual(["two-drawer", 48, 20, 20]);
    expect(() => layoutVanity(d)).not.toThrow();
  });
});
