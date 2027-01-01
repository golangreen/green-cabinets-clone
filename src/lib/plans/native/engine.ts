// Price my plans: the engine the iPhone app runs inside Apple's JavaScriptCore.
//
// scripts/build-ios-plans.mjs bundles this file (and the website's own layout, takeoff, sell,
// drawings, finish catalog and read merging it imports) into one script. The app loads it once
// and talks to it through one global function:
//
//   GCPlans.call(name, argsJson) -> json     { "ok": <result> }  or  { "error": "<message>" }
//
// It never throws across that bridge. Nothing here knows about screens, stores or the network,
// and it must never import the server's cost engine or our rates (src/lib/plans/__tests__/guard.test.ts
// and the build both refuse that): the prices use the public sell table the app downloads.
//
// A change to layout, takeoff, sell, codes, catalog or normalize means rebuilding this bundle
// (npm run build:ios-plans) and shipping an app build.
import type { Area, AreaKind, Materials, PlanPage, PlanRead, ProjectSpec } from "@plans/types.ts";
import { AREA_WORDS, DOOR_STYLES, HARDWARE_STYLES, hasCounter, LEAD_COUNTERS, LEAD_FINISHES, PAINT_COLORS, resolveMaterials } from "@plans/catalog.ts";
import { layoutArea } from "@plans/layout.ts";
import { customerPrice, paymentSchedule, type PayerRole, type SellTable } from "@plans/sell.ts";
import { normRead } from "../../../../supabase/functions/plan-read/normalize.ts";
import { completeArea, makeArea, specFromRead } from "../areas";
import { elevationDrawing } from "../drawings/elevation";
import { planDrawing } from "../drawings/plan";
import { runTitle } from "../drawings/words";
import { counterOptions, lookupFinish, swatchUrl } from "../finishLookup";
import { FINISH_TAB_BLURBS, FINISH_TAB_LABELS, finishTabs } from "../finishTabs";
import { withHandPricing } from "../handPricing";
import { BUSY_WORDS, combineReads, contextFrom, planReads } from "../readPlans";
import { TIMING_WORDS } from "../timing";
import { areaSummary, areaTags, checkWords, customerChecks, DOOR_WORDS, HARDWARE_WORDS, includedFor, PHOTO_AI_WORDS, PRIVACY_WORDS, READER_OFF_WORDS } from "../../../components/plans/describe";

// Set by the build (esbuild define): the git commit the shared code was built from, and its date.
declare const __GC_COMMIT__: string;
declare const __GC_BUILT__: string;

/** The width the drawings are made at when the app does not say: a phone's list width, as the website's Design step draws them. */
const DRAWING_WIDTH = 330;
/** The width of the drawings sent with a design, and of their pictures (submit.ts drawingPictures). */
const SEND_DRAWING_WIDTH = 1600;
/**
 * The photo width the website's high-quality capture scene asks for: render3d's MaterialLib gets
 * `maxTexture: low ? 1024 : 2048`, and quality "high" is never low (nativeEngine.test.ts holds the two together).
 */
const CAPTURE_TEXTURE = 2048;

// The arguments come from JSON, so nothing about their shape is trusted until it is used.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Args = Record<string, any>;

function need<T>(args: Args, key: string): T {
  const v = args[key];
  if (v === undefined || v === null) throw new Error(`Missing ${key}`);
  return v as T;
}

function needSpec(args: Args): ProjectSpec {
  const spec = need<ProjectSpec>(args, "spec");
  if (!Array.isArray(spec.areas)) throw new Error("The spec has no rooms list");
  return spec;
}

