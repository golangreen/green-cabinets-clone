// Can a cabinet maker build it? Every part is a solid in the same space as the sink, the pipes and the drawers.
import { describe, expect, it } from "vitest";
import { layoutCabinet } from "../cabinet";
import { DEFAULT_DESIGN as D } from "../defaults";
import { layoutVanity } from "../layout";
import { boxSolids, clash, mirrorParts, vanityParts, type Solid } from "../parts";
import { STYLES, fit, withStyle } from "../rules";
import { pipeZone, shopBoxes } from "../sheet";
import type { VanityDesign, VanityLayout } from "../types";

const of = (p: Partial<VanityDesign>) => fit({ ...withStyle(D, p.style ?? D.style), ...p });
const changes: Array<Partial<VanityDesign>> = [
  {},
  { handle: "push" },
  { handle: "bar", mount: "standing" },
  { mount: "standing", counterHeight: 36 },
  { openBase: true },
  { openBase: true, handle: "knob", mount: "standing" },
  { depth: 18, rowSplit: "deep-bottom" },
  { depth: 18, faucet: "wall", handle: "edge" },
  { depth: 19.5 },
  { depth: 22, height: 24 },
  { wallLeft: true, wallRight: true },
  { wallLeft: true, mount: "standing" },
  { wallRight: true, sinkSide: "right", handle: "bar" },
  { sink: "vessel", counterHeight: 31 },
  { sink: "vessel", counterHeight: 28, height: 24, faucet: "wall" },
  { height: 10 },
  { sinkSide: "right", depth: 18 },
];
const all: VanityDesign[] = [];
for (const s of STYLES)
  for (const width of [s.min, 24, 28.0625, 30, 36, 41.0625, 48, 50, 60, 66, 73.5, 84, 84.5, s.max])
    for (const sinks of [1, 2] as const)
      for (const shelf of ["none", "left", "right", "both", "middle"] as const)
        for (const c of changes) all.push(fit({ ...withStyle(D, s.id), width, sinks, shelf, ...c }));
const designs = [...new Map(all.map((d) => [JSON.stringify(d), d])).values()];
const id = (d: VanityDesign) => JSON.stringify({ s: d.style, w: d.width, h: d.height, d: d.depth, ch: d.counterHeight, m: d.mount, k: d.sinks, sk: d.sink, sp: d.sinkSide, f: d.faucet, o: d.shelf, ow: d.shelfWidth, b: d.openBase, p: d.handle, wl: d.wallLeft, wr: d.wallRight, r: d.rowSplit });

/** What no piece of wood may touch: bowls, faucets, traps, pipes and valves. */
function keepOut(d: VanityDesign, L: VanityLayout): Array<[string, Solid]> {
  const z = pipeZone(L);
  const out: Array<[string, Solid]> = [];
  for (const s of L.sinks) {
    const wall = d.sink === "stone" ? 1.1875 : 0.5;
    const around = (w: number, a: number, b: number, c: number, e: number): Solid => ({ x0: s.x - w, x1: s.x + w, z0: a, z1: b, y0: c, y1: e });
    const from = d.sink === "undermount" ? L.y1 - s.h : d.sink === "stone" ? L.counterTop - 6.1 : L.counterTop;
    if (d.sink !== "vessel") out.push(["sink", { x0: s.x - s.w / 2 - wall, x1: s.x + s.w / 2 + wall, z0: s.z - s.d / 2 - wall, z1: s.z + s.d / 2 + wall, y0: from, y1: L.counterTop }]);
    if (d.faucet === "deck") out.push(["faucet and its nut", around(1, 1.25, 3.25, L.counterTop - L.counterT - (L.apron ? 0 : 2.5), L.counterTop)]);
    // the drain may sit anywhere in the zone the plumber gets
    for (const at of z.hidden ? [z.low, z.at, z.high] : [z.at]) {
      const bottom = at - 5.3;
      out.push(["pipe under the sink", around(0.65, z.fromWall - 0.65, z.fromWall + 0.65, bottom + 0.6, from)]);
      out.push(["trap", around(0.75, z.fromWall - 3.85, z.fromWall + 0.75, bottom, at + 0.65)]);
      out.push(["drain pipe", around(0.65, 0, z.fromWall - 3, at - 0.65, at + 0.65)]);
      const water = z.hidden ? at - 0.6875 : z.water;
      for (const k of [-4, 4]) out.push(["water pipe", { x0: s.x + k - 0.5, x1: s.x + k + 0.5, z0: 0, z1: 4, y0: water - 0.5, y1: water + 0.5 }]);
    }
  }
  return out;
}
const near = (a: number, b: number, e = 0.07) => Math.abs(a - b) <= e;

