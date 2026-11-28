import { describe, expect, it } from "vitest";
import { defaultKitchen, layoutArea } from "@plans/layout.ts";
import type { AreaLayout, Piece } from "@plans/types.ts";
import { LAB_CASES } from "../cases";
import { chainSizes, mergeSlivers, sizedPlainLabel } from "../plan";
import { fitWarning } from "../svg";
import { elevationSvg, planSvg } from "../index";
import { hangOf, rodHeights } from "../../render3d/fronts";

describe("mergeSlivers", () => {
  it("joins a lone sliver into its narrower neighbor", () => {
    expect(mergeSlivers([{ a: 0, b: 24 }, { a: 24, b: 25.75 }, { a: 25.75, b: 43.75 }])).toEqual([
      { a: 0, b: 24 },
      { a: 24, b: 43.75 },
    ]);
  });

  it("joins neighboring slivers into one size when together they are wide enough", () => {
    expect(mergeSlivers([{ a: 0, b: 30 }, { a: 30, b: 31.5 }, { a: 31.5, b: 33.75 }, { a: 33.75, b: 60 }])).toEqual([
      { a: 0, b: 30 },
      { a: 30, b: 33.75 },
      { a: 33.75, b: 60 },
    ]);
  });

  it("keeps the chain end to end and leaves wide pieces alone", () => {
    const segs = [{ a: 0, b: 0.75 }, { a: 0.75, b: 36.75 }, { a: 36.75, b: 66.75 }, { a: 66.75, b: 67.75 }];
    const out = mergeSlivers(segs);
    expect(out[0].a).toBe(0);
    expect(out[out.length - 1].b).toBe(67.75);
    for (const s of out) expect(s.b - s.a).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < out.length; i++) expect(out[i].a).toBeCloseTo(out[i - 1].b, 6);
  });

  it("leaves no size under 3 in on a real kitchen's front views", () => {
    const l = layoutArea({ id: "k", kind: "kitchen", name: "Kitchen", kitchen: { ...defaultKitchen(), shape: "L", walls: [157.75, 122.25] } });
    for (let i = 0; i < l.runs.length; i++) {
      const svg = elevationSvg(l, i, { width: 800 });
      // sizes under 3 in would print as 3/4", 1 1/2", 1 3/4" ...
      expect(svg).not.toMatch(/>(?:\d \d\/\d|\d\/\d)"</);
    }
  });
});

describe("plain labels say the size their dimension shows", () => {
  const piece = (kind: Piece["kind"], x: number, width: number, label: string): Piece => ({ id: label, kind, x, width, height: 34.5, depth: 24, elevation: 0, doors: 1, drawers: 0, label });

  it("a cabinet that took in a filler reads the merged size", () => {
    const b12 = piece("base", 0, 12, "B12");
    const f = piece("filler", 12, 2.25, "F2");
    const b30 = piece("base", 14.25, 30, "B30");
    const sizes = chainSizes([b12, f, b30], [], 44.25);
    expect(mergeSlivers([{ a: 0, b: 12 }, { a: 12, b: 14.25 }, { a: 14.25, b: 44.25 }])[0]).toEqual({ a: 0, b: 14.25 });
    expect(sizes.get(b12)).toBe(14.25);
    expect(sizes.has(b30)).toBe(false);
    expect(sizedPlainLabel(b12, sizes)[0]).toBe("Cabinet 14 1/4 in");
    expect(sizedPlainLabel(b30, sizes)[0]).toBe("Cabinet 30 in");
  });

  it("every sized word on a customer front view has the same size on its dimension string", () => {
    const texts = (svg: string) => [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1].replace(/&quot;/g, '"'));
    for (const c of LAB_CASES) {
      const l = layoutArea(c.area);
      l.runs.forEach((_, i) => {
        const t = texts(elevationSvg(l, i, { width: 800, area: c.area, materials: c.materials, labels: "plain" }));
        for (const word of t) {
          const m = word.match(/(?:^| )(\d+(?: \d\/\d)?) in$/);
          if (m) expect(t, `${c.id} wall ${i}: "${word}"`).toContain(`${m[1]}"`);
        }
      });
    }
  });
});

describe("fit warning band", () => {
  const base = layoutArea({ id: "v", kind: "vanity", name: "Vanity", vanity: { width: 48, depth: 21, sinks: 1, mount: "floating" } });
  const broken: AreaLayout = { ...base, checks: [...base.checks, { id: "fit", ok: false, text: "Sizes fit the walls", why: "The pieces are wider than the wall" }] };

  it("shows only when the layout's fit check failed", () => {
    expect(fitWarning(base)).toBeNull();
    expect(fitWarning(broken)).toBe("Sizes do not fit: please check");
    expect(planSvg(base)).not.toContain("Sizes do not fit");
    expect(planSvg(broken)).toContain("Sizes do not fit: please check");
    expect(elevationSvg(broken, 0)).toContain("Sizes do not fit: please check");
  });
});

describe("closet hanging (3D and drawings agree)", () => {
  const l = layoutArea({ id: "c", kind: "closet", name: "Closet", closet: { type: "walk-in", walls: [96, 120, 96], height: 96, doors: false } });
  const hangs = l.runs.flatMap((r) => r.pieces.filter((p) => p.kind === "closet-hang").map((p) => ({ r, p })));

  it("uses the layout's hang field when it is there", () => {
    expect(hangs.length).toBeGreaterThan(0);
    const { r, p } = hangs[0];
    expect(hangOf(l, r, { ...p, hang: "double" } as typeof p)).toBe("double");
    expect(hangOf(l, r, { ...p, hang: "single" } as typeof p)).toBe("single");
    // too short for two rods
    expect(hangOf(l, r, { ...p, height: 50, hang: "double" } as typeof p)).toBe("single");
  });

  it("draws two rods for double hanging and one for single", () => {
    expect(rodHeights(84, "double")).toHaveLength(2);
    expect(rodHeights(84, "single")).toHaveLength(1);
    const run = l.runs.findIndex((r) => r.pieces.some((p) => p.kind === "closet-hang"));
    const set = (hang: "single" | "double"): AreaLayout => ({ ...l, runs: l.runs.map((r) => ({ ...r, pieces: r.pieces.map((p) => (p.kind === "closet-hang" ? ({ ...p, hang } as typeof p) : p)) })) });
    expect(elevationSvg(set("double"), run, { labels: "plain", width: 900 })).toContain("Double hanging");
    expect(elevationSvg(set("single"), run, { labels: "plain", width: 900 })).not.toContain("Double hanging");
  });
});
