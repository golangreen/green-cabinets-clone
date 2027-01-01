import { describe, expect, it } from "vitest";
import { PULL_INSET, REVEAL, doorColumns, drawerHeights, frameWidth, hingeToward, pullFor, splitFronts, tallRows, toeFor, type FrontRect, type PieceLike } from "../fronts";

const piece = (over: Partial<PieceLike>): PieceLike => ({ kind: "base", width: 24, height: 34.5, doors: 2, drawers: 1, elevation: 0, depth: 24, ...over });

function noOverlap(list: FrontRect[]) {
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i];
      const b = list[j];
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      expect(ox <= 1e-9 || oy <= 1e-9).toBe(true);
    }
}

/** Neighboring fronts keep exactly one reveal between them. */
function gapsAreReveals(list: FrontRect[]) {
  for (const a of list)
    for (const b of list) {
      if (a === b) continue;
      const sameRow = Math.abs(a.y - b.y) < 1e-6 && Math.abs(a.h - b.h) < 1e-6;
      if (sameRow && b.x > a.x) {
        const gap = b.x - (a.x + a.w);
        if (gap < 1) expect(gap).toBeCloseTo(REVEAL, 6);
      }
    }
}

describe("drawerHeights", () => {
  it("fills the height exactly, shallow drawer on top", () => {
    for (const [h, n] of [
      [30, 3],
      [30, 4],
      [20, 2],
      [34, 1],
      [33.5, 5],
    ] as const) {
      const hs = drawerHeights(h, n);
      expect(hs).toHaveLength(n);
      expect(hs.reduce((a, b) => a + b, 0)).toBeCloseTo(h, 9);
      if (n >= 3) {
        expect(hs[n - 1]).toBeLessThanOrEqual(6.5);
        expect(hs[0]).toBeGreaterThan(hs[n - 1]);
      }
    }
    expect(drawerHeights(30, 0)).toEqual([]);
  });
});

describe("tallRows / doorColumns", () => {
  it("tall doors: a taller lower door, rows fill the height", () => {
    const r = tallRows(85.5, 2);
    expect(r[0] + r[1]).toBeCloseTo(85.5, 9);
    expect(r[0]).toBeGreaterThan(r[1]);
    expect(tallRows(60, 1)).toEqual([60]);
  });
  it("pairs doors from 24 in, single below", () => {
    expect(doorColumns(36, 2)).toBe(2);
    expect(doorColumns(24, 2)).toBe(2);
    expect(doorColumns(21, 2)).toBe(1);
    expect(doorColumns(30, 1)).toBe(1);
  });
});

