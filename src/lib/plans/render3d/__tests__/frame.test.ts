import { describe, expect, it } from "vitest";
import { angleDirection, boxCorners, easeInOut, fitLevel, fitToPoints, frameView, frontDirection, insideView, lensFor, orthoFit, EYE_HEIGHT, LOW_EYE_HEIGHT, type Facing, type Framing, type RunSpace, type Vec3 } from "../frame";

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: Vec3): Vec3 => {
  const l = Math.hypot(...a);
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** Project points with a pinhole camera built from a framing; returns normalized screen coords (-1..1). */
function project(f: Framing, aspect: number, pts: Vec3[]) {
  const fwd = norm(sub(f.target, f.position));
  let r = cross(fwd, f.up);
  r = norm(r);
  const u = norm(cross(r, fwd));
  const tV = Math.tan(((f.fov / 2) * Math.PI) / 180);
  const tH = tV * aspect;
  return pts.map((p) => {
    const q = sub(p, f.position);
    const z = dot(q, fwd);
    // a shifted lens moves the picture window: screen y is measured from the window's center
    return [dot(q, r) / z / tH, dot(q, u) / z / tV - (f.shift || 0), z];
  });
}

const kitchenBox = { min: [0, 0, 0] as Vec3, max: [156, 96, 120] as Vec3 };
const L: Facing[] = [
  { n: [0, 1], dir: [1, 0], length: 156 },
  { n: [1, 0], dir: [0, -1], length: 120 },
];
const oneWall: Facing[] = [{ n: [0, 1], dir: [1, 0], length: 168 }];
const galley: Facing[] = [
  { n: [0, 1], dir: [1, 0], length: 144 },
  { n: [0, -1], dir: [-1, 0], length: 132 },
];
const U: Facing[] = [
  { n: [1, 0], dir: [0, -1], length: 120 },
  { n: [0, 1], dir: [1, 0], length: 156 },
  { n: [-1, 0], dir: [0, 1], length: 120 },
];

describe("fitToPoints", () => {
  it("fits every corner inside the frustum and centers them", () => {
    const pts = boxCorners(kitchenBox);
    for (const aspect of [0.6, 1, 1.5, 2.2]) {
      const back = norm([0.6, 0.3, 0.75]);
      const fit = fitToPoints(pts, [78, 48, 60], back, [0, 1, 0], 40, aspect, 1.08);
      const pos: Vec3 = [fit.target[0] + back[0] * fit.distance, fit.target[1] + back[1] * fit.distance, fit.target[2] + back[2] * fit.distance];
      const s = project({ position: pos, target: fit.target, fov: 40, up: [0, 1, 0] }, aspect, pts);
      const xs = s.map((p) => p[0]);
      const ys = s.map((p) => p[1]);
      for (const p of s) {
        expect(p[2]).toBeGreaterThan(0);
        expect(Math.abs(p[0])).toBeLessThanOrEqual(1 / 1.08 + 1e-3);
        expect(Math.abs(p[1])).toBeLessThanOrEqual(1 / 1.08 + 1e-3);
      }
      // centered: equal room on both sides, and one side touches the margin
      expect(Math.abs(Math.max(...xs) + Math.min(...xs))).toBeLessThan(0.02);
      expect(Math.abs(Math.max(...ys) + Math.min(...ys))).toBeLessThan(0.02);
      expect(Math.max(Math.max(...xs.map(Math.abs)), Math.max(...ys.map(Math.abs)))).toBeGreaterThan(1 / 1.08 - 0.03);
    }
  });
});

describe("frameView", () => {
  it("angle view stands level at eye height, outside the box, looking at it", () => {
    const f = frameView("angle", kitchenBox, { aspect: 1.5, facings: L });
    expect(f.position[1]).toBeCloseTo(EYE_HEIGHT, 6);
    // pitch 0: the camera looks straight ahead, verticals stay vertical
    expect(f.target[1]).toBeCloseTo(EYE_HEIGHT, 6);
    expect(f.position[0]).toBeGreaterThan(kitchenBox.max[0]);
    expect(f.position[2]).toBeGreaterThan(kitchenBox.max[2]);
    const s = project(f, 1.5, boxCorners(kitchenBox));
    for (const p of s) expect(Math.abs(p[0]) <= 1 && Math.abs(p[1]) <= 1).toBe(true);
  });

  it("angle view is centered on the content at any aspect (lens shift does the vertical)", () => {
    for (const aspect of [0.55, 0.7, 1, 1.5, 2, 16 / 10, 4 / 3, 21 / 9]) {
      const f = frameView("angle", kitchenBox, { aspect, facings: L });
      const s = project(f, aspect, boxCorners(kitchenBox));
      const xs = s.map((p) => p[0]);
      const ys = s.map((p) => p[1]);
      expect(Math.abs(Math.max(...xs) + Math.min(...xs))).toBeLessThan(0.03);
      expect(Math.abs(Math.max(...ys) + Math.min(...ys))).toBeLessThan(0.03);
      // and it fills the frame: one side touches the margin
      expect(Math.max(...xs.map(Math.abs), ...ys.map(Math.abs))).toBeGreaterThan(1 / 1.08 - 0.03);
      expect(Math.max(...xs.map(Math.abs), ...ys.map(Math.abs))).toBeLessThanOrEqual(1 / 1.08 + 1e-3);
    }
  });

  it("low pieces get a lower camera", () => {
    const bench = { min: [0, 0, 0] as Vec3, max: [72, 20, 18] as Vec3 };
    const f = frameView("angle", bench, { aspect: 1.5, facings: oneWall });
    expect(f.position[1]).toBeCloseTo(LOW_EYE_HEIGHT, 6);
  });

  it("never puts the camera under the floor", () => {
    for (const v of ["angle", "front", "top"] as const)
      for (const fac of [L, oneWall, galley, U]) {
        const f = frameView(v, kitchenBox, { aspect: 1.4, facings: fac });
        expect(f.position[1]).toBeGreaterThan(0);
      }
  });

  it("front view looks straight at the main run, level, centered", () => {
    const f = frameView("front", kitchenBox, { aspect: 1.5, facings: L });
    const d = norm(sub(f.position, f.target));
    expect(d[2]).toBeGreaterThan(0.999); // main run faces +z
    expect(Math.abs(d[0])).toBeLessThan(0.01);
    expect(Math.abs(d[1])).toBeLessThan(1e-6);
    expect(f.fov).toBeLessThan(30);
    expect(Math.abs(f.shift || 0)).toBeLessThan(0.05);
  });

  it("top view looks down with plan x to the right and plan y down the screen, centered", () => {
    const box = { min: [0, 0, 0] as Vec3, max: [168, 96, 30] as Vec3 };
    const f = frameView("top", box, { aspect: 1.5, facings: oneWall });
    const d = norm(sub(f.target, f.position));
    expect(d[1]).toBeLessThan(-0.999);
    const s = project(f, 1.5, [
      [0, 0, 15],
      [168, 0, 15],
      [84, 0, 0],
      [84, 0, 30],
    ]);
    expect(s[1][0]).toBeGreaterThan(s[0][0]); // +x to the right
    expect(s[2][1]).toBeGreaterThan(s[3][1]); // +z (plan y) goes down the screen
    const all = project(f, 1.5, boxCorners(box));
    const ys = all.map((p) => p[1]);
    const xs = all.map((p) => p[0]);
    expect(Math.abs(Math.max(...ys) + Math.min(...ys))).toBeLessThan(0.02);
    expect(Math.abs(Math.max(...xs) + Math.min(...xs))).toBeLessThan(0.02);
  });
});

describe("fitLevel, lensFor, orthoFit", () => {
  it("fitLevel keeps every point in the shifted window, in front of the camera", () => {
    const pts = boxCorners({ min: [0, 0, 0], max: [96, 34, 24] });
    const fit = fitLevel(pts, [48, 17, 12], [0, 1], 60, 40, 1.6, 1.1);
    expect(fit.position[1]).toBe(60);
    expect(fit.shift).toBeLessThan(0); // the vanity is below the eye: the window moves down
    const s = project({ position: fit.position, target: fit.target, fov: 40, up: [0, 1, 0], shift: fit.shift }, 1.6, pts);
    for (const p of s) {
      expect(p[2]).toBeGreaterThan(0);
      expect(Math.abs(p[0])).toBeLessThanOrEqual(1 / 1.1 + 1e-3);
      expect(Math.abs(p[1])).toBeLessThanOrEqual(1 / 1.1 + 1e-3);
    }
  });

  it("lensFor widens the full view and offsets the window", () => {
    const none = lensFor(40, 0, 1600, 1000);
    expect(none.fov).toBeCloseTo(40, 6);
    expect(none.offsetY).toBe(0);
    expect(none.aspect).toBeCloseTo(1.6, 6);
    const up = lensFor(40, 0.3, 1600, 1000);
    expect(up.fullH).toBeCloseTo(1300, 6);
    expect(up.offsetY).toBe(0); // window at the top of the full view
    expect(Math.tan(((up.fov / 2) * Math.PI) / 180)).toBeCloseTo(Math.tan((20 * Math.PI) / 180) * 1.3, 6);
    const down = lensFor(40, -0.3, 1600, 1000);
    expect(down.offsetY).toBeCloseTo(300, 6);
  });

  it("orthoFit covers the footprint at any aspect", () => {
    const pts = boxCorners({ min: [0, 0, 0], max: [156, 96, 120] });
    for (const aspect of [0.6, 1, 4 / 3, 2]) {
      const o = orthoFit(pts, aspect, 1.1);
      expect(o.cx).toBeCloseTo(78, 6);
      expect(o.cz).toBeCloseTo(60, 6);
      expect(o.halfH).toBeGreaterThanOrEqual(60 * 1.1 - 1e-6);
      expect(o.halfH * aspect).toBeGreaterThanOrEqual(78 * 1.1 - 1e-6);
    }
  });
});

describe("angleDirection", () => {
  it("L kitchens: between both runs, leaning toward the longer one", () => {
    const d = angleDirection(L);
    expect(Math.hypot(d[0], d[1])).toBeCloseTo(1, 6);
    expect(d[0]).toBeGreaterThan(0.45);
    expect(d[1]).toBeGreaterThan(d[0]); // the 156 in run faces +z
  });
  it("one wall: a three-quarter turn, away from the fridge", () => {
    const right = angleDirection(oneWall, [1, 0]);
    const left = angleDirection(oneWall, [-1, 0]);
    expect(right[0]).toBeLessThan(-0.3); // fridge on the right: camera on the left
    expect(left[0]).toBeGreaterThan(0.3);
    expect(right[1]).toBeGreaterThan(0.7);
  });
  it("one wall with tall things at both ends: a smaller turn, to look in between them", () => {
    const one: Facing[] = [{ n: [0, 1], dir: [1, 0], length: 168 }];
    const turn = (d: [number, number]) => Math.abs(Math.atan2(d[0], d[1]));
    expect(turn(angleDirection(one, [1, 0], true))).toBeLessThan(turn(angleDirection(one, [1, 0])));
    expect(angleDirection(one, [1, 0], true)[0]).toBeLessThan(0);
  });
  it("galley: straight down the aisle from the end without the fridge", () => {
    const d = angleDirection(galley, [1, 0]);
    expect(d[0]).toBeCloseTo(-1, 5);
    expect(d[1]).toBeCloseTo(0, 5);
  });
  it("U: straight in, or turned away from the tall things", () => {
    expect(angleDirection(U)).toEqual([0, 1]);
    const d = angleDirection(U, [1, 0.2]);
    expect(d[0]).toBeLessThan(0);
    expect(d[1]).toBeGreaterThan(0.9);
  });
  it("front direction is the longest wall run's facing", () => {
    expect(frontDirection(L)).toEqual([0, 1]);
    expect(frontDirection([{ n: [1, 0], dir: [0, 1], length: 50 }, { n: [0, -1], dir: [-1, 0], length: 200, island: true }])).toEqual([1, 0]);
  });
  it("front of a U is its back wall, also when the side walls are as long or longer", () => {
    const back = { n: [0, 1] as [number, number], dir: [1, 0] as [number, number], length: 96 };
    const left = (length: number) => ({ n: [1, 0] as [number, number], dir: [0, 1] as [number, number], length });
    const right = (length: number) => ({ n: [-1, 0] as [number, number], dir: [0, -1] as [number, number], length });
    expect(frontDirection([left(96), back, right(96)])).toEqual([0, 1]);
    expect(frontDirection([left(120), back, right(144)])).toEqual([0, 1]);
    // a galley has no back wall: the longer side
    expect(frontDirection([left(96), right(120)])).toEqual([-1, 0]);
  });
});

describe("insideView", () => {
  const space = (n: [number, number], min: Vec3, max: Vec3, island = false): RunSpace => ({ n, min, max, island });
  const galley = [space([0, 1], [0, 0, 0], [144, 96, 25.5]), space([0, -1], [0, 0, 74.5], [132, 96, 100])];
  const u = [space([0, 1], [0, 0, 0], [156, 96, 25.5]), space([1, 0], [0, 0, 25], [25.5, 96, 120]), space([-1, 0], [130.5, 0, 25], [156, 96, 120])];

  it("galley: the camera stands in the aisle, between the counters, at every shape of picture", () => {
    for (const aspect of [0.6, 1, 4 / 3, 1.6, 21 / 9]) {
      const f = insideView(galley, [1, 0], aspect, 60)!;
      expect(f).not.toBeNull();
      expect(f.position[1]).toBe(60);
      expect(f.position[2]).toBeGreaterThan(25.5 + 8);
      expect(f.position[2]).toBeLessThan(74.5 - 8);
      // the far part of both runs is in the picture
      const pts = galley.flatMap((r) => [r.min[0], r.min[0] + 40].flatMap((x) => [r.min[2], r.max[2]].map((z): Vec3 => [x, 40, z])));
      for (const [x, , z] of project(f, aspect, pts)) {
        expect(z).toBeGreaterThan(0);
        expect(Math.abs(x)).toBeLessThanOrEqual(1.01);
      }
    }
  });

  it("U: in line with the open floor between the legs, the whole back wall in view", () => {
    for (const aspect of [0.6, 1.6]) {
      const f = insideView(u, [0, 1], aspect, 60)!;
      expect(f.position[0]).toBeGreaterThan(25.5 + 8);
      expect(f.position[0]).toBeLessThan(130.5 - 8);
      for (const [x] of project(f, aspect, [[0, 40, 0], [156, 40, 0]])) expect(Math.abs(x)).toBeLessThanOrEqual(1.01);
    }
  });

  it("a wide, low picture steps back instead of stretching what stands near", () => {
    for (const aspect of [0.7, 4 / 3, 1.6, 21 / 9, 3.1]) {
      const f = insideView(u, [0, 1], aspect, 60)!;
      const across = 2 * Math.atan(Math.tan((f.fov * Math.PI) / 360) * aspect) * (180 / Math.PI);
      expect(across).toBeLessThanOrEqual(80.5);
    }
    expect(insideView(u, [0, 1], 21 / 9, 60)!.position[2]).toBeGreaterThan(insideView(u, [0, 1], 4 / 3, 60)!.position[2]);
  });

  it("turns away from the tall things", () => {
    const a = insideView(galley, [1, 0], 1.6, 60, [0, 1])!;
    const b = insideView(galley, [1, 0], 1.6, 60, [0, -1])!;
    expect(Math.sign(a.position[2] - a.target[2])).toBe(-Math.sign(b.position[2] - b.target[2]));
  });

  it("is not for an L, one wall, or an aisle too tight to stand in", () => {
    expect(insideView([u[0], u[1]], [0, 1], 1.6, 60)).toBeNull();
    expect(insideView([u[0]], [0, 1], 1.6, 60)).toBeNull();
    expect(insideView([galley[0], space([0, -1], [0, 0, 50], [132, 96, 75])], [1, 0], 1.6, 60)).toBeNull();
  });
});

describe("heading", () => {
  it("a box that changes shape is framed again from the same side, all of the room in it", () => {
    const first = frameView("angle", kitchenBox, { aspect: 0.82, facings: L });
    const heading: [number, number] = [first.position[0] - first.target[0], first.position[2] - first.target[2]];
    for (const aspect of [0.84, 2.6, 0.89, 2.12]) {
      const f = frameView("angle", kitchenBox, { aspect, facings: L, heading });
      const d = [f.position[0] - f.target[0], f.position[2] - f.target[2]];
      expect(Math.atan2(d[1], d[0])).toBeCloseTo(Math.atan2(heading[1], heading[0]), 6);
      for (const [x, y] of project(f, aspect, boxCorners(kitchenBox))) {
        expect(Math.abs(x)).toBeLessThanOrEqual(1.001);
        expect(Math.abs(y)).toBeLessThanOrEqual(1.001);
      }
    }
  });
});

describe("side walls", () => {
  const wall: Facing[] = [{ n: [0, 1], dir: [1, 0], length: 144 }];
  const box = { min: [0, 0, 0] as Vec3, max: [144, 96, 25] as Vec3 };
  const at = (aspect: number, sides?: { x0?: number; x1?: number }, away?: [number, number]) => frameView("angle", box, { aspect, facings: wall, away, sides });

  it("the picture is taken from between two side walls, still at an angle, with everything in it", () => {
    for (const aspect of [0.6, 1, 1.6, 21 / 9]) {
      const f = at(aspect, { x0: 0, x1: 144 });
      expect(f.position[0]).toBeGreaterThanOrEqual(13.9);
      expect(f.position[0]).toBeLessThanOrEqual(130.1);
      for (const [x, y] of project(f, aspect, boxCorners(box))) {
        expect(Math.abs(x)).toBeLessThanOrEqual(1.001);
        expect(Math.abs(y)).toBeLessThanOrEqual(1.001);
      }
      expect(Math.abs(f.position[0] - f.target[0])).toBeGreaterThan(5);
    }
  });

  it("one side wall: the camera goes to the open side when nothing tall stands there", () => {
    const open = at(1.6);
    const side = Math.sign(open.position[0] - 72);
    const walled = at(1.6, side < 0 ? { x0: 0 } : { x1: 144 });
    expect(Math.sign(walled.position[0] - 72)).toBe(-side);
    expect(Math.abs(walled.position[0] - 72)).toBeCloseTo(Math.abs(open.position[0] - 72), 3);
  });

  it("never goes to the side with the tall things, and changes nothing without side walls", () => {
    const f = at(1.6, { x0: 0 }, [1, 0]);
    expect(f.position[0]).toBeLessThan(72);
    expect(f.position[0]).toBeGreaterThanOrEqual(13.9);
    expect(at(1.6, {})).toEqual(at(1.6));
  });
});

describe("easeInOut", () => {
  it("starts at 0, ends at 1, symmetric", () => {
    expect(easeInOut(0)).toBe(0);
    expect(easeInOut(1)).toBe(1);
    expect(easeInOut(0.5)).toBeCloseTo(0.5, 6);
    expect(easeInOut(0.25) + easeInOut(0.75)).toBeCloseTo(1, 6);
    expect(easeInOut(-1)).toBe(0);
    expect(easeInOut(2)).toBe(1);
  });
});
