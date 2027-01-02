// The engine bundle the iPhone app runs inside JavaScriptCore (scripts/build-ios-plans.mjs).
//
// The bundle is built into a temp folder and run in a fresh node:vm context (no process, no
// console, no window), the way the app runs it. Every price it gives must equal the website's
// price to the cent, and the bundle must hold nothing private.
//
// PRIVACY: every sell table here comes from rates.example.ts, imported by path. Never rates.ts.
//
// The Swift check harness (ios-native/PlansCheck) reads three fixtures from
// ios-native/PlansCheck/fixtures. This test compares them with a fresh computation, so they
// cannot drift. After an intended change, rewrite them with:
//   UPDATE_PLANS_FIXTURES=1 npx vitest run src/lib/plans/__tests__/nativeEngine.test.ts

import { beforeAll, describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import type { Area, AreaKind, Materials, PlanRead, ProjectSpec } from "@plans/types.ts";
import { sellTable } from "@plans/engine.ts";
import { RATES as EXAMPLE_RATES } from "@plans/rates.example.ts";
import { customerPrice, paymentSchedule, type SellTable } from "@plans/sell.ts";
import { AREA_WORDS, DOOR_STYLES, HARDWARE_STYLES, LEAD_COUNTERS, LEAD_FINISHES, PAINT_COLORS, resolveMaterials } from "@plans/catalog.ts";
import { defaultKitchen, layoutArea } from "@plans/layout.ts";
import { normRead } from "../../../../supabase/functions/plan-read/normalize.ts";
import { elevationSvg, planSvg, runTitle } from "../drawings";
import { completeArea, makeArea, specFromRead } from "../areas";
import { counterOptions, lookupFinish } from "../finishLookup";
import { combineReads, contextFrom, planReads, BUSY_WORDS } from "../readPlans";
import { withHandPricing } from "../handPricing";
import { TIMING_WORDS } from "../timing";
import { areaSummary, areaTags, checkWords, customerChecks, DOOR_WORDS, HARDWARE_WORDS, includedFor, PHOTO_AI_WORDS, PRIVACY_WORDS, READER_OFF_WORDS } from "@/components/plans/describe";
import { bundleProblems } from "../../../../scripts/lib/plansBundleGuard.mjs";

const ROOT = path.resolve(__dirname, "../../../..");
const FIXTURES = path.join(ROOT, "ios-native/PlansCheck/fixtures");
const UPDATE = Boolean(process.env.UPDATE_PLANS_FIXTURES);

/** The example sell table: never built from the real rates. */
const TABLE: SellTable = sellTable(EXAMPLE_RATES);

// ---------------------------------------------------------------- the bundle, as the app runs it

let bundleText = "";
let meta: { inputs: Record<string, unknown> } = { inputs: {} };
let rawCall: (name: string, argsJson: string) => string;
let ctxHasProcess = true;

/** What the app does: JSON in, JSON out. Returns the parsed { ok } or { error }. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- results are checked field by field below
function call(name: string, args: unknown = {}): { ok?: any; error?: string } {
  return JSON.parse(rawCall(name, JSON.stringify(args)));
}
/** The ok payload, as JSON would carry it (undefined fields gone). */
const ok = (name: string, args: unknown = {}) => {
  const r = call(name, args);
  if (r.error !== undefined) throw new Error(`${name}: ${r.error}`);
  return r.ok;
};
const viaJson = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
/** Each drawing's pattern id carries a running number (a counter per script), so equal drawings differ in it. */
const noRunningIds = (svg: string) => svg.replace(/\b(gceh|gcph)[0-9a-z]+/g, "$1#");

beforeAll(() => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "plans-engine-"));
  execFileSync(process.execPath, [path.join(ROOT, "scripts/build-ios-plans.mjs"), "--engine-only", "--out", dir, "--metafile", path.join(dir, "meta.json")], {
    cwd: ROOT,
    stdio: "pipe",
  });
  bundleText = fs.readFileSync(path.join(dir, "plans-engine.js"), "utf8");
  meta = JSON.parse(fs.readFileSync(path.join(dir, "meta.json"), "utf8"));
  const ctx = vm.createContext({});
  vm.runInContext(bundleText, ctx);
  ctxHasProcess = vm.runInContext("typeof process", ctx) !== "undefined";
  rawCall = vm.runInContext("GCPlans.call", ctx);
}, 120_000);

// ---------------------------------------------------------------- fixtures

const FINISHES = ["tafisa-sheer-beauty", "tafisa-white--", "egger-u961-st2", "wilsonart-7949", "agt-1001", "shinnoki-s4-pure-walnut", "paint:navy", "paint:soft-white"];
const COUNTERS = ["raphael-calacatta-statuario", "raphael-patagonia", "none", "own"];

