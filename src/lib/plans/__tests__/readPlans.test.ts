import { describe, expect, it, vi } from "vitest";
import { combineReads, pickPages, readPlans, PlanReadError, MAX_READ_PAGES, QUARTERS } from "../readPlans";
import { checkPage, checkPages, type InPage, pageParts } from "../../../../supabase/functions/plan-read/pages.ts";
import type { PlanPageImage } from "../pdf";
import type { PlanPage, PlanRead } from "@plans/types.ts";
import { finalizeAreas, normArea, normBox, normRead, parseFeetInches, mergeAreas } from "../../../../supabase/functions/plan-read/normalize.ts";

const page = (index: number): PlanPageImage => ({
  index,
  fileName: "plans.pdf",
  pageNo: index + 1,
  width: 1728,
  height: 1296,
  getImage: async (longSide: number) => ({ blob: new Blob(["x"]), base64: `IMG${index}_${longSide}`, width: longSide, height: Math.round(longSide * 0.75) }),
});

const vanityRaw = (name: string, width: unknown, page = 0, extra: Record<string, unknown> = {}) => ({
  kind: "vanity",
  name,
  vanity: { width, depth: 21, sinks: 1, mount: "floating" },
  sources: [{ page, box: [100, 100, 300, 400] }],
  confidence: 0.95,
  ...extra,
});

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("normalize", () => {
  it("parses feet and inches", () => {
    expect(parseFeetInches(`4'-10"`)).toBe(58);
    expect(parseFeetInches(`2'-1 1/2"`)).toBe(25.5);
    expect(parseFeetInches(`13'-6"`)).toBe(162);
    expect(parseFeetInches(`139"`)).toBe(139);
    expect(parseFeetInches(`3'`)).toBe(36);
    expect(parseFeetInches(`36 1/2`)).toBe(36.5);
  });

  it("cleans boxes", () => {
    expect(normBox([300, 400, 100, 100])).toEqual([100, 100, 300, 400]);
    expect(normBox([0.1, 0.2, 0.3, 0.4])).toEqual([100, 200, 300, 400]);
    expect(normBox([-5, 0, 2000, 500])).toEqual([0, 0, 1000, 500]);
    expect(normBox([1, 2, 3])).toBeUndefined();
    expect(normBox([5, 5, 5, 5])).toBeUndefined();
  });

  it("clamps sizes, fills defaults and flags what it changed", () => {
    const a = normArea(vanityRaw("Vanity", 900), new Set([0]))!;
    expect(a.vanity!.width).toBe(144);
    expect(a.confidence).toBeLessThanOrEqual(0.5);
    expect(a.check).toMatch(/Please check/);

    const k = normArea({ kind: "kitchen", name: "Kitchen", kitchen: { shape: "U", walls: [100, "12'-0\"", 90], upperHeight: 40, appliances: {} }, sources: [{ page: 0, box: [1, 1, 500, 500] }], confidence: 0.9 }, new Set([0]))!;
    expect(k.kitchen!.walls).toEqual([100, 144, 90]);
    expect(k.kitchen!.upperHeight).toBe(42);
    expect(k.kitchen!.ceiling).toBe(96);
    expect(k.kitchen!.appliances.rangeWidth).toBe(30);
    expect(k.confidence).toBe(0.9);
    expect(k.check).toBeUndefined();
  });

  it("fits the kitchen shape to the runs read", () => {
    const k = normArea({ kind: "kitchen", name: "Kitchen", kitchen: { shape: "one-wall", walls: [120, 96] }, confidence: 0.9 }, new Set([0]))!;
    expect(k.kitchen!.shape).toBe("L");
    expect(k.kitchen!.walls).toEqual([120, 96]);
    const g = normArea({ kind: "kitchen", name: "Kitchen", kitchen: { shape: "U", walls: [120] }, confidence: 0.9 }, new Set([0]))!;
    expect(g.kitchen!.shape).toBe("one-wall");
  });

  it("reads cabinet codes as printed and counts repeats", () => {
    const k = normArea(
      { kind: "kitchen", name: "Kitchen", kitchen: { shape: "L", walls: [120, 96], cabinets: ["W3036", "w3036", "TP302494.8", "B24", 'F3-1/2"32', "DW", "", { code: "ZZ12", kind: "other", width: 12 }] } },
      new Set([0]),
    )!;
    const cabs = k.kitchen!.cabinets!;
    const by = (code: string) => cabs.find((c) => c.code === code)!;
    expect(by("W3036")).toMatchObject({ kind: "wall", width: 30, height: 36, qty: 2 });
    expect(by("TP302494.8")).toMatchObject({ kind: "tall", width: 30, depth: 24, qty: 1 });
    expect(by("B24")).toMatchObject({ kind: "base", width: 24, qty: 1 });
    expect(by('F3-1/2"32')).toMatchObject({ kind: "filler", width: 3.5 });
    expect(by("DW")).toMatchObject({ kind: "appliance" });
    expect(by("ZZ12")).toMatchObject({ kind: "other", width: 12 });
    expect(cabs).toHaveLength(6);
  });

  it("drops junk areas and sources on pages that were not sent", () => {
    expect(normArea({ kind: "toilet", name: "WC" }, new Set([0]))).toBeUndefined();
    const a = normArea(vanityRaw("Vanity", 30, 7), new Set([0]))!;
    expect(a.sources).toEqual([]);
    expect(a.confidence).toBeLessThanOrEqual(0.6);
  });

  it("never lets a long dash into customer text", () => {
    const a = normArea(vanityRaw("Bath — vanity", 30, 0, { check: "Please check — the width" }), new Set([0]))!;
    expect(a.name).not.toMatch(/[–—]/);
    expect(a.check).not.toMatch(/[–—]/);
  });

  it("gives unique ids and names, and a check line when unsure", () => {
    const areas = finalizeAreas([
      normArea(vanityRaw("Bathroom vanity", 30), new Set([0]))!,
      normArea(vanityRaw("Bathroom vanity", 36, 0, { sources: [{ page: 0, box: [600, 600, 800, 900] }] }), new Set([0]))!,
      normArea(vanityRaw("Bathroom vanity", 48, 0, { confidence: 0.4, sources: [{ page: 0, box: [400, 0, 500, 90] }] }), new Set([0]))!,
    ]);
    expect(areas.map((a) => a.id)).toEqual(["a1", "a2", "a3"]);
    expect(areas.map((a) => a.name)).toEqual(["Bathroom vanity", "Bathroom vanity 2", "Bathroom vanity 3"]);
    expect(areas[0].check).toBeUndefined();
    expect(areas[2].check).toBe("Please check the vanity width.");
  });

  it("keeps two same-named vanities of different sizes from one read, merges the same one across reads", () => {
    const one = normRead({ areas: [vanityRaw("Bathroom vanity", 30, 0), vanityRaw("Bathroom vanity", 48, 1)] }, [0, 1], "m");
    expect(one.areas).toHaveLength(2);
    // The same vanity on its plan page and its elevation page is one vanity.
    const twice = normRead({ areas: [vanityRaw("Bathroom vanity", 30, 0), vanityRaw("Bathroom vanity", 30, 1)] }, [0, 1], "m");
    expect(twice.areas).toHaveLength(1);
    expect(twice.areas[0].sources).toHaveLength(2);
    const a = normArea(vanityRaw("Main bar vanity", 30, 0, { confidence: 0.6 }), new Set([0, 1]))!;
    const b = normArea(vanityRaw("Main bar vanity", 31, 1, { confidence: 0.9 }), new Set([0, 1]))!;
    const merged = mergeAreas([[a], [b]]);
    expect(merged).toHaveLength(1);
    expect(merged[0].vanity!.width).toBe(31);
    expect(merged[0].sources).toHaveLength(2);
  });

  it("reads the per-kind lists the model answers in", () => {
    const r = normRead(
      {
        pages: [],
        kitchens: [{ name: "Kitchen", sources: [{ page: 0, box: [10, 10, 500, 600] }], measure: "Range wall 12+36+30 = 78", shape: "one-wall", walls: [78], uppers: true, upperHeight: 36, tallUnits: 0, island: null, appliances: { sink: true, dishwasher: true, range: true, fridge: false, hood: true }, cabinets: [], confidence: 0.92 }],
        vanities: [{ name: "Powder room vanity", sources: [{ page: 1, box: [600, 100, 700, 400] }], measure: `4'-10" shelf`, width: 58, depth: 16, sinks: 1, mount: "floating", confidence: 0.9, check: "", notes: "Vessel sink" }],
        closets: [],
        paneling: [],
        builtins: [],
        bars: [],
        notes: [],
      },
      [0, 1],
      "m",
    );
    expect(r.areas.map((a) => [a.id, a.kind, a.name])).toEqual([
      ["a1", "kitchen", "Kitchen"],
      ["a2", "vanity", "Powder room vanity"],
    ]);
    expect(r.areas[0].kitchen!.walls).toEqual([78]);
    expect(r.areas[0].kitchen!.island).toBeUndefined();
    expect(r.areas[1].vanity).toEqual({ width: 58, depth: 16, sinks: 1, mount: "floating" });
    expect(r.areas[1].notes).toBe(`Vessel sink Sizes: 4'-10" shelf`);
  });

  it("lists every page sent even if the model skipped one", () => {
    const r = normRead({ pages: [{ index: 1, kind: "elevation", millwork: true, title: "A-401" }], areas: [], notes: ["x"] }, [0, 1], "m");
    expect(r.pages).toEqual([
      { index: 0, kind: "other", millwork: false },
      { index: 1, kind: "elevation", millwork: true, title: "A-401" },
    ]);
  });
});

