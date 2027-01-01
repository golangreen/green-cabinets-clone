// The backsplash: what the price counts is what the drawings and the 3D show.
import { describe, expect, it } from "vitest";
import { defaultKitchen, layoutArea } from "@plans/layout.ts";
import { resolveMaterials } from "@plans/catalog.ts";
import { takeoff } from "@plans/takeoff.ts";
import { splashArea, splashCells, splashShown, splashWords } from "@plans/splash.ts";
import { customerSpecSchema } from "../../../../supabase/functions/_shared/plans-server/validate.ts";
import { elevationSvg } from "@/lib/plans/drawings";
import type { Area, KitchenSpec, Materials, ProjectSpec } from "@plans/types.ts";

const MATS: Materials = { door: "slab", finish: "tafisa-sheer-beauty", counter: "raphael-calacatta-statuario", hardware: "brass" };
const kitchen = (over: Partial<KitchenSpec> = {}, materials?: Partial<Materials>): Area => ({ id: "k", kind: "kitchen", name: "Kitchen", kitchen: { ...defaultKitchen(), ...over }, materials });
const spec = (areas: Area[], materials: Partial<Materials> = {}): ProjectSpec => ({ version: 1, areas, materials: { ...MATS, ...materials } });
const stone = (s: ProjectSpec) => takeoff(s).filter((l) => l.key === "counter-sf");
const SIZES: Partial<KitchenSpec>[] = [
  { shape: "one-wall", walls: [144] },
  { shape: "L", walls: [144, 108] },
  { shape: "L", walls: [120, 96] },
  { shape: "L", walls: [144, 108], window: { wall: 0, width: 36 } },
  { shape: "U", walls: [120, 120, 108] },
  { shape: "galley", walls: [120, 108] },
  { shape: "L", walls: [144, 108], uppers: false },
];

describe("the backsplash choice", () => {
  it("missing means the 4 in strip: every price of today stays the same", () => {
    for (const k of SIZES) expect(takeoff(spec([kitchen(k)], { splash: "low" }))).toEqual(takeoff(spec([kitchen(k)])));
  });

  it("is carried from the project, and an area has its own; unknown words mean the strip", () => {
    const area = { kind: "kitchen" as const };
    expect(resolveMaterials(spec([], { splash: "full" }), area).splash).toBe("full");
    expect(resolveMaterials(spec([], { splash: "full" }), { ...area, materials: { splash: "low" } }).splash).toBe("low");
    expect(resolveMaterials(spec([]), { ...area, materials: { splash: "full" } }).splash).toBe("full");
    expect(resolveMaterials(spec([], { splash: "full" }), { ...area, materials: { door: "slab" } }).splash).toBe("full");
    expect(resolveMaterials(spec([], { splash: "gold" as "full" }), area).splash).toBe("low");
    expect(splashShown(resolveMaterials(spec([]), area), "kitchen")).toBe("low");
  });

  it("the server keeps it, and turns unknown words into the strip", () => {
    const parse = (s: unknown) => customerSpecSchema.parse(s) as unknown as ProjectSpec;
    const s = spec([kitchen({}, { splash: "full" })], { splash: "full" });
    expect(parse(s).materials.splash).toBe("full");
    expect(parse(s).areas[0].materials!.splash).toBe("full");
    expect(parse(spec([kitchen()])).materials).not.toHaveProperty("splash");
    const odd = spec([kitchen({}, { splash: 7 as never })], { splash: "marble" as never });
    expect(parse(odd).materials.splash).toBe("low");
    expect(parse(odd).areas[0].materials!.splash).toBe("low");
  });
});

