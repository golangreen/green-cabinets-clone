import { describe, expect, it } from "vitest";
import { autoTags, boxToRect, cropRect, fadeGray, fitSize, kindColor, placeTags, tagSize, type Rect } from "../markup";

const overlap = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe("boxToRect", () => {
  it("maps a [ymin, xmin, ymax, xmax] 0..1000 box to pixels", () => {
    expect(boxToRect([100, 200, 300, 600], 2000, 1000)).toEqual({ x: 400, y: 100, w: 800, h: 200 });
  });
  it("fixes swapped corners and clamps to the image", () => {
    expect(boxToRect([300, 600, 100, 200], 2000, 1000)).toEqual({ x: 400, y: 100, w: 800, h: 200 });
    expect(boxToRect([-50, -10, 1200, 1100], 1000, 500)).toEqual({ x: 0, y: 0, w: 1000, h: 500 });
  });
});

describe("cropRect", () => {
  it("pads around the box", () => {
    const r = cropRect([400, 400, 600, 600], 1000, 1000, 50, 0);
    expect(r).toEqual({ x: 350, y: 350, w: 300, h: 300 });
  });
  it("keeps small areas at a minimum span for context", () => {
    const r = cropRect([500, 500, 510, 510], 1000, 1000, 0, 200);
    expect(r.w).toBe(200);
    expect(r.h).toBe(200);
    expect(r.x + r.w / 2).toBeCloseTo(505, 0);
  });
  it("slides back inside the image at the edges, keeping its size", () => {
    const r = cropRect([0, 950, 100, 1000], 1000, 800, 40, 160);
    expect(r.x + r.w).toBeLessThanOrEqual(1000);
    expect(r.y).toBe(0);
    expect(r.w).toBe(160);
  });
});

describe("placeTags", () => {
  it("puts a lone tag in the middle of its box", () => {
    const [p] = placeTags([{ rect: { x: 100, y: 100, w: 200, h: 100 }, w: 40, h: 30 }], { w: 1000, h: 1000 });
    expect(p).toEqual({ x: 200, y: 150 });
  });

  it("never overlaps tags and keeps them inside the image", () => {
    // many boxes stacked on the same spot, some at the edges
    const items = [
      ...Array.from({ length: 8 }, () => ({ rect: { x: 480, y: 480, w: 40, h: 40 }, w: 44, h: 30 })),
      { rect: { x: 0, y: 0, w: 10, h: 10 }, w: 44, h: 30 },
      { rect: { x: 990, y: 990, w: 10, h: 10 }, w: 60, h: 30 },
      { rect: { x: 0, y: 980, w: 1000, h: 20 }, w: 44, h: 30 },
    ];
    const pos = placeTags(items, { w: 1000, h: 1000 }, 4);
    const rects = pos.map((p, i) => ({ x: p.x - items[i].w / 2, y: p.y - items[i].h / 2, w: items[i].w, h: items[i].h }));
    for (const r of rects) {
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(1000);
      expect(r.y + r.h).toBeLessThanOrEqual(1000);
    }
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) expect(overlap(rects[i], rects[j])).toBe(false);
  });

  it("prefers a spot on its own box when the middle is taken", () => {
    const big = { x: 100, y: 100, w: 400, h: 300 };
    const pos = placeTags(
      [
        { rect: big, w: 40, h: 30 },
        { rect: big, w: 40, h: 30 },
      ],
      { w: 1000, h: 1000 },
    );
    const second = pos[1];
    expect(second.x).toBeGreaterThan(big.x);
    expect(second.x).toBeLessThan(big.x + big.w);
    expect(second.y).toBeGreaterThan(big.y);
    expect(second.y).toBeLessThan(big.y + big.h);
  });
});

describe("tags and colors", () => {
  it("sizes round tags and pills", () => {
    const one = tagSize("A", 20);
    expect(one.w).toBe(one.h);
    const long = tagSize("D12", 20);
    expect(long.w).toBeGreaterThan(long.h);
  });
  it("auto-letters marks with no tag", () => {
    expect(autoTags([{ tag: "", kind: "kitchen", box: [0, 0, 1, 1] }, { tag: "K1", kind: "bar", box: [0, 0, 1, 1] }, { tag: " ", kind: "vanity", box: [0, 0, 1, 1] }])).toEqual(["A", "K1", "B"]);
  });
  it("fades to a light grey like plans.py", () => {
    expect(fadeGray(0, 0, 0)).toBe(140);
    expect(fadeGray(255, 255, 255)).toBe(255);
    expect(fadeGray(255, 0, 0)).toBe(Math.round(0.299 * 255 * 0.45 + 255 * 0.55));
  });
  it("never upscales and keeps the aspect", () => {
    expect(fitSize(4000, 2000, 1000)).toEqual({ w: 1000, h: 500, s: 0.25 });
    expect(fitSize(600, 400, 1000)).toEqual({ w: 600, h: 400, s: 1 });
  });
  it("has a color for every area kind, none of them green", () => {
    for (const kind of ["kitchen", "vanity", "closet", "paneling", "builtin", "bar"] as const) {
      const m = kindColor(kind).match(/rgb\((\d+), (\d+), (\d+)\)/)!;
      const [r, g, b] = m.slice(1).map(Number);
      expect(g > r + 20 && g > b + 20).toBe(false);
    }
  });
});