describe("pickPages", () => {
  const p = (index: number, score: number, kind: PlanPage["kind"], millwork = score >= 0.5, areas?: string[]): PlanPage => ({ index, kind, millwork, score, areas });

  it("reads the best pages first, in page order, at most 8 per read", () => {
    const pages = Array.from({ length: 30 }, (_, i) => p(i, i % 3 === 0 ? 1 : 0.1, i % 3 === 0 ? "elevation" : "other"));
    const groups = pickPages(pages, 8, 3);
    expect(groups.flat()).toHaveLength(10);
    for (const g of groups) {
      expect(g.length).toBeLessThanOrEqual(8);
      expect([...g].sort((a, b) => a - b)).toEqual(g);
    }
    expect(groups.flat().every((i) => i % 3 === 0)).toBe(true);
  });

  it("keeps pages about the same room in the same read", () => {
    const pages = [p(0, 0.9, "elevation", true, ["Main bar"]), p(5, 1, "cabinet-plan", true, ["Cellar bar"]), p(9, 0.9, "elevation", true, ["Main bar"])];
    const groups = pickPages(pages, 2, 3);
    const withMain = groups.find((g) => g.includes(0))!;
    expect(withMain).toContain(9);
  });

  it("falls back to a few floor plans when nothing looks like millwork", () => {
    const pages = [p(0, 0, "cover", false), p(1, 0.3, "floor-plan", false), p(2, 0.1, "other", false)];
    expect(pickPages(pages)).toEqual([[1]]);
    expect(pickPages([p(0, 0, "cover", false)])).toEqual([]);
  });
});