describe(`${designs.length} vanities, part by part`, () => {
  it("no wood goes through a sink, a faucet, a trap or a pipe", () => {
    for (const d of designs) {
      const L = layoutVanity(d);
      const solids = [...vanityParts(d, L).map((p) => [p.name, p.solids] as const), ...shopBoxes(L).map((b) => [b.name, boxSolids(b)] as const)];
      for (const [what, k] of keepOut(d, L)) for (const [name, list] of solids) for (const s of list) if (clash(s, k)) expect.fail(`${name} hits the ${what} in ${id(d)}\n${JSON.stringify(s)}\n${JSON.stringify(k)}`);
    }
  }, 60000);
  it("no two parts sit in the same place, and every drawer can close and open", () => {
    for (const d of designs) {
      const L = layoutVanity(d);
      const parts = vanityParts(d, L);
      parts.forEach((a, i) => parts.slice(i + 1).forEach((b) => a.solids.some((s) => b.solids.some((t) => clash(s, t))) && expect.fail(`${a.name} and ${b.name} overlap in ${id(d)}`)));
      for (const b of shopBoxes(L)) {
        // from closed to all the way out
        const path: Solid = { x0: b.x0, x1: b.x1, y0: b.y0, y1: b.y1, z0: b.behind + b.length - 0.7, z1: L.D + b.length };
        for (const p of parts) for (const s of p.solids) if (clash(s, path) || boxSolids(b).some((q) => clash(q, s))) expect.fail(`${b.name} hits the ${p.name} in ${id(d)}`);
      }
      for (const f of L.fronts) {
        const s: Solid = { ...f, z0: L.D - L.t, z1: L.D };
        for (const p of parts) for (const q of p.solids) if (clash(s, q)) expect.fail(`${f.kind} front hits the ${p.name} in ${id(d)}`);
      }
    }
  }, 60000);
  it("the widths add up: strips, ends, uprights and openings make the space, and boxes fit their slides", () => {
    for (const d of designs) {
      const L = layoutVanity(d);
      const gaps = [...L.openings, ...L.bays].map((o) => o.x1 - o.x0);
      const total = L.scribeLeft + L.scribeRight + 2 * L.t + L.uprights.length * L.t + gaps.reduce((a, b) => a + b, 0);
      if (!near(total, d.width, 0.001)) expect.fail(`${total} is not ${d.width} in ${id(d)}`);
      expect(L.cabX1 - L.cabX0 + L.scribeLeft + L.scribeRight).toBeCloseTo(d.width, 6);
      expect([L.scribeLeft, L.scribeRight]).toEqual([d.wallLeft ? 0.5 : 0, d.wallRight ? 0.5 : 0]);
      const inside = L.D - L.t - 1;
      for (const b of shopBoxes(L)) {
        const o = L.openings.find((q) => b.x0 > q.x0 && b.x1 < q.x1);
        if (!o || !near(o.x1 - o.x0 - (b.x1 - b.x0), 0.40625, 0.001)) expect.fail(`${b.name} does not fit its opening in ${id(d)}`);
        // the slide needs its own length and a bit, in front of the back (Blum 563H)
        if (inside < b.length + 0.9) expect.fail(`${b.name}: a ${b.length} slide in ${inside} in ${id(d)}`);
      }
      // top to bottom: the fronts and the gaps over them fill the cabinet
      const col = L.fronts.filter((f) => f.kind !== "door" && near(f.x0, L.fronts[0].x0));
      const from = L.base ? L.base.y1 : L.y0;
      if (col.length) expect(Math.abs(col.reduce((n, f) => n + f.y1 - f.y0 + L.channel, 0) - (L.y1 - from))).toBeLessThan(0.26);
    }
  }, 60000);
  it("everything stands on something: panels end at an end or an upright, drawers and doors hang on one", () => {
    for (const d of designs) {
      const L = layoutVanity(d);
      const parts = vanityParts(d, L);
      const named = (...n: string[]) => parts.filter((p) => n.includes(p.name)).flatMap((p) => p.solids);
      const ups = named("Ends", "Uprights between fronts", "Uprights beside open shelves", "Uprights at the joint");
      const held = (x: number) => ups.some((u) => near(u.x0, x) || near(u.x1, x));
      for (const p of parts) {
        if (!["Bottom", "Channel rails", "Front top rail", "Hanging rail, top", "Hanging rail, bottom", "Back", "Panel over the bottom shelf", "Open shelves", "Top of the open shelves"].includes(p.name)) continue;
        const [a, b] = [Math.min(...p.solids.map((s) => s.x0)), Math.max(...p.solids.map((s) => s.x1))];
        // a rail cut out around a sink holds on to the channel rail in front of it
        if (p.name === "Front top rail" && p.glued) continue;
        if (!held(a) || !held(b)) expect.fail(`${p.name} ${a} to ${b} ends in the air in ${id(d)}`);
      }
      // nothing 3/4 thick runs over 48 in with no help
      const floors = named("Bottom");
      const stops = [...named("Ends", "Uprights at the joint"), ...(L.base ? [] : ups)].flatMap((u) => [u.x0, u.x1]).sort((p, q) => p - q);
      if (L.base && Math.max(...stops.slice(1).map((v, i) => v - stops[i])) > 48.01 && d.mount === "floating" && !named("Stiffener under the bottom").length) expect.fail(`the open bottom shelf sags in ${id(d)}`);
      expect(floors.length).toBeGreaterThan(0);
      for (const u of ups) if (!near(u.y0, L.toeKick ? 0 : L.y0) && !floors.some((f) => near(f.y1, u.y0) && f.x0 < u.x1 && f.x1 > u.x0) && !named("Panel over the bottom shelf").some((f) => near(f.y1, u.y0)) && !near(u.y0, L.y0) && !near(u.y0, 4)) expect.fail(`an upright stands on nothing in ${id(d)}`);
      for (const o of L.openings) if (!held(o.x0) || !held(o.x1)) expect.fail(`no side for a slide in ${id(d)}`);
      for (const f of L.fronts.filter((q) => q.kind === "door")) {
        const edge = f.hinge === "left" ? f.x0 : f.x1;
        if (!ups.some((u) => edge >= u.x0 - 0.126 && edge <= u.x1 + 0.126)) expect.fail(`a door hangs on nothing in ${id(d)}`);
        for (const g of L.fronts) if (g !== f && g.y0 < f.y1 && g.y1 > f.y0 && Math.max(g.x0 - f.x1, f.x0 - g.x1) < 0.124) expect.fail(`a door rubs its neighbor in ${id(d)}`);
      }
      // what hangs on the wall, and what stands on the floor
      if (d.mount === "floating") expect([named("Hanging rail, top").length > 0, named("Hanging rail, bottom").length > 0]).toEqual([true, true]);
      else {
        expect(Math.min(...named("Ends").map((s) => s.y0))).toBe(0);
        const cross = [...named("Cross pieces in the base"), ...named("Ends")].map((s) => (s.x0 + s.x1) / 2).sort((a, b) => a - b);
        expect(Math.max(...cross.slice(1).map((v, i) => v - cross[i])), id(d)).toBeLessThanOrEqual(25.01);
      }
      // the stone has a rail under its back and its front, all the way
      for (const x of L.openings.map((o) => (o.x0 + o.x1) / 2)) {
        const under = L.apron ? L.counterTop - 1.1875 : L.y1;
        const top = parts.flatMap((p) => p.solids).filter((s) => near(s.y1, under) && s.x0 <= x && s.x1 >= x);
        if (!top.some((s) => s.z0 < 0.1) || !top.some((s) => s.z1 > L.D - 3)) expect.fail(`no support under the stone at ${x} in ${id(d)}`);
      }
    }
  }, 60000);
  it("a floating cabinet stays 8 in over the floor, a deck faucet keeps 1 1/8 of stone in front of its hole", () => {
    for (const d of designs) {
      const L = layoutVanity(d);
      if (d.mount === "floating" && L.y0 < 7.99) expect.fail(`${L.y0} over the floor in ${id(d)}`);
      if (d.faucet === "deck" && d.sink !== "vessel") for (const s of L.sinks) if (s.z - s.d / 2 - 2.9375 < 1.12) expect.fail(`thin stone at the faucet in ${id(d)}`);
    }
  });
});

