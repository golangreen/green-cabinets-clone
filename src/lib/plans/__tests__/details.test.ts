// Small things a cabinet maker sees at once: island widths, the stove in a corner, the front over a sink bowl, titles, hood pipe, fridge panel.
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { defaultKitchen, layoutArea } from "@plans/layout.ts";
import { takeoff } from "@plans/takeoff.ts";
import { DEFAULT_MATERIALS } from "@plans/catalog.ts";
import type { Area, KitchenSpec, VanitySpec } from "@plans/types.ts";
import { drawingTitle, elevationSvg, planSvg } from "../drawings";
import { buildArea } from "../render3d/build";
import type { Ctx } from "../render3d/parts";

const kitchen = (over: Partial<KitchenSpec>): Area => ({ id: "k", kind: "kitchen", name: "Kitchen", kitchen: { ...defaultKitchen(), island: undefined, tallUnits: 0, ...over } });
const mat = new THREE.MeshBasicMaterial();
const surface = { mat, tile: [60, 60] };
const scene = (a: Area) => buildArea({ lib: { common: () => mat, shaded: () => mat }, front: surface, stone: surface, hw: mat, hwStyle: "brass", faucet: mat, door: "slab", layout: layoutArea(a), splash: "none", rand: () => 0.5 } as unknown as Ctx);

describe("island cabinets", () => {
  it("are all the same width, whatever the length", () => {
    for (let length = 48; length <= 132; length += 6) {
      const l = layoutArea(kitchen({ shape: "one-wall", walls: [240], island: { length, depth: 40, seats: true } }));
      const isl = l.runs.find((r) => r.island)!;
      const w = isl.pieces.map((p) => p.width);
      expect([length, Math.max(...w) - Math.min(...w) < 0.03]).toEqual([length, true]);
      expect(w.reduce((a, b) => a + b, 0)).toBeCloseTo(isl.length, 1);
      expect(Math.max(...w)).toBeLessThanOrEqual(36);
      expect(isl.pieces.some((p) => p.kind === "filler")).toBe(false);
    }
    const eight = layoutArea(kitchen({ shape: "one-wall", walls: [240], island: { length: 96, depth: 40, seats: true } })).runs.find((r) => r.island)!;
    expect(eight.pieces.map((p) => p.label)).toEqual(["B32", "B32", "B32"]);
  });
});

describe("bar cabinets", () => {
  it("are all the same width, front and back", () => {
    for (const length of [72, 84, 96, 120]) {
      const l = layoutArea({ id: "r", kind: "bar", name: "Bar", bar: { length, backBar: true, seats: true } });
      for (const run of l.runs) {
        const w = run.pieces.filter((p) => p.elevation < 1).map((p) => p.width);
        expect([length, run.id, new Set(w).size]).toEqual([length, run.id, 1]);
      }
    }
  });
});

describe("the stove beside an inside corner", () => {
  it("has counter on both sides when there is room", () => {
    for (const [walls, island] of [[[180, 84], undefined], [[144, 84], undefined], [[168, 108], undefined]] as Array<[number[], KitchenSpec["island"]]>) {
      const l = layoutArea(kitchen({ shape: "L", walls, island }));
      const run = l.runs.find((r) => r.pieces.some((p) => p.kind === "range"))!;
      const p = run.pieces.find((q) => q.kind === "range")!;
      // the corner is at the start of the first wall and at the end of the second
      const gap = run.index === 0 ? p.x - 24 : run.length - p.x - p.width - 24;
      expect([walls.join(), gap >= 12]).toEqual([walls.join(), true]);
    }
  });

  it("is only a tie breaker: it never costs a planning miss", () => {
    for (const walls of [[114, 168], [108, 168], [120, 168]]) {
      const l = layoutArea(kitchen({ shape: "L", walls, island: undefined }));
      expect([walls.join(), l.checks.filter((c) => !c.ok).map((c) => c.id)]).toEqual([walls.join(), []]);
    }
  });
});

describe("a standing vanity", () => {
  const vanity = (v: Partial<VanitySpec>): Area => ({ id: "v", kind: "vanity", name: "Vanity", vanity: { width: 30, depth: 21, sinks: 1, mount: "standing", ...v } });
  const names = async (a: Area) => {
    const out: string[] = [];
    (await scene(a)).content.traverse((o) => o.name && out.push(o.name));
    return out;
  };

  it("has a fixed front over the bowl: no drawer, no handle, and it is not priced as one", async () => {
    for (const [v, sinks] of [[{}, 1], [{ width: 48 }, 1], [{ width: 72, sinks: 2 as const }, 2]] as Array<[Partial<VanitySpec>, number]>) {
      const a = vanity(v);
      const l = layoutArea(a);
      const bowl = l.runs[0].pieces.filter((p) => p.fixedFront);
      expect(bowl).toHaveLength(sinks);
      for (const p of bowl) expect(p.drawers).toBe(0);
      const handles = l.runs[0].pieces.reduce((t, p) => t + p.doors + p.drawers, 0);
      expect(takeoff({ version: 1, materials: DEFAULT_MATERIALS, areas: [a] }).find((x) => x.key === "hardware-ea")!.qty).toBe(handles);
      expect((await names(a)).filter((x) => x === "pull")).toHaveLength(handles);
      const svg = elevationSvg(l, 0, { area: a, width: 900, materials: DEFAULT_MATERIALS });
      expect((svg.match(/data-pull/g) || []).length).toBe(handles);
      expect(svg).toContain("data-fixed");
    }
  });

  it("a wall hung one keeps its two drawers around the pipes", () => {
    expect(layoutArea(vanity({ mount: "floating" })).runs[0].pieces.map((p) => [p.drawers, p.fixedFront])).toEqual([[2, undefined]]);
  });
});