describe("readPlans", () => {
  it("sends up to 8 pages straight to read with the site keys and honest progress", async () => {
    const calls: Array<{ url: string; headers: Record<string, string>; body: any }> = [];
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      calls.push({ url, headers: init.headers as Record<string, string>, body });
      return jsonResponse({
        pages: body.pages.map((pg: any) => ({ index: pg.index, kind: "elevation", millwork: true })),
        areas: [vanityRaw("Bathroom vanity", 48, 0), vanityRaw("Bathroom vanity", 30, 2)],
        notes: [],
        model: "test-model",
      });
    });
    const progress: string[] = [];
    const out = await readPlans([page(0), page(1), page(2)], (p) => progress.push(`${p.stage}:${p.message}`), {
      endpoint: "https://x.test/functions/v1/plan-read",
      apiKey: "anon",
      fetch: fetchMock as unknown as typeof fetch,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://x.test/functions/v1/plan-read");
    expect(calls[0].headers.apikey).toBe("anon");
    expect(calls[0].headers.Authorization).toBe("Bearer anon");
    expect(calls[0].body.action).toBe("read");
    expect(calls[0].body.pages.map((p: any) => p.image)).toEqual(["IMG0_2200", "IMG1_2200", "IMG2_2200"]);
    expect(out.areas.map((a) => `${a.id} ${a.name}`)).toEqual(["a1 Bathroom vanity", "a2 Bathroom vanity 2"]);
    expect(out.model).toBe("test-model");
    expect(out.partial).toBe(false);
    expect(out.source).toEqual({ pages: 3, files: 1, read: "ai" });
    expect(out.failedPages).toBeUndefined();
    expect(progress).toContain("reading:Reading page 2 of 3");
    expect(progress[progress.length - 1]).toBe("done:Found 2 items to price");
  });

  it("triages big sets first and reads only the useful pages", async () => {
    const pages = Array.from({ length: 20 }, (_, i) => page(i));
    const actions: string[] = [];
    let readPages: number[] = [];
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      actions.push(body.action);
      if (body.action === "triage") {
        expect(body.pages[0].image).toMatch(/_768$/);
        return jsonResponse({ pages: body.pages.map((pg: any) => ({ index: pg.index, kind: pg.index >= 15 ? "elevation" : "other", millwork: pg.index >= 15, score: pg.index >= 15 ? 1 : 0 })) });
      }
      readPages = body.pages.map((pg: any) => pg.index);
      return jsonResponse({ pages: [], areas: [vanityRaw("Vanity", 36, 15)], notes: [], model: "m" });
    });
    const out = await readPlans(pages, undefined, { endpoint: "https://x.test/f", apiKey: "k", fetch: fetchMock as unknown as typeof fetch });
    expect(actions).toEqual(["triage", "read"]);
    expect(readPages).toEqual([15, 16, 17, 18, 19]);
    expect(out.pages).toHaveLength(20);
    expect(out.pages[15].kind).toBe("elevation");
    expect(out.areas).toHaveLength(1);
  });

  it("shows the function's own error words and does not retry a 429", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ error: "You have read a lot of plans in the last hour." }, 429));
    await expect(readPlans([page(0)], undefined, { endpoint: "https://x.test/f", fetch: fetchMock as unknown as typeof fetch })).rejects.toThrow("You have read a lot of plans in the last hour.");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("never repeats an error the function answered itself (it already retried the model)", async () => {
    const fetchMock = vi.fn(async () => new Response('  {"error":"Our plan reader is busy right now.","status":503,"code":"busy"}', { status: 200 }));
    const err = await readPlans([page(0)], undefined, { endpoint: "https://x.test/f", fetch: fetchMock as unknown as typeof fetch }).catch((e) => e);
    expect(err).toBeInstanceOf(PlanReadError);
    expect(err.code).toBe("busy");
    expect(err.message).toMatch(/busy/);
    expect(err.source).toEqual({ pages: 1, files: 1, read: "failed" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("reads errors that arrive inside a 200 stream and retries once on a server error", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('    {"error":"We could not read these plans right now.","status":502}', { status: 200 }))
      .mockResolvedValueOnce(new Response(`   ${JSON.stringify({ pages: [], areas: [vanityRaw("Vanity", 24, 0)], notes: [], model: "m" })}`, { status: 200 }));
    const out = await readPlans([page(0)], undefined, { endpoint: "https://x.test/f", fetch: fetchMock as unknown as typeof fetch });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(out.areas[0].vanity!.width).toBe(24);
  });

  it("refuses an empty upload", async () => {
    await expect(readPlans([])).rejects.toBeInstanceOf(PlanReadError);
  });

  it("combines reads with pages from triage", () => {
    const r1: PlanRead = { pages: [{ index: 0, kind: "elevation", millwork: true }], areas: finalizeAreas([normArea(vanityRaw("Hall bath vanity", 30, 0), new Set([0]))!]), notes: ["a"], model: "m1" };
    const r2: PlanRead = { pages: [{ index: 1, kind: "elevation", millwork: true }], areas: finalizeAreas([normArea(vanityRaw("Hall bath vanity", 30, 1), new Set([1]))!]), notes: ["a", "b"], model: "m1" };
    const out = combineReads([r1, r2], [{ index: 0, kind: "other", millwork: false, score: 0.9 }, { index: 1, kind: "other", millwork: false }, { index: 2, kind: "cover", millwork: false }]);
    expect(out.pages.map((p) => p.kind)).toEqual(["elevation", "elevation", "cover"]);
    expect(out.pages[0].score).toBe(0.9);
    expect(out.areas).toHaveLength(1);
    expect(out.areas[0].sources).toHaveLength(2);
    expect(out.notes).toEqual(["a", "b"]);
    expect(out.model).toBe("m1");
  });

  it("caps a read at the page limit", () => {
    expect(MAX_READ_PAGES).toBe(8);
  });
});

