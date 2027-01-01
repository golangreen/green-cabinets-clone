// Closets and built-ins: what a person can open, reach, hang and sit on. layout.ts says it; the drawings and the 3D follow.
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { closetSide, layoutArea, planPoint } from "@plans/layout.ts";
import { takeoff } from "@plans/takeoff.ts";
import { DEFAULT_MATERIALS } from "@plans/catalog.ts";
import type { Area, AreaLayout, BuiltinSpec, ClosetSpec, Piece, Run } from "@plans/types.ts";
import { elevationSvg } from "../drawings";
import { buildArea } from "../render3d/build";
import type { Ctx } from "../render3d/parts";

const closetArea = (walls: number[], doors = false, height = 84, type: ClosetSpec["type"] = "walk-in"): Area => ({ id: "c", kind: "closet", name: "Closet", closet: { type, walls, height, doors } });
const closet = (...a: Parameters<typeof closetArea>) => layoutArea(closetArea(...a));
const units = (r: Run) => r.pieces.filter((p) => p.kind.startsWith("closet")).sort((a, b) => a.x - b.x);
const fits = (l: AreaLayout) => !l.checks.some((c) => c.id === "fit" && !c.ok);

/** Inches of a unit's front that are free: no other wall's unit stands right in front of it. */
function freeFront(l: AreaLayout, run: Run, p: Piece): number {
  let free = 0;
  for (let s = p.x + 0.5; s < p.x + p.width; s++) {
    const [x, y] = planPoint(run, s, p.depth + 1);
    const hit = l.runs.some((r) =>
      r !== run && r.pieces.some((q) => {
        const pts = [planPoint(r, q.x, 0), planPoint(r, q.x + q.width, q.depth)];
        const [x0, x1] = [Math.min(pts[0][0], pts[1][0]), Math.max(pts[0][0], pts[1][0])];
        const [y0, y1] = [Math.min(pts[0][1], pts[1][1]), Math.max(pts[0][1], pts[1][1])];
        return x > x0 && x < x1 && y > y0 && y < y1;
      }),
    );
    if (!hit) free++;
  }
  return free;
}