const calls: Record<string, (args: Args) => unknown> = {
  version: () => ({
    commit: typeof __GC_COMMIT__ === "string" ? __GC_COMMIT__ : "dev",
    built: typeof __GC_BUILT__ === "string" ? __GC_BUILT__ : "dev",
  }),

  makeArea: (a) => {
    const kind = need<AreaKind>(a, "kind");
    if (!Object.prototype.hasOwnProperty.call(AREA_WORDS, kind)) throw new Error(`Unknown kind: ${String(kind)}`);
    return makeArea(kind, Array.isArray(a.existing) ? (a.existing as Area[]) : []);
  },

  completeArea: (a) => completeArea(need<Area>(a, "area")),

  specFromRead: (a) =>
    specFromRead(needSpec(a), need<PlanRead>(a, "read"), {
      append: Boolean(a.append),
      totalPages: typeof a.totalPages === "number" ? a.totalPages : undefined,
      planFileCount: typeof a.planFileCount === "number" ? a.planFileCount : undefined,
    }),

  layout: (a) => layoutArea(need<Area>(a, "area")),

  // The website's price: a range per room and in total, "priced by hand" where the website says so.
  // With no rooms there is no price (the website shows none either).
  price: (a) => {
    const spec = needSpec(a);
    const table = need<SellTable>(a, "table");
    if (typeof table.units !== "object" || table.units === null) throw new Error("The sell table has no prices");
    if (!spec.areas.length) return null;
    return withHandPricing(spec, customerPrice(spec, table));
  },

  schedule: (a) => paymentSchedule(need<PayerRole>(a, "role"), Number(need<number>(a, "total")) || 0, a.install !== false),

  // The Design step's drawings: the plan first ("From above"), then one front view per run.
  // The picked materials come from `materials`, else from `spec` (the room's own over the project's).
  drawings: (a) => {
    const area = need<Area>(a, "area");
    const layout = layoutArea(area);
    const materials: Materials = a.materials ?? resolveMaterials(a.spec ?? { materials: undefined }, area);
    const width = typeof a.width === "number" && isFinite(a.width) && a.width > 0 ? a.width : DRAWING_WIDTH;
    const out: Array<{ title: string; svg: string; width: number; height: number }> = [];
    // A drawing that cannot be made is left out, as the website does.
    const add = (title: string, make: () => { svg: string; width: number; height: number }) => {
      try {
        const d = make();
        out.push({ title, svg: d.svg, width: d.width, height: d.height });
      } catch {
        /* leave it out */
      }
    };
    add("From above", () => planDrawing(layout, { theme: "dark", width, area, title: false, labels: "plain" }));
    layout.runs.forEach((_, i) => add(runTitle(layout, i), () => elevationDrawing(layout, i, { theme: "dark", materials, width, area, title: false, labels: "plain" })));
    return out;
  },

  // The drawings sent with a design, exactly as the website's submit.ts drawingPictures makes them:
  // light paper, 1600 px, the shop labels and titles (the owner reads them), named <areaId>-plan.png
  // and <areaId>-wall-N.png. Each is an SVG the app turns into a PNG `width` px wide.
  sendDrawings: (a) => {
    const area = need<Area>(a, "area");
    const layout = layoutArea(area);
    const materials: Materials = resolveMaterials(a.spec ?? { materials: undefined }, area);
    const width = SEND_DRAWING_WIDTH;
    const out: Array<{ name: string; svg: string; width: number }> = [];
    // A drawing that cannot be made is left out, as the website does.
    const add = (name: string, make: () => string) => {
      try {
        out.push({ name, svg: make(), width });
      } catch {
        /* skip this drawing */
      }
    };
    add(`${area.id}-plan.png`, () => planDrawing(layout, { theme: "light", width, area }).svg);
    layout.runs.forEach((_, r) => add(`${area.id}-wall-${r + 1}.png`, () => elevationDrawing(layout, r, { theme: "light", materials, width, area }).svg));
    return out;
  },

  // A room's picks over the project's (the 3D view and the pictures of a room use these).
  materials: (a) => resolveMaterials(a.spec ?? { materials: undefined }, need<Area>(a, "area")),

  // The supplier photos the capture scene (quality "high") asks for in a design, every room's picks
  // included, as the page's own relative URLs (/swatch?w=2048&u=...): render3d MaterialLib tries a
  // finish's image then its thumb (none for paint), and, for a room whose layout has a countertop
  // (render3d show), a countertop's thumb then its image (none for "none" or "own"). The app keeps
  // them on the phone before the pictures are made (PlanPanel.warmPhotos).
  capturePhotos: (a) => {
    const spec = needSpec(a);
    const out = new Set<string>();
    const add = (url: string | undefined) => {
      const u = swatchUrl(url, CAPTURE_TEXTURE);
      if (u) out.add(u);
    };
    for (const area of spec.areas) {
      const m = resolveMaterials(spec, area);
      const finish = lookupFinish(m.finish);
      if (finish && finish.kind !== "paint") {
        add(finish.image);
        add(finish.thumb);
      }
      let topped = false;
      try {
        const layout = layoutArea(area);
        topped = hasCounter(layout.kind) && layout.runs.some((r) => r.counter);
      } catch {
        /* a room the scene cannot lay out shows no countertop either */
      }
      const plain = !m.counter || m.counter === "none" || m.counter === "own";
      const counter = topped && !plain ? lookupFinish(m.counter) : undefined;
      if (counter) {
        add(counter.thumb);
        add(counter.image);
      }
    }
    return [...out];
  },

  // Short tags that link a room to its marks on the plan pages: K1, V1, V2, C1 ...
  tags: (a) => areaTags(need<Area[]>(a, "areas")),

  catalog: () => ({
    doors: DOOR_STYLES,
    hardware: HARDWARE_STYLES,
    leadFinishes: LEAD_FINISHES.map(lookupFinish),
    finishTabs: finishTabs().map((t) => ({ id: t.id, label: FINISH_TAB_LABELS[t.id], blurb: FINISH_TAB_BLURBS[t.id], items: t.items })),
    leadCounters: LEAD_COUNTERS.map(lookupFinish),
    counters: counterOptions(),
    paints: PAINT_COLORS.map((p) => lookupFinish(p.id)),
  }),

  finish: (a) => lookupFinish(String(need<string>(a, "id"))) ?? null,

  words: (a) => {
    const lists = includedFor(a.install !== false);
    return {
      areas: AREA_WORDS,
      doors: DOOR_WORDS,
      hardware: HARDWARE_WORDS,
      included: lists.included,
      notIncluded: lists.notIncluded,
      privacy: PRIVACY_WORDS,
      photoAI: PHOTO_AI_WORDS,
      readerOff: READER_OFF_WORDS,
      busy: BUSY_WORDS,
      timing: TIMING_WORDS,
    };
  },

  describe: (a) => {
    const area = need<Area>(a, "area");
    return { summary: areaSummary(area), check: checkWords(area) };
  },

  // the app shows one list: the promise to help is its last line
  checks: (a) => {
    const { good, fixes, closing } = customerChecks(need<Array<{ id: string; ok: boolean; text: string }>>(a, "checks"));
    return { good, fixes: closing ? [...fixes, closing] : fixes };
  },

  planReads: (a) => planReads(need<PlanPage[]>(a, "pages"), a.perRead ?? undefined, a.maxReads ?? undefined),

  normRead: (a) => normRead(need<unknown>(a, "res"), need<number[]>(a, "indexes"), String(a.model ?? "")),

  combineReads: (a) => combineReads(need<PlanRead[]>(a, "reads"), a.triaged ?? undefined),

  context: (a) => contextFrom(need<Area[]>(a, "areas"), a.customer || undefined),
};

/** One call from the app. Always returns JSON text, never throws. */
export function call(name: string, argsJson: string): string {
  try {
    if (!Object.prototype.hasOwnProperty.call(calls, name)) return JSON.stringify({ error: `Unknown engine call: ${String(name)}` });
    const args = argsJson ? JSON.parse(argsJson) : {};
    const result = calls[name](args && typeof args === "object" ? args : {});
    return JSON.stringify({ ok: result === undefined ? null : result });
  } catch (e) {
    let message = "The engine could not answer";
    try {
      message = e instanceof Error && e.message ? e.message : String(e);
    } catch {
      /* keep the plain message */
    }
    return JSON.stringify({ error: message });
  }
}