describe("partial reads say what was left out", () => {
  const set = (n: number) => Array.from({ length: n }, (_, i) => page(i));
  const elevation = (pg: any) => ({ index: pg.index, kind: "elevation", millwork: true, score: 1, areas: [`Room ${pg.index}`] });
  const opts = (fetchMock: unknown) => ({ endpoint: "https://x.test/f", fetch: fetchMock as typeof fetch });

  it("lists useful pages over the reading budget as skipped", async () => {
    const reads: number[][] = [];
    const fetchMock = vi.fn(async (_u: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      if (body.action === "triage") return jsonResponse({ pages: body.pages.map(elevation) });
      reads.push(body.pages.map((p: any) => p.index));
      return jsonResponse({ pages: [], areas: [vanityRaw(`Vanity ${body.pages[0].index}`, 30, body.pages[0].index)], notes: [], model: "m" });
    });
    const out = await readPlans(set(30), undefined, opts(fetchMock));
    expect(reads.flat()).toHaveLength(24);
    expect(out.skippedPages).toHaveLength(6);
    expect(out.skippedPages!.some((i) => reads.flat().includes(i))).toBe(false);
    expect(out.partial).toBe(true);
    expect(out.source).toEqual({ pages: 30, files: 1, read: "partial", skipped: 6 });
    expect(out.failedPages).toBeUndefined();
  });

  it("keeps the pages triage could not sort, and the parts that failed to read", async () => {
    let readNo = 0;
    const fetchMock = vi.fn(async (_u: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      if (body.action === "triage") {
        return jsonResponse({ pages: body.pages.map((pg: any) => (pg.index < 16 ? elevation(pg) : { index: pg.index, kind: "other", millwork: false })), failed: [16, 17], code: "failed" });
      }
      readNo++;
      if (readNo === 2) return new Response('  {"error":"We could not read these plans right now.","status":502,"code":"failed"}', { status: 200 });
      return jsonResponse({ pages: [], areas: [vanityRaw(`Vanity ${body.pages[0].index}`, 30, body.pages[0].index)], notes: [], model: "m" });
    });
    const out = await readPlans(set(20), undefined, opts(fetchMock));
    expect(fetchMock).toHaveBeenCalledTimes(3); // triage + 2 reads, the failed read not repeated
    expect(out.areas).toHaveLength(1);
    expect(out.failedPages).toEqual(expect.arrayContaining([16, 17]));
    expect(out.failedPages!.length).toBe(2 + 8);
    expect(out.failedCode).toBe("failed");
    expect(out.partial).toBe(true);
    expect(out.source!.read).toBe("partial");
    // Every page not read counts for pricing (a skipped page sends the job to hand pricing).
    expect(out.source!.skipped).toBe(10);
  });

  it("stops calling once the reader is busy, and says so", async () => {
    const actions: string[] = [];
    const fetchMock = vi.fn(async (_u: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      actions.push(body.action);
      if (body.action === "triage") return jsonResponse({ pages: body.pages.map(elevation) });
      return new Response('  {"error":"Our plan reader is busy right now.","status":503,"code":"busy"}', { status: 200 });
    });
    const err = await readPlans(set(20), undefined, opts(fetchMock)).catch((e) => e);
    expect(actions).toEqual(["triage", "read"]);
    expect(err).toBeInstanceOf(PlanReadError);
    expect(err.code).toBe("busy");
    expect(err.source).toEqual({ pages: 20, files: 1, read: "failed" });
  });

  it("stops sorting a big set when the reader is busy", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ error: "Our plan reader is busy right now.", status: 503, code: "busy" }, 503));
    const err = await readPlans(set(50), undefined, opts(fetchMock)).catch((e) => e);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(err.code).toBe("busy");
  });

  it("returns the first part when a later part hits the busy reader", async () => {
    let readNo = 0;
    const fetchMock = vi.fn(async (_u: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      if (body.action === "triage") return jsonResponse({ pages: body.pages.map(elevation) });
      readNo++;
      if (readNo >= 2) return jsonResponse({ error: "busy", status: 503, code: "busy" }, 503);
      return jsonResponse({ pages: [], areas: [vanityRaw("Vanity", 30, body.pages[0].index)], notes: [], model: "m" });
    });
    const out = await readPlans(set(24), undefined, opts(fetchMock));
    expect(readNo).toBe(2); // the third part is not even tried
    expect(out.areas).toHaveLength(1);
    expect(out.failedPages).toHaveLength(16);
    expect(out.failedCode).toBe("busy");
  });
});