describe("walk-in closets: everything opens, everything can be reached", () => {
  const sizes: number[][] = [];
  for (let a = 30; a <= 144; a += 6) for (let b = 36; b <= 120; b += 12) sizes.push([a, b]);
  for (let a = 60; a <= 144; a += 6) for (const b of [48, 60, 72, 96]) sizes.push([b, a, b], [b, a, b + 12]);

  for (const doors of [false, true])
    it(`no unit stands behind another one, ${doors ? "with doors" : "open"}`, () => {
      const bad: string[] = [];
      for (const walls of sizes) {
        const l = closet(walls, doors);
        if (!fits(l)) continue;
        for (const run of l.runs)
          for (const p of units(run)) {
            const free = freeFront(l, run, p);
            // a closed unit opens over its whole width; an open corner leaves 12 in or more to reach in
            if (p.doors || p.drawers ? free < p.width - 1 : free < Math.min(12, p.width) - 1) bad.push(`${walls} ${p.label}: ${free} of ${p.width}`);
          }
      }
      expect(bad).toEqual([]);
    });

  it("the corner is open shelving or hanging on one wall, and the other wall starts after that wall's depth", () => {
    for (const walls of [[72, 60], [96, 72], [120, 96], [60, 72, 60], [72, 96, 72], [84, 120, 84]]) {
      const l = closet(walls, true);
      const back = l.runs[walls.length === 3 ? 1 : 0];
      const side = l.runs[walls.length === 3 ? 0 : 1];
      const corner = units(back)[0];
      expect([walls.join(), corner.x, corner.doors, corner.drawers]).toEqual([walls.join(), 0, 0, 0]);
      expect(corner.width).toBeGreaterThanOrEqual(back.pieces[0].depth + 12);
      const last = side.pieces.at(-1)!;
      expect(last.x + last.width).toBeCloseTo(side.length - 22, 2);
    }
  });

  it("the walk-in everybody starts with (6 ft and 5 ft) hangs in the corner, has drawers, and hangs on the other wall", () => {
    const l = closet([72, 60]);
    expect(l.runs.map((r) => units(r).map((p) => [p.kind, p.width]))).toEqual([[["closet-hang", 36], ["closet-drawers", 36]], [["closet-hang", 36]]]);
  });

  it("the price follows what is built: the feet of the units, and doors only where there are doors", () => {
    for (const walls of [[72, 60], [72, 96, 72]]) {
      const l = closet(walls, true);
      const all = l.runs.flatMap((r) => r.pieces);
      const lines = takeoff({ version: 1, materials: DEFAULT_MATERIALS, areas: [closetArea(walls, true)] });
      const qty = (key: string) => lines.filter((x) => x.key === key).reduce((t, x) => t + x.qty, 0);
      expect(qty("closet-lf")).toBeCloseTo(all.reduce((t, p) => t + p.width, 0) / 12, 1);
      expect(qty("closet-door-sf")).toBeCloseTo(all.reduce((t, p) => t + (p.doors ? p.width * p.height : 0), 0) / 144, 1);
      expect(all.some((p) => p.kind.startsWith("closet") && !p.doors)).toBe(true);
    }
  });

  it("a small filler stands beside the corner, never at the open end", () => {
    for (const walls of [[72, 60], [60, 72, 60], [96, 120, 96], [66, 80, 66]]) {
      const l = closet(walls);
      for (const run of l.runs) {
        const f = run.pieces.find((p) => p.kind === "filler");
        const side = closetSide(l, run);
        if (!f || side.lo || side.hi) continue;
        const near = Math.min(f.x, run.length - f.x - f.width);
        expect([walls.join(), run.id, near]).toEqual([walls.join(), run.id, 22]);
      }
    }
  });

  it("the drawings know how much of the back wall the side units cover", () => {
    const l = closet([72, 96, 72]);
    expect(closetSide(l, l.runs[1])).toEqual({ lo: 22, hi: 22 });
    expect(closetSide(l, l.runs[0])).toEqual({ lo: 0, hi: 0 });
    const two = closet([72, 60]);
    expect(closetSide(two, two.runs[0])).toEqual({ lo: 22, hi: 0 });
    const one = closet([72], true, 84, "reach-in");
    expect(closetSide(one, one.runs[0])).toEqual({ lo: 0, hi: 0 });
  });
});

// ---------------------------------------------------------------- what is inside: layout.ts says it, 2D and 3D draw it

const builtin = (type: BuiltinSpec["type"], length = 96, height = 90, depth = 16): Area => ({ id: "b", kind: "builtin", name: "Built-in", builtin: { type, length, height, depth } });
const open = (l: AreaLayout) => l.runs[0].pieces.filter((p) => p.kind === "bookcase").sort((a, b) => a.x - b.x);
const bottoms = (l: AreaLayout) => l.runs[0].pieces.filter((p) => p.elevation < 1).sort((a, b) => a.x - b.x);