describe("splitFronts", () => {
  it("door base: a top drawer over two doors, 1/8 in reveals, nothing over the toe kick", () => {
    const p = piece({ width: 30 });
    const f = splitFronts(p);
    expect(f.map((x) => x.type)).toEqual(["drawer", "door", "door"]);
    expect(f[1].hinge).toBe("left");
    expect(f[2].hinge).toBe("right");
    expect(f[0].grain).toBe("h");
    expect(f[1].grain).toBe("v");
    const toe = toeFor(p);
    expect(toe).toBe(4.5);
    for (const x of f) {
      expect(x.y).toBeGreaterThanOrEqual(toe);
      expect(x.y + x.h).toBeLessThanOrEqual(p.height);
      expect(x.x).toBeGreaterThanOrEqual(0);
      expect(x.x + x.w).toBeLessThanOrEqual(p.width);
    }
    noOverlap(f);
    gapsAreReveals(f);
    // the drawer spans the full width less one reveal
    expect(f[0].w).toBeCloseTo(30 - REVEAL, 9);
  });

  it("drawer base: three drawers filling toe-to-top", () => {
    const p = piece({ kind: "drawer-base", width: 18, doors: 0, drawers: 3 });
    const f = splitFronts(p);
    expect(f).toHaveLength(3);
    expect(f.every((x) => x.type === "drawer" && x.grain === "h")).toBe(true);
    const covered = f.reduce((s, x) => s + x.h + REVEAL, 0);
    expect(covered).toBeCloseTo(p.height - 4.5, 9);
    noOverlap(f);
  });

  it("sink base: a false front (no pull) over the doors", () => {
    const f = splitFronts(piece({ kind: "sink-base", width: 36 }));
    expect(f[0].type).toBe("false");
    expect(pullFor(f[0], { kind: "sink-base", elevation: 0, height: 34.5 })).toBeNull();
    expect(f.filter((x) => x.type === "door")).toHaveLength(2);
  });

  it("blind corner: no fronts over the hidden part", () => {
    const f = splitFronts(piece({ kind: "corner-base", width: 36, doors: 1, drawers: 1 }), { blind: { side: "left", width: 24 } });
    for (const x of f) expect(x.x).toBeGreaterThanOrEqual(25.5);
    const r = splitFronts(piece({ kind: "corner-base", width: 36, doors: 1, drawers: 1 }), { blind: { side: "right", width: 24 } });
    for (const x of r) expect(x.x + x.w).toBeLessThanOrEqual(36 - 25.5 + 1e-9);
  });

  it("wall cabinets: full-height doors, no toe kick, pulls at the bottom", () => {
    const p = piece({ kind: "wall", width: 30, height: 36, elevation: 54, doors: 2, drawers: 0, depth: 12 });
    const f = splitFronts(p);
    expect(f).toHaveLength(2);
    expect(f[0].y).toBeCloseTo(REVEAL / 2, 9);
    const pull = pullFor(f[0], p)!;
    expect(pull.along).toBe("v");
    expect(pull.y).toBeLessThan(f[0].h / 2);
    expect(pull.x).toBeGreaterThan(f[0].w / 2); // left-hinged door opens on the right
  });

  it("tall pantry: two rows of doors, lower pull at counter height", () => {
    const p = piece({ kind: "tall", width: 24, height: 90, doors: 4, drawers: 0 });
    const f = splitFronts(p);
    expect(f).toHaveLength(2); // 24 in wide: one column, two rows
    const lower = f[0];
    const pull = pullFor(lower, p)!;
    expect(p.elevation + lower.y + pull.y).toBeGreaterThan(30);
    expect(p.elevation + lower.y + pull.y).toBeLessThan(46);
    const wide = splitFronts(piece({ kind: "tall", width: 36, height: 90, doors: 4, drawers: 0 }));
    expect(wide).toHaveLength(4);
    noOverlap(wide);
  });

  it("floating vanity: stacked drawers, no toe kick", () => {
    const p = piece({ kind: "vanity", width: 24, height: 20, elevation: 14.5, doors: 0, drawers: 2, depth: 21 });
    expect(toeFor(p)).toBe(0);
    const f = splitFronts(p);
    expect(f).toHaveLength(2);
    expect(f[0].y).toBeCloseTo(REVEAL / 2, 9);
  });

  it("open closet sections have no fronts; closed ones get doors", () => {
    expect(splitFronts(piece({ kind: "closet-hang", width: 30, height: 84, doors: 0, drawers: 0 }))).toEqual([]);
    expect(splitFronts(piece({ kind: "closet-hang", width: 30, height: 84, doors: 2, drawers: 0 }))).toHaveLength(2);
    const d = splitFronts(piece({ kind: "closet-drawers", width: 30, height: 84, doors: 0, drawers: 4 }));
    expect(d).toHaveLength(4);
    expect(Math.max(...d.map((x) => x.y + x.h))).toBeLessThan(40);
  });
});

describe("frameWidth", () => {
  it("slab has no frame; slim is about 1 in; shaker about 2.5 in; small shaker drawers stay slab", () => {
    expect(frameWidth("slab", 20, 30)).toBe(0);
    expect(frameWidth("slim-shaker", 20, 30)).toBe(1);
    expect(frameWidth("shaker", 20, 30)).toBe(2.5);
    expect(frameWidth("shaker", 30, 6)).toBe(0);
    expect(frameWidth("slim-shaker", 30, 6)).toBeGreaterThan(0);
    expect(frameWidth("shaker", 9, 30)).toBeLessThan(2.5);
  });
});