function rng(seed: number) {
  let s = seed >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
}

const spec = (areas: Area[], over: Partial<ProjectSpec> = {}): ProjectSpec => ({
  version: 1,
  areas,
  materials: { door: "slim-shaker", finish: "tafisa-sheer-beauty", counter: "raphael-calacatta-statuario", hardware: "brass" },
  ...over,
});
const withId = (a: Area, id: string): Area => ({ ...a, id });

/** One of each kind of room, from the starting sizes. */
const KIND_SPECS: Array<[string, ProjectSpec]> = (["kitchen", "vanity", "closet", "paneling", "builtin", "bar"] as AreaKind[]).map((kind) => [kind, spec([withId(makeArea(kind), `${kind}-1`)])]);

/** The judge's kitchens (layout-nkba.test.ts). */
const JUDGE: Array<[string, Partial<NonNullable<Area["kitchen"]>>]> = [
  ["U 120/168/120 with a 96 in island", { shape: "U", walls: [120, 168, 120], island: { length: 96, depth: 40, seats: true } }],
  ["10x12 L with a 72 in island", { shape: "L", walls: [144, 120], island: { length: 72, depth: 36, seats: false } }],
  ["300/240 L with two talls", { shape: "L", walls: [300, 240], tallUnits: 2 }],
  ["brownstone L 192/150 with a tall pantry", { shape: "L", walls: [192, 150], tallUnits: 1 }],
  ["96/120/96 U", { shape: "U", walls: [96, 120, 96] }],
  ["16 ft one-wall", { shape: "one-wall", walls: [192] }],
  ["U with a 50 in middle run", { shape: "U", walls: [120, 50, 120] }],
  ["U with a short middle run", { shape: "U", walls: [120, 96, 120] }],
  ["L with a peninsula with seats", { shape: "L", walls: [144, 108], peninsula: { length: 72, depth: 40, seats: true } }],
];
const JUDGE_SPECS: Array<[string, ProjectSpec]> = JUDGE.map(([name, over]) => [name, spec([{ id: "k", kind: "kitchen", name: "Kitchen", kitchen: { ...defaultKitchen(), ...over } }])]);

/** 100 random kitchens (the seed of layout-nkba.test.ts's sweep), each in its own materials. */
function sweepSpecs(): Array<[string, ProjectSpec]> {
  const r = rng(20261127);
  const pick = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)];
  const int = (lo: number, hi: number) => Math.round(lo + r() * (hi - lo));
  const out: Array<[string, ProjectSpec]> = [];
  for (let i = 0; i < 100; i++) {
    const shape = pick(["one-wall", "L", "U", "galley"] as const);
    const walls = Array.from({ length: shape === "one-wall" ? 1 : shape === "U" ? 3 : 2 }, () => int(30, 300));
    const kitchen = {
      ...defaultKitchen(),
      shape,
      walls,
      uppers: r() < 0.8,
      upperHeight: pick([30, 36, 42]),
      tallUnits: int(0, 3),
      island: r() < 0.4 ? { length: int(24, 150), depth: pick([0, 24, 36, 42]), seats: r() < 0.5 } : undefined,
      peninsula: r() < 0.3 ? { length: int(12, 110), depth: pick([0, 30, 40]), seats: r() < 0.5 } : undefined,
      appliances: { sink: r() < 0.9, dishwasher: r() < 0.8, range: r() < 0.85, rangeWidth: pick([undefined, 24, 30, 36, 48]), fridge: r() < 0.85, fridgeWidth: pick([undefined, 24, 30, 36, 42, 48]), hood: r() < 0.6 },
    };
    const materials: Materials = { door: pick(["slab", "slim-shaker", "shaker"] as const), finish: pick(FINISHES), counter: pick(COUNTERS), hardware: pick(["brass", "black", "steel", "push"] as const) };
    out.push([`kitchen ${i}`, spec([{ id: `k${i}`, kind: "kitchen", name: "Kitchen", kitchen }], { materials })]);
  }
  return out;
}