describe("what the reader passes on for pricing", () => {
  const set = (n: number) => Array.from({ length: n }, (_, i) => page(i));
  const elevation = (pg: any) => ({ index: pg.index, kind: "elevation", millwork: true, score: 1, areas: ["Unit kitchen"] });

  it("says whether the plans are for a home or a business", async () => {
    const reply = (projectType: string) =>
      vi.fn(async () => jsonResponse({ pages: [{ index: 0, kind: "elevation", millwork: true }], areas: [vanityRaw("Restroom vanity", 48, 0)], notes: [], model: "m", projectType }));
    const biz = await readPlans([page(0)], undefined, { endpoint: "https://x.test/f", fetch: reply("business") as unknown as typeof fetch });
    expect(biz.projectType).toBe("business");
    expect(biz.source).toEqual({ pages: 1, files: 1, read: "ai" });
    const home = await readPlans([page(0)], undefined, { endpoint: "https://x.test/f", fetch: reply("home") as unknown as typeof fetch });
    expect(home.projectType).toBe("home");
  });

  it("is a business when any part of a big set says so, and tells later parts the count", async () => {
    const contexts: string[] = [];
    let readNo = 0;
    const fetchMock = vi.fn(async (_u: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      if (body.action === "triage") return jsonResponse({ pages: body.pages.map(elevation) });
      readNo++;
      contexts.push(body.context || "");
      const first = body.pages[0].index;
      const areas =
        readNo === 1
          ? [{ kind: "kitchen", name: "Unit kitchen", count: 8, kitchen: { shape: "L", walls: [144, 108], appliances: {} }, sources: [{ page: first, box: [100, 100, 400, 500] }], confidence: 0.9 }]
          : [vanityRaw("Unit bath vanity", 30, first)];
      return jsonResponse({ pages: [], areas, notes: [], model: "m", projectType: readNo === 1 ? "business" : "home" });
    });
    const out = await readPlans(set(12), undefined, { endpoint: "https://x.test/f", fetch: fetchMock as unknown as typeof fetch });
    expect(readNo).toBe(2);
    expect(contexts[1]).toMatch(/Unit kitchen \(kitchen, about \d+ in, 8 of them\)/);
    expect(out.projectType).toBe("business");
    expect(out.areas.find((a) => a.kind === "kitchen")!.count).toBe(8);
  });

  it("combines a home read and a business read as a business", () => {
    const r = (projectType: "home" | "business", i: number): PlanRead => ({ pages: [{ index: i, kind: "elevation", millwork: true }], areas: [], notes: [], model: "m", projectType });
    expect(combineReads([r("home", 0), r("business", 1)]).projectType).toBe("business");
    expect(combineReads([r("home", 0)]).projectType).toBe("home");
    expect(combineReads([]).projectType).toBeUndefined();
  });
});


