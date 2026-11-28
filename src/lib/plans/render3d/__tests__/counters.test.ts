import { describe, expect, it } from "vitest";
import { defaultKitchen, layoutArea } from "@plans/layout.ts";
import type { Area } from "@plans/types.ts";
import { counterSegments, planToRun, runToPlan, type CounterSeg } from "../counters";

const kitchen = (over: Partial<NonNullable<Area["kitchen"]>>): Area => ({ id: "k", kind: "kitchen", name: "Kitchen", kitchen: { ...defaultKitchen(), ...over } });

function planRect(layout: ReturnType<typeof layoutArea>, s: CounterSeg) {
  const run = layout.runs[s.run];
  const pts = [runToPlan(run, s.x0, s.z0), runToPlan(run, s.x1, s.z0), runToPlan(run, s.x0, s.z1), runToPlan(run, s.x1, s.z1)];
  return { x0: Math.min(...pts.map((p) => p[0])), x1: Math.max(...pts.map((p) => p[0])), y0: Math.min(...pts.map((p) => p[1])), y1: Math.max(...pts.map((p) => p[1])) };
}

function noOverlap(layout: ReturnType<typeof layoutArea>, segs: CounterSeg[]) {
  const rects = segs.map((s) => planRect(layout, s));
  for (let i = 0; i < rects.length; i++)
    for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i];
      const b = rects[j];
      const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
      const oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
      expect(ox <= 0.01 || oy <= 0.01).toBe(true);
    }
}

describe("runToPlan / planToRun", () => {
  it("round-trips for every run angle", () => {
    for (const angle of [0, 90, 180, 270]) {
      const run = { origin: [30, 40] as [number, number], angle };
      const [px, py] = runToPlan(run, 12, 7);
      const [X, Z] = planToRun(run, px, py);
      expect(X).toBeCloseTo(12, 9);
      expect(Z).toBeCloseTo(7, 9);
    }
  });
});

describe("counterSegments", () => {
  it("L kitchen: the corner is covered once (no overlapping slabs)", () => {
    const layout = layoutArea(kitchen({ shape: "L", walls: [156, 120] }));
    const segs = counterSegments(layout);
    noOverlap(layout, segs);
    // the plan corner square (0..25 x 0..25) is covered by some slab
    const rects = segs.map((s) => planRect(layout, s));
    expect(rects.some((r) => r.x0 <= 1 && r.y0 <= 1 && r.x1 >= 24 && r.y1 >= 24)).toBe(true);
  });

  it("U kitchen: both corners covered once", () => {
    const layout = layoutArea(kitchen({ shape: "U", walls: [120, 156, 120] }));
    const segs = counterSegments(layout);
    noOverlap(layout, segs);
  });

  it("stops at a freestanding range", () => {
    const layout = layoutArea(kitchen({ shape: "one-wall", walls: [168] }));
    const range = layout.runs[0].pieces.find((p) => p.kind === "range")!;
    const segs = counterSegments(layout);
    for (const s of segs) {
      const over = Math.min(s.x1, range.x + range.width) - Math.max(s.x0, range.x);
      expect(over).toBeLessThanOrEqual(0.01);
    }
    expect(segs.length).toBeGreaterThanOrEqual(2);
  });

  it("runs past finished ends and puts the sink cut over the sink base", () => {
    const layout = layoutArea(kitchen({ shape: "one-wall", walls: [168] }));
    const segs = counterSegments(layout);
    const sink = layout.runs[0].pieces.find((p) => p.kind === "sink-base")!;
    const cut = segs.flatMap((s) => s.sinks)[0];
    expect(cut.cx).toBeCloseTo(sink.x + sink.width / 2, 6);
    expect(cut.w).toBeLessThan(sink.width);
    const owner = segs.find((s) => s.sinks.length)!;
    expect(cut.cz - cut.d / 2).toBeGreaterThan(owner.z0 + 2); // room for the faucet
    expect(cut.cz + cut.d / 2).toBeLessThan(owner.z1 - 2);
    // the top runs past a finished end panel (whichever end has counter; the fridge may take the other)
    const run0 = layout.runs[0];
    const pastStart = Math.min(...segs.map((s) => s.x0)) < 0;
    const pastEnd = Math.max(...segs.map((s) => s.x1)) > run0.length;
    expect(pastStart || pastEnd).toBe(true);
  });

  it("island: seating overhang on the back, a 1 in front overhang (the walkway is measured to it)", () => {
    const layout = layoutArea(kitchen({ shape: "L", walls: [156, 120], island: { length: 96, depth: 40, seats: true } }));
    const idx = layout.runs.findIndex((r) => r.island);
    const s = counterSegments(layout).find((x) => x.run === idx)!;
    expect(s.z1).toBeCloseTo(24 + 1, 6);
    expect(s.z1 - s.z0).toBeCloseTo(40, 6);
    expect(-s.z0).toBeGreaterThan(10);
    expect(s.base).toBeCloseTo(34.5, 6);
  });

  it("vanity: one cut per sink, the counter sits on the floating box", () => {
    const single = layoutArea({ id: "v", kind: "vanity", name: "Vanity", vanity: { width: 48, depth: 21, sinks: 1, mount: "floating" } });
    const segs = counterSegments(single);
    expect(segs).toHaveLength(1);
    expect(segs[0].sinks).toHaveLength(1);
    expect(segs[0].sinks[0].cx).toBeCloseTo(24, 6);
    expect(segs[0].base).toBeCloseTo(34.5, 6);
    const dbl = layoutArea({ id: "v2", kind: "vanity", name: "Vanity", vanity: { width: 72, depth: 22, sinks: 2, mount: "standing" } });
    expect(counterSegments(dbl)[0].sinks).toHaveLength(2);
  });
});

describe("slabWindow (one continuous slab per counter piece)", () => {
  const rnd = () => 0.5;
  it("fits the whole piece inside one copy of the photo, enlarging it when needed", async () => {
    const { slabWindow } = await import("../build");
    for (const [len, depth, tile] of [
      [156, 25.5, [120, 60]],
      [48, 22, [120, 60]],
      [300, 25.5, [48, 32]],
      [96, 42, [48, 48]],
    ] as Array<[number, number, [number, number]]>) {
      const w = slabWindow(len, depth, tile, rnd);
      const along = w.turn ? tile[1] : tile[0];
      const across = w.turn ? tile[0] : tile[1];
      const [ou, ov] = w.offset;
      const [oA, oD] = w.turn ? [ov, ou] : [ou, ov];
      expect(w.scale).toBeGreaterThanOrEqual(1);
      expect(oA).toBeGreaterThanOrEqual(0);
      expect(oD).toBeGreaterThanOrEqual(0);
      expect(oA + len / w.scale).toBeLessThanOrEqual(along + 1e-6);
      expect(oD + depth / w.scale).toBeLessThanOrEqual(across + 1e-6);
    }
  });
  it("turns a portrait photo along a long piece", async () => {
    const { slabWindow } = await import("../build");
    expect(slabWindow(156, 25, [40, 80], rnd).turn).toBe(true);
    expect(slabWindow(156, 25, [80, 40], rnd).turn).toBe(false);
  });
});
