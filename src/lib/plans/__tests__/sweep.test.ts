// Hundreds of rooms: nothing overlaps, nothing asked for is missing without a word, and the
// front drawings and the 3D show the same pieces with the same handles.
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { defaultKitchen, layoutArea, planPoint } from "@plans/layout.ts";
import { DEFAULT_MATERIALS } from "@plans/catalog.ts";
import type { Area, AreaLayout, BuiltinSpec, KitchenSpec, Piece, Run } from "@plans/types.ts";
import { elevationSvg } from "../drawings";
import { buildArea } from "../render3d/build";
import type { Ctx } from "../render3d/parts";

let seed = 20270101;
const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const int = (a: number, b: number, step = 1) => a + step * Math.floor(rand() * (Math.floor((b - a) / step) + 1));
const pick = <T,>(v: T[]): T => v[Math.floor(rand() * v.length)];

function room(i: number): Area {
  const kind = i % 10 < 6 ? "kitchen" : pick(["closet", "closet", "builtin", "builtin", "vanity", "bar"] as const);
  const base = { id: `a${i}`, name: "Room" };
  if (kind === "kitchen") {
    const shape = pick(["one-wall", "galley", "L", "L", "U"] as KitchenSpec["shape"][]);
    const d = defaultKitchen();
    const k: KitchenSpec = {
      ...d,
      shape,
      walls: [int(84, 220), int(84, 180), int(84, 180)].slice(0, shape === "one-wall" ? 1 : shape === "U" ? 3 : 2),
      uppers: rand() < 0.85,
      upperHeight: pick([30, 36, 42]),
      ceiling: pick([96, 96, 102, 108, 120]),
      tallUnits: pick([0, 0, 1, 2]),
      island: rand() < 0.4 ? { length: int(48, 120, 6), depth: pick([25, 36, 42]), seats: rand() < 0.5 } : undefined,
      window: rand() < 0.4 ? { wall: 0, width: pick([30, 36, 48]) } : undefined,
      appliances: { ...d.appliances, fridgeWidth: pick([24, 30, 36, 36]), rangeWidth: pick([24, 30, 30, 36]), dishwasher: rand() < 0.9 },
    };
    return { ...base, kind, kitchen: k };
  }
  if (kind === "closet") {
    const walkIn = rand() < 0.6;
    return { ...base, kind, closet: { type: walkIn ? "walk-in" : "reach-in", walls: walkIn ? [int(48, 130), int(48, 130), int(48, 130)].slice(0, pick([2, 3])) : [int(30, 150)], height: pick([72, 78, 84, 90, 96]), doors: rand() < 0.5 } };
  }
  if (kind === "builtin") return { ...base, kind, builtin: { type: pick(["bookcase", "media", "bench", "desk", "pantry", "mudroom"] as BuiltinSpec["type"][]), length: int(36, 180), height: pick([72, 84, 90, 96]), depth: pick([14, 16, 18, 24]) } };
  if (kind === "vanity") return { ...base, kind, vanity: { width: int(24, 84), depth: pick([18, 21]), sinks: pick([1, 2]), mount: pick(["standing", "floating"]) } };
  return { ...base, kind, bar: { length: int(60, 150), backBar: rand() < 0.6, seats: rand() < 0.7 } };
}

const say = (a: Area) => JSON.stringify(a[a.kind as "kitchen"]);
const top = (p: Piece) => p.elevation + p.height;
const fits = (l: AreaLayout) => !l.checks.some((c) => !c.ok && ["fit", "depth"].includes(c.id));
const rect = (r: Run, p: Piece) => {
  const [a, b] = [planPoint(r, p.x, 0), planPoint(r, p.x + p.width, p.depth)];
  return { x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), y0: Math.min(a[1], b[1]), y1: Math.max(a[1], b[1]), z0: p.elevation, z1: top(p) };
};

const ROOMS = Array.from({ length: 400 }, (_, i) => room(i));

