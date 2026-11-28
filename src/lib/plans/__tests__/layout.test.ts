import { describe, expect, it } from "vitest";
import { fillWidths, layoutArea, defaultKitchen, cabinetPieces } from "@plans/layout.ts";
import type { Area, AreaLayout } from "@plans/types.ts";

const kitchen = (over: Partial<NonNullable<Area["kitchen"]>> = {}): Area => ({
  id: "k1",
  kind: "kitchen",
  name: "Kitchen",
  kitchen: { ...defaultKitchen(), ...over },
});

function noOverlaps(layout: AreaLayout) {
  for (const run of layout.runs) {
    // floor pieces, then everything hung on the wall (wall cabinets, hood, fillers), never overlap
    for (const band of [run.pieces.filter((p) => p.elevation < 1), run.pieces.filter((p) => p.elevation >= 1)]) {
      const sorted = [...band].sort((a, b) => a.x - b.x);
      for (let i = 1; i < sorted.length; i++) expect(sorted[i].x).toBeGreaterThanOrEqual(sorted[i - 1].x + sorted[i - 1].width - 0.01);
    }
    for (const p of run.pieces) {
      expect(p.width).toBeGreaterThan(0);
      expect(p.x).toBeGreaterThanOrEqual(-0.01);
      expect(p.x + p.width).toBeLessThanOrEqual(run.length + 0.01);
    }
  }
}

describe("fillWidths", () => {
  it("uses standard widths and a small filler", () => {
    for (const len of [9, 10, 30, 37, 61, 96, 120, 143.5, 200]) {
      const { widths, filler } = fillWidths(len);
      for (const w of widths) {
        expect(w % 3).toBe(0);
        expect(w).toBeGreaterThanOrEqual(9);
        expect(w).toBeLessThanOrEqual(36);
      }
      expect(filler).toBeGreaterThanOrEqual(0);
      expect(filler).toBeLessThan(3);
      expect(widths.reduce((s, w) => s + w, 0) + filler).toBeCloseTo(len, 2);
    }
  });
});

describe("kitchen layout", () => {
  for (const shape of ["one-wall", "L", "U", "galley"] as const) {
    it(`${shape}: places every appliance without overlaps`, () => {
      const walls = shape === "one-wall" ? [168] : shape === "L" ? [144, 108] : shape === "U" ? [96, 132, 96] : [144, 120];
      const l = layoutArea(kitchen({ shape, walls }));
      noOverlaps(l);
      const kinds = l.runs.flatMap((r) => r.pieces.map((p) => p.kind));
      for (const k of ["sink-base", "dishwasher", "range", "fridge"]) expect(kinds).toContain(k);
      // a full layout passes the main NKBA checks
      const failed = l.checks.filter((c) => !c.ok).map((c) => c.id);
      expect(failed.filter((f) => ["sink", "range", "fridge", "dw"].includes(f))).toEqual([]);
    });
  }

  it("L kitchen base run counts the corner once (A + B - 24)", () => {
    const l = layoutArea(kitchen({ shape: "L", walls: [144, 108], appliances: { sink: false, dishwasher: false, range: false, fridge: false, hood: false } }));
    const base = cabinetPieces(l).filter(({ piece }) => piece.elevation === 0).reduce((s, { piece }) => s + piece.width, 0);
    expect(base).toBeCloseTo(144 + 108 - 24, 1);
  });

  it("island is a free-standing run with both ends finished", () => {
    const l = layoutArea(kitchen({ island: { length: 96, depth: 40, seats: true } }));
    const isl = l.runs.find((r) => r.island)!;
    expect(isl).toBeTruthy();
    expect(isl.length).toBe(96);
    expect(isl.finishedEnds).toEqual(["start", "end"]);
    expect(isl.counter?.depth).toBe(40);
  });

  it("uppers skip the range (hood) and sit 18 in above the counter", () => {
    const l = layoutArea(kitchen({ shape: "one-wall", walls: [168] }));
    const run = l.runs[0];
    const range = run.pieces.find((p) => p.kind === "range")!;
    const walls = run.pieces.filter((p) => p.kind === "wall" && p.elevation === 54);
    for (const w of walls) expect(w.x + w.width <= range.x + 0.01 || w.x >= range.x + range.width - 0.01).toBe(true);
    expect(run.pieces.some((p) => p.kind === "hood")).toBe(true);
  });
});

describe("other areas", () => {
  it("vanity, closet, paneling, builtin, bar all lay out", () => {
    const areas: Area[] = [
      { id: "v", kind: "vanity", name: "Vanity", vanity: { width: 48, depth: 21, sinks: 1, mount: "floating" } },
      { id: "c", kind: "closet", name: "Closet", closet: { type: "walk-in", walls: [72, 96, 72], height: 84, doors: false } },
      { id: "p", kind: "paneling", name: "Wall", paneling: { length: 144, height: 96, style: "shaker" } },
      { id: "b", kind: "builtin", name: "Shelves", builtin: { type: "media", length: 120, height: 96, depth: 16 } },
      { id: "r", kind: "bar", name: "Bar", bar: { length: 120, backBar: true, seats: true } },
    ];
    for (const a of areas) {
      const l = layoutArea(a);
      expect(l.runs.length).toBeGreaterThan(0);
      expect(l.runs[0].pieces.length).toBeGreaterThan(0);
      noOverlaps(l);
    }
  });
});