/** The 3D objects of a layout, boxes in run inches (first wall only), by the name build.ts gives them. */
async function boxes3d(l: AreaLayout, ri = 0) {
  const mat = new THREE.MeshBasicMaterial();
  const surface = { mat, tile: [60, 60] };
  let seed = 7;
  const ctx = { lib: { common: () => mat }, front: surface, stone: surface, hw: mat, hwStyle: "brass", faucet: mat, door: "slab", layout: l, splash: "none", rand: () => (seed = (seed * 16807) % 2147483647) / 2147483647 } as unknown as Ctx;
  const { content } = await buildArea(ctx);
  const out: Array<{ name: string; min: THREE.Vector3; max: THREE.Vector3 }> = [];
  for (const g of content.children.filter((c) => c.userData.run === ri)) {
    g.position.set(0, 0, 0);
    g.rotation.set(0, 0, 0);
    g.updateMatrixWorld(true);
    g.traverse((o) => {
      if (!(o as THREE.Mesh).isMesh || !o.name) return;
      const b = new THREE.Box3().setFromObject(o);
      out.push({ name: o.name, min: b.min, max: b.max });
    });
  }
  return out;
}
const svg = (a: Area, i = 0) => elevationSvg(layoutArea(a), i, { area: a, width: 1000, labels: "plain" });
/** Heights the front drawing marks for shelves or rods, over the whole wall. */
const drawn = (text: string, what: "shelf" | "rod" | "hooks") => [...text.matchAll(new RegExp(`data-${what}="([\\d.]+)"`, "g"))].map((m) => Number(m[1])).sort((a, b) => a - b);
const sorted = (v: number[]) => [...v].map((x) => Math.round(x * 100) / 100).sort((a, b) => a - b);
const shelvesOf = (l: AreaLayout, ri = 0) => sorted(l.runs[ri].pieces.flatMap((p) => (p.doors ? [] : (p.shelves || []).map((z) => p.elevation + z))));

describe("bookcase: one number of openings", () => {
  for (const [L, H] of [[96, 90], [72, 84], [120, 96], [30, 78], [144, 108]])
    it(`${L} x ${H}: the drawing and the 3D show the shelves of the layout`, async () => {
      const a = builtin("bookcase", L, H);
      const l = layoutArea(a);
      for (const p of open(l)) {
        const edges = [0, ...p.shelves!, p.height];
        for (let i = 1; i < edges.length; i++) expect(edges[i] - edges[i - 1]).toBeGreaterThan(10);
        for (let i = 1; i < edges.length; i++) expect(edges[i] - edges[i - 1]).toBeLessThan(16);
      }
      expect(drawn(svg(a), "shelf")).toEqual(shelvesOf(l));
      const real = (await boxes3d(l)).filter((b) => b.name === "shelf").map((b) => b.min.y);
      expect(sorted(real)).toEqual(shelvesOf(l));
    });
});

describe("media wall: one wide place for the TV, shelves on both sides", () => {
  it("8 ft: a 65 in TV in the middle, the same shelves left and right, cabinets under all of it", () => {
    const l = layoutArea(builtin("media"));
    const up = open(l);
    expect(up).toHaveLength(3);
    expect(up[1].tv).toBeDefined();
    expect(up[1].width).toBeGreaterThanOrEqual(54);
    expect(up[0].width).toBeCloseTo(up[2].width, 2);
    expect(up[0].shelves!.length).toBeGreaterThan(1);
    expect(up[0].shelves).toEqual(up[2].shelves);
    // every joint of the open part stands over a joint of the cabinets
    const joints = bottoms(l).map((p) => p.x);
    for (const p of up) expect(joints.some((x) => Math.abs(x - p.x) < 0.02), `${p.x}`).toBe(true);
  });

  it("any length: one TV place that is centered, 55 in or larger from 5 ft, shelves beside it from 6 ft 6 in, never a shelf under 12 in wide", () => {
    for (let L = 36; L <= 216; L += 3) {
      const l = layoutArea(builtin("media", L));
      const up = open(l);
      const tv = up.filter((p) => p.tv);
      expect([L, tv.length]).toEqual([L, 1]);
      const t = tv[0];
      expect(t.x + t.width / 2, `${L}`).toBeCloseTo(L / 2, 1);
      expect(t.tv!.w, `${L}`).toBeLessThanOrEqual(t.width - 3);
      expect(t.tv!.z + t.tv!.h, `${L}`).toBeLessThanOrEqual(t.height - 2);
      if (L >= 60) expect(t.tv!.inches, `${L}`).toBeGreaterThanOrEqual(55);
      expect(up.length > 1, `${L}`).toBe(L >= 78);
      for (const p of up) if (p !== t) expect(p.width, `${L}`).toBeGreaterThanOrEqual(12);
      for (const p of up) if (p !== t) expect(p.width, `${L}`).toBeLessThanOrEqual(36);
      expect(up.reduce((s, p) => s + p.width, 0)).toBeCloseTo(L, 1);
      expect(bottoms(l).reduce((s, p) => s + p.width, 0)).toBeCloseTo(L, 1);
    }
  });

  it("the drawing and the 3D show that TV and those shelves", async () => {
    for (const L of [60, 96, 132, 180]) {
      const a = builtin("media", L);
      const l = layoutArea(a);
      const t = open(l).find((p) => p.tv)!;
      const text = svg(a);
      expect(text).toContain(`data-tv="${t.tv!.inches}"`);
      expect([L, drawn(text, "shelf")]).toEqual([L, shelvesOf(l)]);
      const b3 = await boxes3d(l);
      const tv = b3.filter((b) => b.name === "tv");
      expect(tv).toHaveLength(1);
      expect(tv[0].max.x - tv[0].min.x).toBeCloseTo(t.tv!.w, 1);
      expect((tv[0].max.x + tv[0].min.x) / 2).toBeCloseTo(t.x + t.width / 2, 1);
      expect(tv[0].min.y).toBeCloseTo(t.elevation + t.tv!.z, 1);
      expect([L, sorted(b3.filter((b) => b.name === "shelf").map((b) => b.min.y))]).toEqual([L, shelvesOf(l)]);
    }
  });
});