/** Whole projects: several rooms, copies, extras, delivery only, business, big plan sets. */
function projectSpecs(): Array<[string, ProjectSpec]> {
  const r = rng(20261130);
  const pick = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)];
  const kinds: AreaKind[] = ["kitchen", "vanity", "closet", "paneling", "builtin", "bar"];
  const out: Array<[string, ProjectSpec]> = [];
  for (let i = 0; i < 40; i++) {
    const n = 1 + Math.floor(r() * 4);
    const areas: Area[] = [];
    for (let j = 0; j < n; j++) {
      const a = withId(makeArea(pick(kinds), areas), `a${i}-${j}`);
      if (r() < 0.3) a.materials = { finish: pick(FINISHES) };
      if (r() < 0.2) (a as Area & { count?: number }).count = 2 + Math.floor(r() * 3);
      areas.push(a);
    }
    const s = spec(areas, { materials: { door: pick(["slab", "slim-shaker", "shaker"] as const), finish: pick(FINISHES), counter: pick(COUNTERS), hardware: pick(["brass", "black", "steel", "push"] as const) } });
    if (i % 5 === 1) s.install = false;
    if (i % 7 === 2) s.projectType = "business";
    if (i % 11 === 3) s.source = { pages: 45, files: 2, read: "ai" };
    if (i % 6 === 4) s.extras = [{ id: "x1", label: "Extra", price: 450.5 }];
    out.push([`project ${i}`, s]);
  }
  return out;
}

const ALL_SPECS: Array<[string, ProjectSpec]> = [...KIND_SPECS, ...JUDGE_SPECS, ...sweepSpecs(), ...projectSpecs()];

/** The spec the Swift harness prices: a kitchen and a vanity with fixed ids. */
function fixtureSpec(): ProjectSpec {
  return spec([withId(makeArea("kitchen"), "k1"), withId(makeArea("vanity"), "v1")], {
    materials: { door: "shaker", finish: "shinnoki-s4-pure-walnut", counter: "none", hardware: "brass" },
  });
}

// ---------------------------------------------------------------- tests

describe("the bundle runs like the app runs it", () => {
  it("is plain JavaScript with no host objects: it loaded in a bare context", () => {
    expect(bundleText.length).toBeGreaterThan(10_000);
    expect(ctxHasProcess).toBe(false);
  });

  it("is small enough to ship (under 400 KB)", () => {
    expect(Buffer.byteLength(bundleText)).toBeLessThan(400 * 1024);
  });
});