describe("drawing titles", () => {
  it("never say a word twice", () => {
    expect(drawingTitle("Closet", "Closet")).toBe("Closet");
    expect(drawingTitle("Built-in", "Built-in")).toBe("Built-in");
    expect(drawingTitle("Bathroom vanity", "Vanity")).toBe("Bathroom vanity");
    expect(drawingTitle("Wall paneling", "Paneling")).toBe("Wall paneling");
    expect(drawingTitle("Closet 2", "Closet")).toBe("Closet 2");
    expect(drawingTitle("Bar", "Back bar")).toBe("Back bar");
    expect(drawingTitle("Bar", "Bar")).toBe("Bar");
    expect(drawingTitle("Kitchen", "Wall A")).toBe("Kitchen, wall A");
    expect(drawingTitle("Media wall", "Built-in")).toBe("Media wall, built-in");
    expect(drawingTitle("", "Island")).toBe("Island");
    const a: Area = { id: "c", kind: "closet", name: "Closet", closet: { type: "reach-in", walls: [72], height: 84, doors: true } };
    expect(elevationSvg(layoutArea(a), 0, { area: a })).toContain("<title>Closet, front view</title>");
  });
});

describe("hood and fridge panel", () => {
  it("the hood's pipe ends at the ceiling in the drawing and in 3D", async () => {
    for (const ceiling of [96, 108, 120]) {
      const a = kitchen({ shape: "L", walls: [144, 108], ceiling });
      const l = layoutArea(a);
      const i = l.runs.findIndex((r) => r.pieces.some((p) => p.kind === "hood"));
      expect(elevationSvg(l, i, { area: a })).toContain(`data-pipe="${ceiling}"`);
      const { content } = await scene(a);
      const top = new THREE.Box3().setFromObject(content).max.y;
      expect(top).toBeCloseTo(ceiling, 1);
    }
  });

  it("the panel beside the fridge is as deep as the cabinet over it, 24 in, on the plan and in 3D", async () => {
    const a = kitchen({ shape: "L", walls: [144, 108] });
    const l = layoutArea(a);
    const run = l.runs.find((r) => r.pieces.some((p) => p.kind === "fridge"))!;
    const over = run.pieces.find((p) => p.kind === "wall" && p.depth > 12)!;
    expect(over.depth).toBe(24);
    for (const p of run.pieces.filter((q) => q.kind === "end-panel")) expect(p.depth).toBe(24);
    const deep = [...planSvg(l, { area: a }).matchAll(/data-end="([\d.]+)"/g)].map((m) => Number(m[1]));
    expect(deep.length).toBeGreaterThan(0);
    expect(Math.max(...deep)).toBe(24);
    const { content } = await scene(a);
    const panels: number[] = [];
    content.traverse((o) => {
      if (o.name !== "end-board") return;
      const b = new THREE.Box3().setFromObject(o);
      panels.push(Math.max(b.max.x - b.min.x, b.max.z - b.min.z));
    });
    expect(panels.length).toBeGreaterThan(0);
    expect(Math.max(...panels)).toBeCloseTo(24, 1);
  });
});

describe("bar stools", () => {
  const stools = async (a: Area) => {
    let n = 0;
    (await scene(a)).content.traverse((o) => (n += o.name === "stool" ? 1 : 0));
    return n;
  };
  const top = (length: number, depth: number, seats: boolean) => ({ length, depth, seats });

  it("stand only where the customer asked for seats, however deep the top is", async () => {
    const island = (seats: boolean) => kitchen({ shape: "L", walls: [180, 144], island: top(72, 40, seats) });
    const peninsula = (seats: boolean) => kitchen({ shape: "L", walls: [132, 120], island: undefined, peninsula: top(60, 40, seats) });
    const bar = (seats: boolean): Area => ({ id: "r", kind: "bar", name: "Bar", bar: { length: 108, backBar: true, seats } });
    expect([await stools(island(false)), await stools(peninsula(false)), await stools(bar(false))]).toEqual([0, 0, 0]);
    expect([await stools(island(true)), await stools(peninsula(true)), await stools(bar(true))]).toEqual([2, 2, 4]);
  });
});
