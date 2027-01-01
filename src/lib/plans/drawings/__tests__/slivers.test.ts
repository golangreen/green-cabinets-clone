import { describe, expect, it } from "vitest";
import { defaultKitchen, layoutArea } from "@plans/layout.ts";
import type { AreaLayout, KitchenSpec } from "@plans/types.ts";
import { LAB_CASES } from "../cases";
import { mergeSlivers, walkways } from "../plan";
import { formatFtIn } from "../format";
import { plainLabel } from "../words";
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

describe("plain labels say the size we build", () => {
  const texts = (svg: string) => [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1].replace(/&quot;/g, '"'));

  it("every sized word on a customer drawing is the true width of a cabinet, never with a filler added", () => {
    for (const c of LAB_CASES) {
      const l = layoutArea(c.area);
      const real = new Set(l.runs.flatMap((r) => r.pieces.flatMap((p) => plainLabel(p).concat(plainLabel(p, false)))));
      const words = [planSvg(l, { width: 800, area: c.area, labels: "plain" }), ...l.runs.map((_, i) => elevationSvg(l, i, { width: 800, area: c.area, materials: c.materials, labels: "plain" }))]
        .flatMap(texts)
        .filter((t) => /(?:^| )\d+(?: \d\/\d)? in$/.test(t));
      for (const word of words) expect(real.has(word), `${c.id}: "${word}"`).toBe(true);
    }
  });

  it("a cabinet beside a filler keeps its own size while the dimension takes the filler in", () => {
    const l = layoutArea({ id: "k", kind: "kitchen", name: "Kitchen", kitchen: { ...defaultKitchen(), shape: "L", walls: [157.75, 122.25] } });
    const shown = l.runs.flatMap((_, i) => texts(elevationSvg(l, i, { width: 900, labels: "plain" }))).filter((t) => /^(Cabinet|Drawers|Upper) \d.* in$/.test(t));
    expect(shown.length).toBeGreaterThan(3);
    for (const t of shown) expect(Number(t.match(/(\d+) in$/)?.[1]) % 3, t).toBe(0);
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

describe("walkways on the plan", () => {
  const kitchen = (over: Partial<KitchenSpec>) => ({ id: "k", kind: "kitchen" as const, name: "Kitchen", kitchen: { ...defaultKitchen(), ...over } });
  const words = (svg: string) => [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1].replace(/&quot;/g, '"').replace(/&#39;/g, "'"));
  const ROOMS: Array<[string, Partial<KitchenSpec>]> = [
    ["L 12x10 with a 6 ft island", { shape: "L", walls: [144, 120], island: { length: 72, depth: 40, seats: true }, across: 180 }],
    ["U 10x12x10", { shape: "U", walls: [120, 144, 120] }],
    ["U 12x18x12 with an 8 ft island", { shape: "U", walls: [144, 216, 144], island: { length: 96, depth: 40, seats: true } }],
    ["galley 12x12, 8 ft apart", { shape: "galley", walls: [144, 144], across: 96 }],
  ];
  for (const [name, over] of ROOMS) {
    it(`${name}: the tightest size drawn is the number in the list`, () => {
      const area = kitchen(over);
      const l = layoutArea(area);
      const check = l.checks.find((c) => c.id === "aisle");
      const drawn = walkways(l);
      const min = Math.min(...drawn.map((w) => w.gap));
      if (check) expect(min).toBeCloseTo(check.value!, 1);
      expect(words(planSvg(l, { width: 1000, area, labels: "plain" }))).toContain(formatFtIn(min));
    });
  }

  it("a galley nobody measured shows no walkway size", () => {
    expect(walkways(layoutArea(kitchen({ shape: "galley", walls: [144, 144] })))).toEqual([]);
  });
});

describe("what else the plan and front views show", () => {
  const kitchen = (over: Partial<KitchenSpec>) => ({ id: "k", kind: "kitchen" as const, name: "Kitchen", kitchen: { ...defaultKitchen(), ...over } });
  it("a window, in the wall on the plan and over the counter in its front view", () => {
    const area = kitchen({ window: { wall: 0, width: 36 } });
    const l = layoutArea(area);
    expect(l.window).toBeTruthy();
    expect(planSvg(l, { area })).toContain(">Window<");
    expect(elevationSvg(l, l.window!.run, { area, width: 900 })).toContain(">Window<");
    for (let i = 0; i < l.runs.length; i++) if (i !== l.window!.run) expect(elevationSvg(l, i, { area, width: 900 })).not.toContain(">Window<");
  });
  it("a closed corner says so", () => {
    const area = kitchen({ shape: "L", walls: [96, 72] });
    const l = layoutArea(area);
    expect(l.runs.some((r) => r.pieces.some((p) => p.kind === "corner-base"))).toBe(false);
    expect(planSvg(l, { area, width: 900, labels: "plain" })).toContain("Closed corner");
  });
  it("a vanity says where the sink is and where the drawers are", () => {
    const area = { id: "v", kind: "vanity" as const, name: "Bath", vanity: { width: 48, depth: 21, sinks: 1 as const, mount: "floating" as const } };
    const svg = elevationSvg(layoutArea(area), 0, { area, width: 900, labels: "plain" });
    expect(svg).toContain(">Sink 24 in<");
    expect(svg).toMatch(/>(Drawers 12 in|Drawers|12 in)</);
  });
  it("the stove is called a stove", () => {
    const area = kitchen({});
    const l = layoutArea(area);
    for (const labels of ["plain", "shop"] as const)
      for (const svg of [planSvg(l, { area, labels }), ...l.runs.map((_, i) => elevationSvg(l, i, { area, labels }))]) expect(svg).not.toMatch(/>[Rr]ange</);
  });
});