describe("contract: every call answers { ok } or { error }, and never throws", () => {
  const kitchen = withId(makeArea("kitchen"), "k1");
  const vanity = withId(makeArea("vanity"), "v1");
  const s = spec([kitchen, vanity]);

  it("version names the commit it was built from", () => {
    const v = ok("version");
    expect(v.commit).toMatch(/^[0-9a-f]{7,}$/);
    expect(typeof v.built).toBe("string");
    expect(v.built.length).toBeGreaterThan(5);
    const head = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
    expect(v.commit).toBe(head);
  });

  it("makeArea and completeArea", () => {
    const made = ok("makeArea", { kind: "vanity", existing: [] });
    expect(made.kind).toBe("vanity");
    expect(made.name).toBe("Bathroom vanity");
    expect(made.vanity).toEqual({ width: 36, depth: 21, sinks: 1, mount: "floating" });
    expect(ok("makeArea", { kind: "vanity", existing: [vanity] }).name).toBe("Bathroom vanity 2");
    expect(ok("makeArea", { kind: "closet" }).closet.type).toBe("reach-in");
    const done = ok("completeArea", { area: { id: "", kind: "vanity", name: "" } });
    expect(done.id).toBeTruthy();
    expect({ ...done, id: "x" }).toEqual(viaJson({ ...completeArea({ id: "", kind: "vanity", name: "" }), id: "x" }));
  });

  it("specFromRead is the website's, planFileCount included", () => {
    const read: PlanRead = { pages: [{ index: 0, kind: "cabinet-plan", millwork: true }], areas: [withId(makeArea("kitchen"), "k9")], notes: [], model: "m", projectType: "business" };
    const base = spec([vanity]);
    const args = { spec: base, read, append: true, totalPages: 3, planFileCount: 2 };
    const got = ok("specFromRead", args);
    expect(got).toEqual(viaJson(specFromRead(base, read, { append: true, totalPages: 3, planFileCount: 2 })));
    expect(got.source.files).toBe(2);
    expect(got.projectType).toBe("business");
    expect(got.areas.map((a: Area) => a.id)).toEqual(["v1", "k9"]);
    expect(ok("specFromRead", { spec: base, read })).toEqual(viaJson(specFromRead(base, read, {})));
  });

  it("layout is layoutArea", () => {
    expect(ok("layout", { area: kitchen })).toEqual(viaJson(layoutArea(kitchen)));
  });

  it("price is the website's price, and null with no rooms", () => {
    expect(ok("price", { spec: s, table: TABLE })).toEqual(viaJson(withHandPricing(s, customerPrice(s, TABLE))));
    expect(ok("price", { spec: spec([]), table: TABLE })).toBeNull();
  });

  it("schedule is paymentSchedule", () => {
    for (const role of ["homeowner", "designer", "contractor"] as const)
      for (const install of [true, false]) expect(ok("schedule", { role, total: 24850, install })).toEqual(paymentSchedule(role, 24850, install));
  });

  it("drawings: the plan first ('From above'), then one elevation per run, as the Design step draws them", () => {
    const materials = resolveMaterials(s, kitchen);
    const layout = layoutArea(kitchen);
    const got = ok("drawings", { area: kitchen, spec: s, width: 330 }) as Array<{ title: string; svg: string; width: number; height: number }>;
    expect(got.map((d) => d.title)).toEqual(["From above", ...layout.runs.map((_, i) => runTitle(layout, i))]);
    expect(got.length).toBe(1 + layout.runs.length);
    expect(noRunningIds(got[0].svg)).toBe(noRunningIds(planSvg(layout, { theme: "dark", width: 330, area: kitchen, title: false, labels: "plain" })));
    layout.runs.forEach((_, i) => expect(noRunningIds(got[i + 1].svg)).toBe(noRunningIds(elevationSvg(layout, i, { theme: "dark", materials, width: 330, area: kitchen, title: false, labels: "plain" }))));
    for (const d of got) {
      expect(d.svg.startsWith("<svg")).toBe(true);
      expect(d.width).toBeGreaterThan(0);
      expect(d.height).toBeGreaterThan(0);
    }
    // the picked materials reach the elevations, an area's own over the project's
    const own = { ...kitchen, materials: { finish: "paint:navy", door: "shaker" as const } };
    const navy = ok("drawings", { area: own, spec: s, width: 330 });
    expect(noRunningIds(navy[1].svg)).toBe(noRunningIds(elevationSvg(layoutArea(own), 0, { theme: "dark", materials: resolveMaterials(s, own), width: 330, area: own, title: false, labels: "plain" })));
    expect(noRunningIds(navy[1].svg)).not.toBe(noRunningIds(got[1].svg));
    // with only an area it still draws (default materials, phone width)
    expect(ok("drawings", { area: vanity }).length).toBeGreaterThan(1);
  });

  it("sendDrawings: the drawings the website sends with a design (submit.ts), named as it names them", () => {
    const materials = resolveMaterials(s, kitchen);
    const layout = layoutArea(kitchen);
    const got = ok("sendDrawings", { area: kitchen, spec: s }) as Array<{ name: string; svg: string; width: number }>;
    expect(got.map((d) => d.name)).toEqual(["k1-plan.png", ...layout.runs.map((_, r) => `k1-wall-${r + 1}.png`)]);
    // light paper, 1600 px, the shop labels and titles (the owner reads these), as submit.ts drawingPictures
    expect(noRunningIds(got[0].svg)).toBe(noRunningIds(planSvg(layout, { theme: "light", width: 1600, area: kitchen })));
    layout.runs.forEach((_, r) => expect(noRunningIds(got[r + 1].svg)).toBe(noRunningIds(elevationSvg(layout, r, { theme: "light", materials, width: 1600, area: kitchen }))));
    for (const d of got) expect(d.width).toBe(1600);
    // a room's own picks reach its elevations
    const own = { ...kitchen, materials: { finish: "paint:navy" } };
    const navy = ok("sendDrawings", { area: own, spec: s });
    expect(noRunningIds(navy[1].svg)).toBe(noRunningIds(elevationSvg(layoutArea(own), 0, { theme: "light", materials: resolveMaterials(s, own), width: 1600, area: own })));
    expect(ok("sendDrawings", { area: vanity, spec: s })[0].name).toBe("v1-plan.png");
    expect(call("sendDrawings", { spec: s }).error).toEqual(expect.any(String));
  });

  it("materials: a room's picks over the project's, as resolveMaterials", () => {
    const panel = withId(makeArea("paneling"), "p1");
    const closet = withId(makeArea("closet"), "c1");
    const own = { ...kitchen, materials: { finish: "shinnoki-s4-pure-walnut", hardware: "black" as const } };
    for (const area of [kitchen, vanity, panel, closet, own]) expect(ok("materials", { spec: s, area }), area.id).toEqual(resolveMaterials(s, area));
    expect(ok("materials", { spec: s, area: panel })).toMatchObject({ counter: "none", hardware: "push" });
    expect(ok("materials", { spec: s, area: own })).toMatchObject({ finish: "shinnoki-s4-pure-walnut", hardware: "black", counter: s.materials.counter });
    expect(call("materials", { spec: s }).error).toEqual(expect.any(String));
  });

  it("capturePhotos: every photo URL the high-quality capture scene asks for (render3d MaterialLib, the scene's countertop rule)", async () => {
    // quality "high" is never low, and a scene that is not low asks for 2048 px photos
    const index = fs.readFileSync(path.join(ROOT, "src/lib/plans/render3d/index.ts"), "utf8");
    expect(index).toContain('const low = opts.quality === "low" || (opts.quality !== "high" && isPhone());');
    expect(index).toContain("maxTexture: low ? 1024 : 2048");
    expect(index).toContain("const stone = hasCounter(layout.kind) && layout.runs.some((r) => r.counter) ? lib.stone(materials.counter) : null;");

    // The URLs the real MaterialLib asks for, every photo failing so it tries each one in turn.
    const asked = new Set<string>();
    class FailingImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      crossOrigin = "";
      decoding = "";
      naturalWidth = 0;
      set src(url: string) {
        if (!url) return;
        asked.add(url);
        setTimeout(() => this.onerror?.(), 0);
      }
    }
    vi.stubGlobal("Image", FailingImage);
    // the drawn fallbacks need a 2D canvas jsdom does not have; they are not photos
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    try {
      const { MaterialLib } = await import("../render3d/materials");
      const { hasCounter } = await import("@plans/catalog.ts");
      const sceneAsks = async (sp: ProjectSpec): Promise<string[]> => {
        asked.clear();
        for (const area of sp.areas) {
          const lib = new MaterialLib({ maxTexture: 2048, anisotropy: 1 });
          const m = resolveMaterials(sp, area);
          const layout = layoutArea(area);
          const front = lib.front(m.finish);
          const stone = hasCounter(layout.kind) && layout.runs.some((r) => r.counter) ? lib.stone(m.counter) : null;
          await Promise.allSettled([front.ready, stone?.ready]);
        }
        return [...asked].sort();
      };
      const sorted = (v: string[]) => [...v].sort();

      const picks: Array<[string, string]> = [
        ["shinnoki-s4-pure-walnut", "raphael-calacatta-statuario"],
        [PAINT_COLORS[0].id, "none"],
        [LEAD_FINISHES[0], "own"],
        ...LEAD_FINISHES.map((f, i): [string, string] => [f, LEAD_COUNTERS[i % LEAD_COUNTERS.length]]),
      ];
      for (const [finish, counter] of picks) {
        const sp = spec([{ ...kitchen, materials: { finish, counter } }]);
        const want = await sceneAsks(sp);
        expect(sorted(ok("capturePhotos", { spec: sp })), `${finish} + ${counter}`).toEqual(want);
      }
      // 2048 px, through the page's own /swatch
      const walnut = ok("capturePhotos", { spec: spec([{ ...kitchen, materials: { finish: "shinnoki-s4-pure-walnut" } }]) }) as string[];
      expect(walnut.length).toBeGreaterThan(1);
      for (const u of walnut) expect(u).toMatch(/^\/swatch\?w=2048&u=https%3A%2F%2F/);
      // every room's own picks, once each; rooms with no countertop run ask for no countertop
      const own = { ...kitchen, materials: { finish: "shinnoki-s4-pure-walnut" } };
      const rooms = spec([own, vanity, withId(makeArea("paneling"), "p1"), withId(makeArea("closet"), "c1"), withId({ ...kitchen }, "k2")]);
      const all = ok("capturePhotos", { spec: rooms }) as string[];
      expect(new Set(all).size).toBe(all.length);
      expect(sorted(all)).toEqual(await sceneAsks(rooms));
      // paint and no countertop: nothing to fetch
      expect(ok("capturePhotos", { spec: spec([withId(makeArea("paneling"), "p1")], { materials: { ...s.materials, finish: PAINT_COLORS[0].id } }) })).toEqual([]);
      expect(call("capturePhotos", {}).error).toEqual(expect.any(String));
    } finally {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
  });

  it("tags: the short tags that link a room to its marks on the plan (K1, V1, V2 ...)", () => {
    const areas = [kitchen, vanity, withId(makeArea("vanity"), "v2"), withId(makeArea("bar"), "r1")];
    expect(ok("tags", { areas })).toEqual(areaTags(areas));
    expect(ok("tags", { areas })).toEqual({ k1: "K1", v1: "V1", v2: "V2", r1: "R1" });
    expect(ok("tags", { areas: [] })).toEqual({});
  });

  it("catalog: doors, handles, lead picks, the five finish tabs, countertops and paint, all FinishInfo", () => {
    const c = ok("catalog");
    expect(c.doors).toEqual(viaJson(DOOR_STYLES));
    expect(c.hardware).toEqual(viaJson(HARDWARE_STYLES));
    expect(c.leadFinishes).toEqual(viaJson(LEAD_FINISHES.map(lookupFinish)));
    expect(c.leadCounters).toEqual(viaJson(LEAD_COUNTERS.map(lookupFinish)));
    expect(c.counters).toEqual(viaJson(counterOptions()));
    expect(c.paints).toEqual(viaJson(PAINT_COLORS.map((p) => lookupFinish(p.id))));
    expect(c.finishTabs.map((t: { id: string }) => t.id)).toEqual(["Tafisa", "Shinnoki", "Egger", "More", "Painted"]);
    expect(c.finishTabs.map((t: { label: string }) => t.label)).toEqual(["Tafisa", "Shinnoki", "Egger", "Laminate and gloss", "Painted"]);
    for (const t of c.finishTabs) {
      expect(t.blurb.length).toBeGreaterThan(10);
      expect(t.items.length).toBeGreaterThan(0);
    }
    expect(c.finishTabs[3].blurb).toBe("Extra-tough laminate from Wilsonart, and high-gloss acrylic from AGT. Easy to clean.");
    expect(new Set(c.finishTabs[3].items.map((f: { brand: string }) => f.brand))).toEqual(new Set(["Wilsonart", "AGT"]));
    expect(c.finishTabs[4].items.map((f: { id: string }) => f.id)).toEqual(PAINT_COLORS.map((p) => p.id));
    expect(c.leadFinishes.length).toBe(LEAD_FINISHES.length);
    expect(c.leadFinishes.every(Boolean)).toBe(true);
  });

  it("finish looks one up, or says null", () => {
    expect(ok("finish", { id: "shinnoki-s4-pure-walnut" })).toEqual(viaJson(lookupFinish("shinnoki-s4-pure-walnut")));
    expect(ok("finish", { id: "paint:navy" }).hex).toBe("#2F3B4E");
    expect(ok("finish", { id: "nothing-like-this" })).toBeNull();
  });

  it("words: the website's plain words, with the install lists for this job", () => {
    const w = ok("words", { install: true });
    expect(w.areas).toEqual(viaJson(AREA_WORDS));
    expect(w.doors).toEqual(DOOR_WORDS);
    expect(w.hardware).toEqual(HARDWARE_WORDS);
    expect(w.included).toEqual(includedFor(true).included);
    expect(w.notIncluded).toEqual(includedFor(true).notIncluded);
    expect(w.privacy).toBe(PRIVACY_WORDS);
    expect(w.photoAI).toBe(PHOTO_AI_WORDS);
    expect(w.readerOff).toBe(READER_OFF_WORDS);
    expect(w.busy).toBe(BUSY_WORDS);
    expect(w.timing).toEqual(TIMING_WORDS);
    const delivery = ok("words", { install: false });
    expect(delivery.included).not.toContain("Installation");
    expect(delivery.notIncluded[0]).toBe("Installation");
  });

  it("describe: the summary and the 'please check' words", () => {
    const unsure = { ...kitchen, check: "island length", confidence: 0.5 };
    expect(ok("describe", { area: unsure })).toEqual(viaJson({ summary: areaSummary(unsure), check: checkWords(unsure) }));
    expect(ok("describe", { area: vanity }).check).toBeNull();
    expect(ok("describe", { area: vanity }).summary).toBe("Vanity 3 ft wide, 1 sink, floating on the wall.");
  });

  it("checks: kitchen planning in customer words", () => {
    const checks = layoutArea(kitchen).checks;
    const { good, fixes, closing } = customerChecks(checks);
    expect(ok("checks", { checks })).toEqual({ good, fixes: closing ? [...fixes, closing] : fixes });
    // the app shows one list, so the promise to help is its last line
    expect(ok("checks", { checks: [{ id: "sink", ok: false, text: "x" }] }).fixes).toHaveLength(2);
  });

  it("planReads, normRead, combineReads and context are the reading helpers", () => {
    const pages = Array.from({ length: 30 }, (_, i) => ({ index: i, kind: (i % 3 ? "cabinet-plan" : "cover") as "cabinet-plan" | "cover", millwork: i % 3 > 0, score: 0.5 + (i % 5) / 10, areas: [`Room ${i % 4}`] }));
    expect(ok("planReads", { pages, perRead: 8, maxReads: 3 })).toEqual(viaJson(planReads(pages, 8, 3)));
    expect(ok("planReads", { pages })).toEqual(viaJson(planReads(pages)));

    const res = {
      pages: [{ index: 0, kind: "cabinet-plan", millwork: true }],
      kitchens: [
        {
          name: "Kitchen",
          sources: [{ page: 0, box: [100, 100, 400, 500] }],
          measure: "printed",
          basis: "printed",
          shape: "L",
          walls: [150, 96],
          uppers: true,
          upperHeight: 36,
          ceiling: 96,
          tallUnits: 0,
          island: null,
          peninsula: null,
          appliances: { sink: true, dishwasher: true, range: true, rangeWidth: 30, fridge: true, fridgeWidth: 36, hood: true },
          cabinets: [],
          confidence: 0.92,
        },
      ],
      vanities: [],
      closets: [],
      paneling: [],
      builtins: [],
      bars: [],
      notes: ["n"],
    };
    const normed = ok("normRead", { res, indexes: [0], model: "m" });
    expect(normed).toEqual(viaJson(normRead(res, [0], "m")));
    expect(normed.areas).toHaveLength(1);

    const reads: PlanRead[] = [viaJson(normRead(res, [0], "m"))];
    expect(ok("combineReads", { reads })).toEqual(viaJson(combineReads(reads)));
    const triaged = [{ index: 0, kind: "other" as const, millwork: false, score: 0.9 }];
    expect(ok("combineReads", { reads, triaged })).toEqual(viaJson(combineReads(reads, triaged)));

    const found = [normed.areas[0]];
    expect(ok("context", { areas: found })).toBe(contextFrom(found));
    expect(ok("context", { areas: found })).toContain("Kitchen");
    expect(ok("context", { areas: found, customer: "Dana" })).toBe(contextFrom(found, "Dana"));
  });

  it("an unknown name, bad JSON and bad arguments answer { error }, never throw", () => {
    expect(call("nope")).toEqual({ error: expect.stringContaining("nope") });
    expect(JSON.parse(rawCall("price", "not json")).error).toEqual(expect.any(String));
    expect(call("layout", {}).error).toEqual(expect.any(String));
    expect(call("price", { spec: { version: 1, areas: [{}], materials: {} }, table: {} }).error).toEqual(expect.any(String));
    // names that only exist on every object are not calls
    for (const name of ["toString", "constructor", "__proto__", "hasOwnProperty", ""]) expect(call(name).error, name).toEqual(expect.any(String));
    // an empty argument string means no arguments
    expect(JSON.parse(rawCall("version", "")).ok.commit).toBeTruthy();
  });
});