describe("close-ups of big sheets", () => {
  const sheet = (index: number, size = 10): PlanPageImage => ({
    ...page(index),
    width: 2592,
    height: 1728,
    getPart: async (box, longSide) => ({ blob: new Blob(["x"]), base64: `PART${box.join("-")}`.padEnd(size, "x"), width: longSide, height: 1467 }),
  });
  /** The pages of every read request. */
  async function sent(pages: PlanPageImage[]) {
    const bodies: Array<{ action: string; pages: Array<{ index: number; closeUps?: Array<{ box: number[]; image: string }> }> }> = [];
    const fetcher = vi.fn(async (_url: unknown, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      return jsonResponse({ pages: pages.map((p) => ({ index: p.index, kind: "floor-plan", millwork: true })), areas: [vanityRaw("Vanity", 36)], notes: [], model: "m" });
    });
    await readPlans(pages, undefined, { endpoint: "https://x.test/plan-read", apiKey: "k", fetch: fetcher as unknown as typeof fetch });
    return bodies;
  }

  it("sends the four quarters of a big sheet in the same request", async () => {
    const bodies = await sent([sheet(0)]);
    expect(bodies).toHaveLength(1);
    expect(bodies[0].pages[0].closeUps!.map((c) => c.box)).toEqual(QUARTERS);
    // together they show the whole page, with some of it twice
    for (const [y, x] of [[10, 10], [500, 500], [990, 10], [10, 990], [990, 990]]) expect(QUARTERS.some((b) => y >= b[0] && y <= b[2] && x >= b[1] && x <= b[3])).toBe(true);
  });

  it("sends none for small pages or for many pages", async () => {
    expect((await sent([page(0)]))[0].pages[0].closeUps).toBeUndefined();
    const many = await sent([0, 1, 2, 3].map((i) => sheet(i)));
    expect(many[0].pages.every((p) => !p.closeUps)).toBe(true);
  });

  it("stops before the request gets too big, and reads on when a part cannot be drawn", async () => {
    const heavy = await sent([sheet(0, 3_000_000), sheet(1, 3_000_000)]);
    expect(heavy[0].pages[0].closeUps).toHaveLength(4);
    expect(heavy[0].pages[1].closeUps).toBeUndefined();
    const broken = { ...sheet(0), getPart: async () => Promise.reject(new Error("no")) };
    expect((await sent([broken]))[0].pages[0].closeUps).toBeUndefined();
  });
});