describe("400 rooms", () => {
  it("no two pieces take the same place, on one wall or on two", () => {
    const bad: string[] = [];
    for (const a of ROOMS) {
      const l = layoutArea(a);
      if (!fits(l)) continue;
      const all = l.runs.flatMap((r) => r.pieces.map((p) => ({ r, p, b: rect(r, p) })));
      for (let i = 0; i < all.length; i++)
        for (let j = i + 1; j < all.length; j++) {
          const [p, q] = [all[i].b, all[j].b];
          // a hood slides between two wall cabinets by a hair, a back panel has no depth
          const o = Math.min(Math.min(p.x1, q.x1) - Math.max(p.x0, q.x0), Math.min(p.y1, q.y1) - Math.max(p.y0, q.y0), Math.min(p.z1, q.z1) - Math.max(p.z0, q.z0));
          if (o > 0.05) bad.push(`${all[i].p.label} and ${all[j].p.label} by ${o.toFixed(1)}: ${say(a)}`);
        }
      for (const { r, p } of all) if (p.x < -0.02 || p.x + p.width > r.length + 0.02) bad.push(`${p.label} past the end of its wall: ${say(a)}`);
    }
    expect(bad).toEqual([]);
  });

  it("what was asked for is there, or the customer is told", () => {
    const bad: string[] = [];
    for (const a of ROOMS) {
      const l = layoutArea(a);
      const has = (kind: Piece["kind"]) => l.runs.some((r) => r.pieces.some((p) => p.kind === kind));
      const told = (id: string) => l.checks.some((c) => !c.ok && c.id === id);
      const want = (id: string, asked: boolean | undefined, there: boolean) => asked && !there && !told(id) && bad.push(`${id}: ${say(a)}`);
      const k = a.kitchen;
      if (k) {
        want("sink", k.appliances.sink, has("sink-base"));
        want("range", k.appliances.range, has("range"));
        want("fridge", k.appliances.fridge, has("fridge"));
        want("dw", k.appliances.dishwasher, has("dishwasher"));
        want("island", !!k.island, l.runs.some((r) => r.island));
        want("tall", k.tallUnits > 0, l.runs.flatMap((r) => r.pieces).filter((p) => p.kind === "tall").length >= k.tallUnits);
      }
      if (a.closet && fits(l)) want("hanging", true, has("closet-hang") || Math.max(...a.closet.walls) < 40);
    }
    expect(bad).toEqual([]);
  });

  it("the drawing and the 3D show the same fronts: every handle in the same place", async () => {
    const mat = new THREE.MeshBasicMaterial();
    const surface = { mat, tile: [60, 60] };
    const bad = new Map<string, string>();
    for (const a of ROOMS) {
      const l = layoutArea(a);
      if (!fits(l)) continue;
      const { content } = await buildArea({ lib: { common: () => mat, shaded: () => mat }, front: surface, stone: surface, hw: mat, hwStyle: "brass", faucet: mat, door: "slab", layout: l, splash: "none", rand: () => 0.5 } as unknown as Ctx);
      for (const [ri, run] of l.runs.entries()) {
        const real: Array<[number, number]> = [];
        const solids: THREE.Box3[] = [];
        for (const g of content.children.filter((c) => c.userData.run === ri)) {
          g.position.set(0, 0, 0);
          g.rotation.set(0, 0, 0);
          g.updateMatrixWorld(true);
          g.traverse((o) => {
            if (!(o as THREE.Mesh).isMesh) return;
            const b = new THREE.Box3().setFromObject(o);
            solids.push(b);
            if (o.name !== "pull") return;
            const c = b.getCenter(new THREE.Vector3());
            real.push([c.x, c.y]);
          });
        }
        const svg = elevationSvg(l, ri, { area: a, width: 1000, materials: DEFAULT_MATERIALS });
        const drawn = [...svg.matchAll(/data-pull="([-\d.]+),([-\d.]+)"/g)].map((m): [number, number] => [Number(m[1]), Number(m[2])]);
        const near = (v: [number, number], list: Array<[number, number]>) => list.some((w) => Math.abs(w[0] - v[0]) < 4 && Math.abs(w[1] - v[1]) < 8);
        const at = (v: [number, number]) => run.pieces.find((p) => v[0] >= p.x - 0.5 && v[0] <= p.x + p.width + 0.5 && v[1] >= p.elevation && v[1] <= top(p));
        for (const v of drawn) if (!near(v, real)) bad.set(`only drawn: ${a.kind} ${at(v)?.kind}`, `${at(v)?.label} at ${v} ${say(a)}`);
        for (const v of real) if (!near(v, drawn)) bad.set(`only in 3D: ${a.kind} ${at(v)?.kind}`, `${at(v)?.label} at ${v.map((x) => x.toFixed(1))} ${say(a)}`);
        for (const p of run.pieces) {
          // something stands where the layout put the piece, over its whole width
          let covered = 0;
          for (let x = p.x + 0.5; x < p.x + p.width; x++) if (solids.some((b) => b.min.x <= x && b.max.x >= x && b.max.y > p.elevation + 0.5 && b.min.y < top(p) - 0.5 && b.max.z > 0.2 && b.min.z < p.depth)) covered++;
          if (covered < p.width - 2) bad.set(`missing in 3D: ${a.kind} ${p.kind}`, `${p.label} ${covered} of ${p.width} ${say(a)}`);
          // the second leaf of a lazy susan folds on the first: one handle on the pair
          if (p.appliance || !(p.doors || p.drawers) || p.label.startsWith("LS")) continue;
          const n = real.filter((v) => at(v) === p).length;
          if (n !== p.doors + p.drawers) bad.set(`priced ${a.kind} ${p.kind} ${p.doors}+${p.drawers}, shown ${n}`, `${p.label} ${say(a)}`);
        }
        if (drawn.length !== real.length) bad.set(`count ${a.kind}`, `${drawn.length} drawn, ${real.length} in 3D, run ${ri}, ${run.pieces.map((p) => p.label).join(" ")} ${say(a)}`);
      }
    }
    if (process.env.SHOW) console.log([...bad].map(([k, v]) => `${k}: ${v}`).join("\n"));
    expect([...bad].map(([k, v]) => `${k}: ${v}`)).toEqual([]);
  }, 60000);
});