describe("parity: the bundle prices exactly like the website", () => {
  it("covers every kind of room, the judge's kitchens, 100 random kitchens and whole projects", () => {
    expect(ALL_SPECS.length).toBeGreaterThanOrEqual(6 + 9 + 100 + 40);
  });

  it("every price is equal to the cent (deep equal after JSON)", () => {
    let hand = 0;
    for (const [name, s] of ALL_SPECS) {
      const expected = viaJson(withHandPricing(s, customerPrice(s, TABLE)));
      const got = call("price", { spec: s, table: TABLE });
      expect(got.error, name).toBeUndefined();
      expect(got.ok, name).toEqual(expected);
      if (expected?.handPriced) hand++;
    }
    // the sweep reaches the hand-priced paths too (business, big plan sets)
    expect(hand).toBeGreaterThan(3);
    // every held price is worked out twice, here and in the bundle: minutes on a small CI machine
  }, 400_000);

  it("layout and describe agree for every room", () => {
    for (const [name, s] of ALL_SPECS.slice(0, 60)) {
      for (const area of s.areas) {
        expect(ok("layout", { area }), name).toEqual(viaJson(layoutArea(area)));
        expect(ok("describe", { area }), name).toEqual(viaJson({ summary: areaSummary(area), check: checkWords(area) }));
      }
    }
  }, 60_000);
});