describe("pulls stay inside their fronts", () => {
  const kinds: Array<Partial<PieceLike>> = [
    { kind: "base", doors: 2, drawers: 1 },
    { kind: "base", doors: 1, drawers: 1 },
    { kind: "drawer-base", doors: 0, drawers: 3 },
    { kind: "wall", doors: 2, drawers: 0, elevation: 54, height: 36 },
    { kind: "wall", doors: 1, drawers: 0, elevation: 54, height: 36 },
    { kind: "tall", doors: 4, drawers: 0, height: 90 },
    { kind: "vanity", doors: 0, drawers: 2, elevation: 14.5, height: 20 },
  ];
  it("every pull sits at least 2 in inside its door or drawer edge, any width", () => {
    for (const k of kinds)
      for (const width of [9, 12, 15, 18, 21, 24, 30, 36]) {
        const p = { ...piece({ width }), ...k } as PieceLike;
        for (const f of splitFronts(p)) {
          const pull = pullFor(f, p);
          if (!pull) continue;
          const half = pull.length / 2;
          const xs = pull.along === "h" ? [pull.x - half, pull.x + half] : [pull.x, pull.x];
          const ys = pull.along === "v" ? [pull.y - half, pull.y + half] : [pull.y, pull.y];
          const edgeX = Math.min(xs[0], f.w - xs[1]);
          const edgeY = Math.min(ys[0], f.h - ys[1]);
          expect(edgeX, `${k.kind} ${width} x`).toBeGreaterThanOrEqual(Math.min(2, f.w / 2) - 1e-9);
          expect(edgeY, `${k.kind} ${width} y`).toBeGreaterThanOrEqual(Math.min(2, f.h / 2) - 1e-9);
        }
      }
  });

  it("door pulls sit PULL_INSET from the opening edge", () => {
    const f = splitFronts(piece({ kind: "wall", width: 15, doors: 1, drawers: 0, elevation: 54, height: 36 }))[0];
    expect(pullFor(f, { kind: "wall", elevation: 54, height: 36 })!.x).toBeCloseTo(f.w - PULL_INSET, 9);
    expect(pullFor({ ...f, hinge: "right" }, { kind: "wall", elevation: 54, height: 36 })!.x).toBeCloseTo(PULL_INSET, 9);
  });

  it("hingeToward turns single doors to a run end; pairs keep their hinges", () => {
    const single = splitFronts(piece({ kind: "base", width: 18, doors: 1, drawers: 1 }));
    const r = hingeToward(single, "right");
    expect(r.filter((x) => x.type === "door").every((x) => x.hinge === "right")).toBe(true);
    expect(pullFor(r.find((x) => x.type === "door")!, { kind: "base", elevation: 0, height: 34.5 })!.x).toBeLessThan(9);
    const pair = hingeToward(splitFronts(piece({ kind: "base", width: 30, doors: 2, drawers: 1 })), "right");
    expect(pair.filter((x) => x.type === "door").map((x) => x.hinge)).toEqual(["left", "right"]);
  });

  it("a door over drawers in a closet is opened from below, not from the ceiling", () => {
    for (const [y, h] of [[24, 60], [30, 54], [36, 48], [32, 40]] as const) {
      const p = pullFor({ x: 0, y, w: 18, h, type: "door", hinge: "left" } as FrontRect, { kind: "closet-drawers", elevation: 0, height: 84 })!;
      expect(y + p.y).toBeLessThan(54);
      expect(y + p.y).toBeGreaterThan(y);
    }
  });
  it("lazy susan leaf: no filler strip beside the blind part", () => {
    const f = splitFronts(piece({ kind: "base", width: 36, doors: 1, drawers: 0 }), { blind: { side: "left", width: 24, filler: 0 } });
    expect(f).toHaveLength(1);
    expect(f[0].x).toBeCloseTo(24 + REVEAL / 2, 9);
  });
});