describe("the mirror cabinet, part by part", () => {
  const list = (["framed", "framed-shelf"] as const).flatMap((style) =>
    [18, 24, 30, 36, 45, 46, 48, 54.5, 60].flatMap((width) =>
      (["left", "right", "both", "middle"] as const).flatMap((shelf) =>
        [false, true].flatMap((openBase) => [26, 32, 40].map((height) => fit({ ...D, piece: "cabinet", cabinet: { ...D.cabinet, style, width, height, shelf, openBase, shelfWidth: 10, depth: height === 26 ? 4 : 5 } }).cabinet))),
    ),
  );
  it("doors have 1/8 all around, hang on an end or an upright, and are 22 wide at most", () => {
    for (const c of list) {
      const M = layoutCabinet(c);
      const wood = mirrorParts(c, M).flatMap((p) => p.solids);
      expect(M.doors.length).toBeGreaterThan(0);
      for (const m of M.doors) {
        const door: Solid = { ...m, z0: c.depth - 0.75, z1: c.depth };
        expect(m.x1 - m.x0).toBeLessThanOrEqual(22.001);
        expect(m.x1 - m.x0).toBeGreaterThan(7.5);
        const grown: Solid = { ...door, x0: door.x0 - 0.12, x1: door.x1 + 0.12, y0: door.y0 - 0.12, y1: door.y1 + 0.12 };
        for (const s of wood) if (clash(s, grown)) expect.fail(`a mirror door rubs in ${JSON.stringify(c)}`);
        for (const n of M.doors) if (n !== m && Math.max(n.x0 - m.x1, m.x0 - n.x1) < 0.1249) expect.fail("doors touch");
        const edge = m.hinge === "left" ? m.x0 - 0.125 : m.x1 + 0.125;
        if (!wood.some((s) => (near(s.x1, edge, 0.01) || near(s.x0, edge, 0.01)) && s.y0 <= m.y0 && s.y1 >= m.y1 && s.z1 >= c.depth - 0.01)) expect.fail(`a mirror door hangs on nothing in ${JSON.stringify(c)}`);
      }
      const parts = mirrorParts(c, M);
      parts.forEach((a, i) => parts.slice(i + 1).forEach((b) => a.solids.some((s) => b.solids.some((t) => clash(s, t))) && expect.fail(`${a.name} and ${b.name} overlap in ${JSON.stringify(c)}`)));
    }
  });
  it("three doors get uprights", () => {
    const M = layoutCabinet(fit({ ...D, piece: "cabinet", cabinet: { ...D.cabinet, style: "framed", width: 48 } }).cabinet);
    expect(M.doors).toHaveLength(3);
    expect(M.panels).toHaveLength(2);
    expect(M.doors[0].x1 - M.doors[0].x0).toBeCloseTo((46.5 - 1.5 - 0.75) / 3, 6);
  });
});