describe("the bundle holds nothing private", () => {
  it("was built from the shared code only: no cost engine, no rates, no packages", () => {
    const inputs = Object.keys(meta.inputs);
    expect(inputs.length).toBeGreaterThan(10);
    expect(inputs.filter((p) => /_shared\/plans\/(engine|rates(\.example|\.types)?)\.ts$/.test(p))).toEqual([]);
    // the one engine.ts in it is the app's own entry, not the server's cost engine
    expect(inputs.filter((p) => p.endsWith("/engine.ts") || p === "engine.ts")).toEqual(["src/lib/plans/native/engine.ts"]);
    expect(inputs.filter((p) => p.endsWith("rates.ts"))).toEqual([]);
    expect(inputs.filter((p) => p.includes("node_modules"))).toEqual([]);
    expect(inputs.filter((p) => /react|zustand/i.test(p))).toEqual([]);
  });

  it("does not mention rates.ts, and has no screen or store code", () => {
    expect(bundleText).not.toContain("rates.ts");
    expect(bundleText).not.toMatch(/zustand/i);
    expect(bundleText).not.toMatch(/react\.element|createElement|useState|useEffect/);
  });

  it("the build refuses a bundle with our costs (or a package) in it", () => {
    const clean = ["src/lib/plans/native/engine.ts", "supabase/functions/_shared/plans/sell.ts"];
    expect(bundleProblems({ inputs: clean, text: "var a=1" })).toEqual([]);
    expect(bundleProblems({ inputs: [...clean, "supabase/functions/_shared/plans/rates.ts"], text: "" }).length).toBeGreaterThan(0);
    expect(bundleProblems({ inputs: [...clean, "supabase/functions/_shared/plans/engine.ts"], text: "" }).length).toBeGreaterThan(0);
    expect(bundleProblems({ inputs: [...clean, "supabase/functions/_shared/plans/rates.example.ts"], text: "" }).length).toBeGreaterThan(0);
    expect(bundleProblems({ inputs: [...clean, "node_modules/react/index.js"], text: "" }).length).toBeGreaterThan(0);
    expect(bundleProblems({ inputs: clean, text: 'import "./rates.ts"' }).length).toBeGreaterThan(0);
  });
});