describe("pages as the function takes them", () => {
  const jpeg = `/9j/${"A".repeat(300)}`;
  const good = { index: 2, image: jpeg, width: 2200, height: 1467 };
  const part = (box: number[], image = jpeg) => ({ box, image, width: 2200, height: 1467 });

  it("keeps good close-ups and leaves bad ones out", () => {
    const r = checkPage({ ...good, closeUps: [part([0, 0, 550, 550]), part([0, 0, 10, 10]), part([450, 450, 1000, 1000], "nope"), part([450, 0, 1000, 550])] });
    expect(typeof r).toBe("object");
    expect((r as InPage).closeUps!.map((c) => c.box)).toEqual([[0, 0, 550, 550], [450, 0, 1000, 550]]);
    expect(checkPage({ ...good, image: "x" })).toBe("A page image could not be read.");
  });

  it("takes only so many close-ups in one request, and none for sorting pages", () => {
    const quarters = QUARTERS.map((b) => part(b));
    const pages = [0, 1, 2, 3].map((index) => ({ ...good, index, closeUps: quarters }));
    expect((checkPages(pages, 8, 12) as InPage[]).map((p) => p.closeUps?.length ?? 0)).toEqual([4, 4, 4, 0]);
    expect((checkPages(pages, 80) as InPage[]).every((p) => !p.closeUps)).toBe(true);
  });

  it("tells the model which part of which page a close-up is", () => {
    const text = pageParts([checkPage({ ...good, text: "A-101", closeUps: QUARTERS.map((b) => part(b)) }) as InPage], true, 100).flatMap((p) => ("text" in p ? [p.text] : []));
    expect(text[0]).toContain("Page 2");
    expect(text[0]).toContain("A-101");
    expect(text.slice(1)).toEqual(["top left", "top right", "bottom left", "bottom right"].map((w) => `Close-up of Page 2, its ${w} part`));
  });
});