describe("the sizes that changed", () => {
  const names = (d: VanityDesign) => vanityParts(d, layoutVanity(d)).map((p) => p.name);
  it("between two walls the cabinet is 35 in a 36 space, and the strips fill it", () => {
    const L = layoutVanity(of({ wallLeft: true, wallRight: true }));
    expect([L.W, L.cabX1 - L.cabX0, L.fronts[0].x1 - L.fronts[0].x0]).toEqual([36, 35, 33.25]);
    expect(names(of({ wallLeft: true }))).toContain("Scribe strip");
    expect(names(of({}))).not.toContain("Scribe strip");
  });
  it("60 between two walls still has four real drawers and two sinks 15 from the walls", () => {
    const L = layoutVanity(of({ style: "four-drawer", width: 60, sinks: 2, wallLeft: true, wallRight: true }));
    expect(L.sinks.map((s) => s.x)).toEqual([-15, 15]);
    expect(L.fronts.every((f) => f.kind === "drawer")).toBe(true);
  });
  it("over 84 two uprights meet at the joint and no part is longer than its piece", () => {
    for (const style of ["four-drawer", "six-drawer", "doors-drawers", "stone-apron"] as const)
      for (const openBase of [false, true]) {
        const d = of({ style, width: 96, sinks: 2, openBase });
        const L = layoutVanity(d);
        const joint = vanityParts(d, L).filter((p) => p.name === "Uprights at the joint");
        expect(joint, style).toHaveLength(2);
        expect([joint[0].solids[0].x1, joint[1].solids[0].x0]).toEqual([L.split, L.split]);
        for (const p of vanityParts(d, L)) {
          if (p.group === "stone frame" && p.name !== "Frame boards") continue;
          for (const s of p.solids) if (s.x0 < L.split! - 0.01 && s.x1 > L.split! + 0.01) expect.fail(`${p.name} crosses the joint (${style})`);
        }
      }
    expect(layoutVanity(of({ style: "four-drawer", width: 84 })).split).toBeNull();
  });
  it("on the floor the ends have a 3 x 4 toe notch", () => {
    const d = of({ mount: "standing" });
    const ends = vanityParts(d, layoutVanity(d)).filter((p) => p.name === "Ends");
    for (const e of ends) expect(e.solids.some((s) => s.y0 < 4 && s.z1 > 18.01)).toBe(false);
    for (const n of ["Toe kick", "Back board of the base", "Cross pieces in the base"]) expect(names(d)).toContain(n);
  });
  it("a stone front stands on a frame, and its sink stays on the stone", () => {
    for (const sinkSide of ["left", "center", "right"] as const)
      for (const width of [36, 50, 60, 72]) {
        const d = of({ style: "stone-apron", width, sinkSide });
        const L = layoutVanity(d);
        expect(names(d)).toContain("Frame boards");
        for (const s of L.sinks) expect(Math.abs(s.x) + s.w / 2 + 1.19, `${sinkSide} ${width}`).toBeLessThan(L.W / 2 - 0.9);
      }
  });
});
