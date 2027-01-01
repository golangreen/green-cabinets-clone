import { describe, expect, it } from "vitest";
import { balance, type LitFacing } from "../light";
import { spread } from "../progressive";
import { photoTile, stoneSheet } from "../materials";

const run = (n: [number, number], length = 120): LitFacing => ({ n, length });
/** Light on a door that faces `n`. */
const onDoor = (b: ReturnType<typeof balance>, n: [number, number]) => b.dome + b.window * Math.max(0, b.dir[0] * n[0] + b.dir[2] * n[1]);

describe("balance", () => {
  const cases: Array<[string, LitFacing[], [number, number]]> = [
    ["one wall", [run([0, 1], 168)], [0.5, 0.87]],
    ["L", [run([0, 1], 156), run([1, 0])], [0.6, 0.8]],
    ["U", [run([0, 1], 156), run([1, 0]), run([-1, 0])], [0, 1]],
    ["galley", [run([0, 1], 144), run([0, -1], 132)], [1, 0]],
  ];
  for (const [name, walls, cam] of cases)
    it(`${name}: every wall gets the same light as the photo was made for, within 8 percent`, () => {
      const b = balance(walls, cam);
      const mean = walls.reduce((s, f) => s + onDoor(b, f.n) * f.length, 0) / walls.reduce((s, f) => s + f.length, 0);
      expect(mean).toBeCloseTo(0.84, 2);
      for (const f of walls) expect(Math.abs(onDoor(b, f.n) / 0.84 - 1)).toBeLessThan(0.1);
    });

  it("the window shines down from the far side of the camera, and a countertop gets more light than a door", () => {
    const b = balance([run([0, 1], 168)], [0.5, 0.87]);
    expect(b.dir[1]).toBeGreaterThan(0.3);
    expect(b.dir[0]).toBeLessThan(0);
    expect(b.top).toBeGreaterThan(0.84);
  });
});

describe("spread", () => {
  it("covers the square evenly, from the first few on", () => {
    const pts = Array.from({ length: 24 }, (_, i) => spread(i));
    for (const k of [0, 1] as const) {
      const mean = pts.reduce((s, p) => s + p[k], 0) / pts.length;
      expect(Math.abs(mean - 0.5)).toBeLessThan(0.07);
      for (let q = 0; q < 4; q++) expect(pts.filter((p) => Math.floor(p[k] * 4) === q).length).toBeGreaterThanOrEqual(4);
    }
  });
});

describe("photoTile", () => {
  it("agate slices are a hand wide, not a foot", () => {
    expect(photoTile("mineral", 512, 512)).toEqual([28, 28]);
    expect(photoTile("mineral", 1024, 492)[0]).toBe(120); // a whole slab is a whole slab
    expect(photoTile("mineral", 492, 1024)[1]).toBe(120); // also when its photo stands up (Grey Agate)
    expect(photoTile("stone", 512, 512)).toEqual([48, 48]);
  });
  it("a long counter repeats the agate at its real size, and never stretches it", async () => {
    const { slabWindow } = await import("../build");
    const sheet = stoneSheet("mineral", photoTile("mineral", 512, 512));
    for (const [len, depth] of [[144, 25.5], [300, 25.5], [96, 42], [24, 60]]) expect(slabWindow(len, depth, sheet, () => 0.5).scale).toBe(1);
    // a whole slab, and every other stone, stays one piece of one photo
    expect(stoneSheet("mineral", [120, 57])).toEqual([120, 57]);
    expect(stoneSheet("stone", [48, 48])).toEqual([48, 48]);
  });
  it("a veneer sheet is 44 x 110 in, a chip 24 in, a whole slab 120 in", () => {
    const [w, h] = photoTile("panel", 1000, 2500);
    expect(w).toBe(44);
    expect(h).toBeCloseTo(110, 6);
    expect(photoTile("panel", 800, 800)).toEqual([24, 24]);
    expect(photoTile("stone", 1200, 600)).toEqual([120, 60]);
    expect(photoTile("stone", 600, 600)).toEqual([48, 48]);
  });
});