describe("where the stone goes", () => {
  it("low: a 4 in strip behind every counter that meets a wall, none behind the stove", () => {
    for (const k of SIZES) {
      const l = layoutArea(kitchen(k));
      l.runs.forEach((run, ri) => {
        const cells = splashCells(l, ri, "low");
        if (run.island) return expect(cells).toEqual([]);
        for (const c of cells) expect([c.y0, c.y1]).toEqual([36, 40]);
        const range = run.pieces.find((p) => p.kind === "range");
        if (range) for (const c of cells) expect(c.x1 <= range.x + 0.01 || c.x0 >= range.x + range.width - 0.01).toBe(true);
        const len = (run.counter ? run.counter.to - run.counter.from : 0) - (range ? range.width : 0);
        expect(cells.reduce((s, c) => s + c.x1 - c.x0, 0)).toBeCloseTo(len, 1);
      });
    }
  });

  it("full: up to the wall cabinets, up to the hood behind the stove, and around the window", () => {
    for (const k of SIZES) {
      const l = layoutArea(kitchen(k));
      l.runs.forEach((run, ri) => {
        for (const c of splashCells(l, ri, "full")) {
          expect(c.y0).toBe(36);
          const over = run.pieces.filter((p) => p.elevation >= 40 && p.x < c.x1 - 0.1 && p.x + p.width > c.x0 + 0.1);
          for (const p of over) expect(c.y1).toBeLessThanOrEqual(p.elevation + 0.01);
          const w = l.window?.run === ri ? l.window : undefined;
          if (w && c.x0 < w.to - 0.1 && c.x1 > w.from + 0.1) expect(c.y1).toBeLessThanOrEqual(w.sill);
        }
        const [hood, range] = [run.pieces.find((p) => p.kind === "hood"), run.pieces.find((p) => p.kind === "range")];
        if (hood && range) {
          const behind = splashCells(l, ri, "full").filter((c) => c.x0 < range.x + range.width - 0.1 && c.x1 > range.x + 0.1);
          expect(Math.max(...behind.map((c) => c.y1))).toBeCloseTo(hood.elevation, 1);
        }
      });
    }
  });

  it("full: a sliver of wall beside the window stops at the sill (no stray stick of stone)", () => {
    for (const walls of [[120], [132], [144], [150], [168], [180]])
      for (const width of [30, 36, 42, 48, 60]) {
        const l = layoutArea(kitchen({ shape: "one-wall", walls, window: { wall: 0, width }, stops: { left: true, right: true } }));
        const w = l.window;
        if (!w) continue;
        for (const c of splashCells(l, 0, "full")) if (c.x1 - c.x0 < 3 && !l.runs[0].pieces.some((p) => p.elevation >= 40 && p.x < c.x1 && p.x + p.width > c.x0)) expect(c.y1).toBeLessThanOrEqual(w.sill);
      }
  });

  it("the price counts exactly the stone that is shown, at the same line", () => {
    for (const k of SIZES) {
      const l = layoutArea(kitchen(k));
      const low = stone(spec([kitchen(k)]));
      const full = stone(spec([kitchen(k)], { splash: "full" }));
      expect(full).toHaveLength(1);
      expect(full[0].option).toBe(low[0].option);
      const more = splashArea(l, "full") - splashArea(l, "low");
      expect(more).toBeGreaterThan(5);
      // (a small top is priced as 10 sq ft, and the wall stone first fills that up)
      const small = low[0].label.includes("small piece");
      if (small) expect(full[0].qty - low[0].qty).toBeLessThan(more);
      else expect(full[0].qty - low[0].qty).toBeCloseTo(more, 1);
      expect(low[0].label).toMatch(/^Countertop and 4 in backsplash, \d+ sq ft/);
      expect(full[0].label).toMatch(/^Countertop and stone (up to the wall cabinets|18 in up the wall), \d+ sq ft$/);
    }
  });

  it("nothing is shown that is not priced: your own top, no top, a vanity; a bar only when it is chosen", () => {
    expect(splashShown({ ...MATS, counter: "own", splash: "full" }, "kitchen")).toBe("none");
    expect(splashShown({ ...MATS, counter: "none" }, "kitchen")).toBe("none");
    expect(splashShown({ ...MATS, splash: "full" }, "vanity")).toBe("none");
    expect(splashShown(MATS, "bar")).toBe("none");
    expect(splashShown({ ...MATS, splash: "full" }, "bar")).toBe("full");
    const bar: Area = { id: "r", kind: "bar", name: "Bar", bar: { length: 96, backBar: true, seats: true } };
    const l = layoutArea(bar);
    expect(stone(spec([bar], { splash: "full" }))[0].qty - stone(spec([bar]))[0].qty).toBeCloseTo(splashArea(l, "full"), 1);
    const own = spec([kitchen()], { counter: "own", splash: "full" });
    expect(stone(own)).toEqual([]);
  });

  it("says in plain words what is priced", () => {
    expect(splashWords(MATS, kitchen())).toBe("4 inch stone backsplash");
    expect(splashWords({ ...MATS, splash: "full" }, kitchen())).toBe("Stone up to the wall cabinets");
    expect(splashWords({ ...MATS, splash: "full" }, kitchen({ uppers: false }))).toBe("Stone 18 inches up the wall");
    expect(splashWords({ ...MATS, counter: "own" }, kitchen())).toBeUndefined();
    expect(splashWords(MATS, { kind: "vanity" })).toBeUndefined();
  });

  it("the front view shows the same stone", () => {
    const k = kitchen({ shape: "one-wall", walls: [144] });
    const l = layoutArea(k);
    const count = (m: Materials) => (elevationSvg(l, 0, { materials: m, area: k }).match(/data-splash/g) || []).length;
    expect(count(MATS)).toBe(splashCells(l, 0, "low").length);
    expect(count({ ...MATS, splash: "full" })).toBe(splashCells(l, 0, "full").length);
    expect(count({ ...MATS, counter: "own" })).toBe(0);
  });
});