describe("fixtures for the Swift check harness (ios-native/PlansCheck/fixtures)", () => {
  const files = {
    spec: path.join(FIXTURES, "spec-kitchen-vanity.json"),
    table: path.join(FIXTURES, "table.json"),
    expected: path.join(FIXTURES, "price-expected.json"),
  };
  const text = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`;

  const fresh = () => {
    const s = fixtureSpec();
    const got = call("price", { spec: s, table: TABLE });
    if (got.error !== undefined) throw new Error(got.error);
    return { spec: s, table: TABLE, expected: got.ok };
  };

  it("the fixture spec is a kitchen and a vanity with fixed ids, in shaker, a real panel, no counter, brass", () => {
    const s = fixtureSpec();
    expect(s.areas.map((a) => [a.id, a.kind])).toEqual([
      ["k1", "kitchen"],
      ["v1", "vanity"],
    ]);
    expect(s.materials).toEqual({ door: "shaker", finish: "shinnoki-s4-pure-walnut", counter: "none", hardware: "brass" });
    expect(lookupFinish(s.materials.finish)).toBeDefined();
  });

  it("the table fixture comes from the example rates", () => {
    expect(TABLE.version).toBe("example");
  });

  it(UPDATE ? "rewrites the fixtures (UPDATE_PLANS_FIXTURES)" : "the committed fixtures equal a fresh computation", () => {
    const f = fresh();
    expect(f.expected).toEqual(viaJson(withHandPricing(f.spec, customerPrice(f.spec, f.table))));
    expect(f.expected.total.mid).toBeGreaterThan(0);
    if (UPDATE) {
      fs.mkdirSync(FIXTURES, { recursive: true });
      fs.writeFileSync(files.spec, text(f.spec));
      fs.writeFileSync(files.table, text(f.table));
      fs.writeFileSync(files.expected, text(f.expected));
      return;
    }
    for (const file of Object.values(files)) expect(fs.existsSync(file), `${path.relative(ROOT, file)} is missing: run with UPDATE_PLANS_FIXTURES=1`).toBe(true);
    expect(JSON.parse(fs.readFileSync(files.spec, "utf8"))).toEqual(viaJson(f.spec));
    expect(JSON.parse(fs.readFileSync(files.table, "utf8"))).toEqual(viaJson(f.table));
    expect(JSON.parse(fs.readFileSync(files.expected, "utf8"))).toEqual(viaJson(f.expected));
  });
});

describe("the committed app bundles are current", () => {
  const stamp = (s: string) => s.replace(/commit:"[^"]*",built:"[^"]*"/g, 'commit:"X",built:"X"');
  const RES = path.join(ROOT, "ios-native/GreenCabinets/Resources/Plans");
  const hint = "run: npm run build:ios-plans";

  it("plans-engine.js equals a fresh build (commit and built date ignored)", () => {
    const committed = fs.readFileSync(path.join(RES, "plans-engine.js"), "utf8");
    expect(stamp(committed) === stamp(bundleText), `plans-engine.js is stale, ${hint}`).toBe(true);
  });

  it("plans-panel.js and plans-panel.html equal a fresh build", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "plans-panel-"));
    execFileSync(process.execPath, [path.join(ROOT, "scripts/build-ios-plans.mjs"), "--panel-only", "--out", dir], { cwd: ROOT, stdio: "pipe" });
    for (const f of ["plans-panel.js", "plans-panel.html"]) {
      const fresh = fs.readFileSync(path.join(dir, f), "utf8");
      const committed = fs.readFileSync(path.join(RES, f), "utf8");
      expect(stamp(committed) === stamp(fresh), `${f} is stale, ${hint}`).toBe(true);
    }
  }, 120_000);
});