describe("mudroom: sit, hang a coat, put things away", () => {
  for (const [L, H] of [[72, 90], [60, 84], [96, 96], [36, 78]])
    it(`${L} x ${H}: a seat at 18 in, an open back with hooks, shelves over the coats`, async () => {
      const a = builtin("mudroom", L, H);
      const l = layoutArea(a);
      for (const p of bottoms(l)) expect([p.kind, p.height]).toEqual(["bench", 18]);
      const shelves = shelvesOf(l);
      // a person sits and a coat hangs: nothing between the seat and 64 in
      expect(shelves[0]).toBeGreaterThanOrEqual(64);
      expect(shelves[0]).toBeLessThanOrEqual(70);
      const levels = new Set(shelves);
      expect(levels.size).toBeGreaterThanOrEqual(1);
      expect(levels.size).toBeLessThanOrEqual(2);
      const hooks = open(l).map((p) => p.elevation + p.hooks!.at);
      for (const h of hooks) {
        expect(h).toBeGreaterThanOrEqual(56);
        expect(h).toBeLessThanOrEqual(66);
      }
      for (const p of open(l)) expect(p.hooks!.count).toBeGreaterThanOrEqual(2);
      const text = svg(a);
      expect(drawn(text, "shelf")).toEqual(shelves);
      expect(drawn(text, "hooks")).toEqual(sorted(hooks));
      const b3 = await boxes3d(l);
      expect(sorted(b3.filter((b) => b.name === "shelf").map((b) => b.min.y))).toEqual(shelves);
      expect(b3.filter((b) => b.name === "hook")).toHaveLength(open(l).reduce((t, p) => t + p.hooks!.count, 0));
      // nothing lies on the cushions, and no divider stands on the seat
      for (const b of b3) if (b.name === "book" || b.name === "decor") expect(b.min.y).toBeGreaterThanOrEqual(shelves[0]);
    });

  it("a low one has no shelf over the coats, and hooks only where a coat can hang", () => {
    const low = layoutArea(builtin("mudroom", 60, 54));
    for (const p of open(low)) {
      expect(p.shelves).toEqual([]);
      expect(p.elevation + p.hooks!.at).toBeLessThan(54);
    }
    for (const p of open(layoutArea(builtin("mudroom", 60, 36)))) expect(p.hooks).toBeUndefined();
  });

  it("costs what it did: the same feet and the same number of fronts", () => {
    const qty = (key: string) => takeoff({ version: 1, materials: DEFAULT_MATERIALS, areas: [builtin("mudroom", 72)] }).filter((x) => x.key === key).reduce((t, x) => t + x.qty, 0);
    expect(qty("builtin-lf")).toBeCloseTo(6, 2);
    expect(layoutArea(builtin("mudroom", 72)).runs[0].pieces.filter((p) => p.drawers).length).toBe(2);
  });
});

