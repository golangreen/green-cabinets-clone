import { describe, expect, it } from "vitest";
import { seamless } from "../seamless";

/** Pale pebbles on dark gaps, the way a slab of agate slices looks. */
function pebbles(w: number, h: number) {
  const px = new Uint8ClampedArray(w * h * 4);
  const at = Array.from({ length: 90 }, (_, i) => [((i * 0.61803) % 1) * w, ((i * 0.7548 + 0.13) % 1) * h, 90 + ((i * 47) % 150)]);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const d = at.map(([cx, cy, c]) => [Math.hypot(x - cx, y - cy), c]).sort((a, b) => a[0] - b[0]);
      const v = d[1][0] - d[0][0] < 2 ? 20 : d[0][1];
      px.set([v, v, v, 255], (y * w + x) * 4);
    }
  return px;
}
const edge = (px: Uint8ClampedArray, w: number, h: number, side: "x" | "y") => {
  let s = 0;
  const n = side === "x" ? h : w;
  for (let i = 0; i < n; i++) {
    const a = side === "x" ? i * w : i;
    const b = side === "x" ? i * w + w - 1 : (h - 1) * w + i;
    s += Math.abs(px[a * 4] - px[b * 4]);
  }
  return s / n;
};
const inside = (px: Uint8ClampedArray, w: number, h: number) => {
  let s = 0;
  for (let y = 0; y < h; y++) for (let x = 1; x < w; x++) s += Math.abs(px[(y * w + x) * 4] - px[(y * w + x - 1) * 4]);
  return s / (h * (w - 1));
};

describe("seamless", () => {
  const w = 120;
  const h = 100;
  const src = pebbles(w, h);
  const out = seamless(src, w, h, 24);

  it("two copies side by side, or one over the other, meet with no line", () => {
    expect(edge(src, w, h, "x")).toBeGreaterThan(inside(src, w, h) * 3); // the photo by itself shows one
    expect(edge(out.px, out.w, out.h, "x")).toBeLessThan(inside(out.px, out.w, out.h) * 1.7);
    expect(edge(out.px, out.w, out.h, "y")).toBeLessThan(inside(out.px, out.w, out.h) * 1.7);
  });
  it("gives up only the overlap, and leaves the middle of the photo as it was", () => {
    expect([out.w, out.h]).toEqual([w - 24, h - 24]);
    for (const [x, y] of [[40, 40], [90, 70], [60, 30]]) expect(out.px[(y * out.w + x) * 4]).toBe(src[(y * w + x) * 4]);
  });
});