describe("open closets: clothes hang free", () => {
  const areas: Area[] = [closetArea([72], false, 84, "reach-in"), closetArea([96], false, 96, "reach-in"), closetArea([72, 60]), closetArea([96, 120, 96], false, 96), closetArea([72], false, 78, "reach-in"), closetArea([72], false, 60, "reach-in")];

  it("rods at the right height: about 40 and 80 in for two, 66 for one", () => {
    for (const a of areas)
      for (const p of layoutArea(a).runs.flatMap((r) => r.pieces).filter((q) => q.kind === "closet-hang")) {
        const H = a.closet!.height;
        if (p.hang === "double") {
          expect(p.rods).toHaveLength(2);
          expect(p.rods![0]).toBe(Math.min(80, H - 4));
          expect(p.rods![1]).toBe(p.rods![0] / 2);
        } else expect(p.rods).toEqual([Math.min(66, H - 4)]);
      }
  });

  it("nothing but air from a rod down to the next rod or the floor, in the layout, the drawing and the 3D", async () => {
    for (const a of areas) {
      const l = layoutArea(a);
      for (const [ri, run] of l.runs.entries()) {
        const text = svg(a, ri);
        const rods = sorted(run.pieces.flatMap((p) => p.rods || []));
        expect(drawn(text, "rod")).toEqual(rods);
        // what is seen: shelves of the sections, and the bottom board
        expect(drawn(text, "shelf")).toEqual(shelvesOf(l, ri));
        const b3 = await boxes3d(l, ri);
        expect(sorted(b3.filter((b) => b.name === "shelf").map((b) => b.min.y))).toEqual(shelvesOf(l, ri));
        expect(sorted(b3.filter((b) => b.name === "rod").map((b) => (b.min.y + b.max.y) / 2))).toEqual(rods);
        for (const g of b3.filter((b) => b.name === "garment")) {
          const mid = (g.min.x + g.max.x) / 2;
          const p = run.pieces.find((q) => mid >= q.x && mid <= q.x + q.width)!;
          expect(p.kind).toBe("closet-hang");
          expect(g.min.x).toBeGreaterThan(p.x);
          expect(g.max.x).toBeLessThan(p.x + p.width);
          // stops before the lower clothes' rod (hangers stand 2 in over it) or the floor board
          const below = (p.rods || []).filter((r) => r < g.max.y - 6).map((r) => r + 2);
          expect(g.min.y).toBeGreaterThan(Math.max(4, ...below));
          for (const z of p.shelves || []) expect(z < g.min.y || z > g.max.y, `${p.label} shelf ${z}, clothes ${g.min.y.toFixed(1)} to ${g.max.y.toFixed(1)}`).toBe(true);
        }
      }
    }
  });

  it("two rods leave room for shirts on both", () => {
    for (const p of layoutArea(closetArea([96, 120, 96], false, 84)).runs.flatMap((r) => r.pieces).filter((q) => q.hang === "double")) {
      expect(p.rods![0] - p.rods![1]).toBeGreaterThanOrEqual(36);
      expect(p.rods![1]).toBeGreaterThanOrEqual(36);
    }
  });
});

describe("back bar shelves", () => {
  it("the drawing and the 3D show the same two", async () => {
    const a: Area = { id: "r", kind: "bar", name: "Bar", bar: { length: 108, backBar: true, seats: true } };
    const l = layoutArea(a);
    const want = sorted([...new Set(shelvesOf(l, 1))]);
    expect(want).toHaveLength(2);
    expect([...new Set(drawn(svg(a, 1), "shelf"))]).toEqual(want);
    expect(sorted((await boxes3d(l, 1)).filter((b) => b.name === "shelf").map((b) => b.min.y))).toEqual(want);
  });
});
