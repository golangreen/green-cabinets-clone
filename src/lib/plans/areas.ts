// Price my plans: the pure room helpers.
//
// Plain functions with no screen or store code in them, so the website's flow
// state and the iPhone app's bundled engine share one copy. The flow state
// (store.ts) re-exports these and calls specFromRead when a plan read arrives.
import type { Area, AreaKind, BuiltinSpec, PlanRead, ProjectSpec } from "@plans/types.ts";
import { AREA_WORDS } from "@plans/catalog.ts";
import { defaultKitchen } from "@plans/layout.ts";

/** Who the cabinets are for: a home, or a business (restaurant, office, shop, building). */
export type ProjectType = "home" | "business";

/** The spec with the fields this flow sets (kept optional so older specs still load). */
export type FlowSpec = ProjectSpec & { projectType?: ProjectType };

let idSeq = 0;
export function newAreaId(): string {
  idSeq += 1;
  const rnd = Math.random().toString(36).slice(2, 7);
  return `a${Date.now().toString(36).slice(-4)}${rnd}${idSeq}`;
}

/** A new room with sensible sizes, so the 3D and the price show something right away. */
export function makeArea(kind: AreaKind, existing: Area[] = []): Area {
  const base = AREA_WORDS[kind].one;
  const same = existing.filter((a) => a.kind === kind).length;
  const name = same ? `${base} ${same + 1}` : base;
  const area: Area = { id: newAreaId(), kind, name };
  switch (kind) {
    case "kitchen":
      area.kitchen = defaultKitchen();
      break;
    case "vanity":
      area.vanity = { width: 36, depth: 21, sinks: 1, mount: "floating" };
      break;
    case "closet":
      area.closet = { type: "reach-in", walls: [72], height: 84, doors: true };
      break;
    case "paneling":
      area.paneling = { length: 120, height: 96, style: "flat" };
      break;
    case "builtin":
      area.builtin = { type: "bookcase", length: 96, height: 90, depth: 14 };
      break;
    case "bar":
      area.bar = { length: 96, backBar: false, seats: true };
      break;
  }
  return area;
}

/** Our own sizes, not the person's yet: a typed room nobody has changed. */
export function isSampleArea(a: Area): boolean {
  if (a.sources?.length) return false;
  const size = (x: Area) => JSON.stringify([x.kitchen, x.vanity, x.closet, x.paneling, x.builtin, x.bar]);
  return size(a) === size(makeArea(a.kind));
}

const BUILTIN_SIZE: Partial<Record<BuiltinSpec["type"], { height: number; depth: number }>> = {
  bench: { height: 18, depth: 18 },
  desk: { height: 30, depth: 24 },
};

/** A built-in changed to another type: a bench is low, a desk is desk height, the others stand tall. */
export function withBuiltinType(b: BuiltinSpec, type: BuiltinSpec["type"]): BuiltinSpec {
  const low = BUILTIN_SIZE[type];
  if (low) return { ...b, type, ...low };
  const wasLow = Boolean(BUILTIN_SIZE[b.type]);
  return { ...b, type, height: wasLow ? 90 : b.height, depth: type === "pantry" ? 16 : wasLow ? 14 : b.depth };
}

/** Fill in anything the plan reader left out, so every area can be laid out and priced. */
export function completeArea(a: Area): Area {
  const fresh = makeArea(a.kind);
  const out: Area = { ...a, id: a.id || fresh.id, name: a.name || fresh.name };
  if (a.kind === "kitchen") out.kitchen = { ...fresh.kitchen!, ...(a.kitchen || {}), appliances: { ...fresh.kitchen!.appliances, ...(a.kitchen?.appliances || {}) } };
  if (a.kind === "vanity") out.vanity = { ...fresh.vanity!, ...(a.vanity || {}) };
  if (a.kind === "closet") out.closet = { ...fresh.closet!, ...(a.closet || {}) };
  if (a.kind === "paneling") out.paneling = { ...fresh.paneling!, ...(a.paneling || {}) };
  if (a.kind === "builtin") out.builtin = { ...fresh.builtin!, ...(a.builtin || {}) };
  if (a.kind === "bar") out.bar = { ...fresh.bar!, ...(a.bar || {}) };
  if (out.kitchen && (!out.kitchen.walls || !out.kitchen.walls.length)) out.kitchen.walls = fresh.kitchen!.walls;
  if (out.closet && (!out.closet.walls || !out.closet.walls.length)) out.closet.walls = fresh.closet!.walls;
  return out;
}

type PlanReadExtras = PlanRead & { partial?: boolean; skippedPages?: number[]; failedPages?: number[] };

/** Pages read out of the pages sent, when the reader says it read only part of them. */
export function readCoverage(read: PlanRead, totalPages: number): { total: number; read: number } | null {
  const r = read as PlanReadExtras;
  const missed = new Set<number>([...(Array.isArray(r.skippedPages) ? r.skippedPages : []), ...(Array.isArray(r.failedPages) ? r.failedPages : [])]);
  const total = Math.max(totalPages || 0, read.pages?.length || 0);
  if (!r.partial && !missed.size) return null;
  if (!total) return null;
  return { total, read: Math.max(0, Math.min(total, total - missed.size)) };
}

/**
 * The spec after a finished plan read: its rooms replace the rooms (or are added
 * after the typed ones with append), plus the home or business answer and where
 * the rooms came from. Never changes the spec it is given.
 * planFileCount is how many plan files the person added (the source note keeps it).
 */
export function specFromRead(
  spec: ProjectSpec,
  read: PlanRead,
  opts: { append?: boolean; totalPages?: number; planFileCount?: number } = {},
): ProjectSpec {
  const found = (read.areas || []).map(completeArea);
  const totalPages = opts.totalPages ?? read.pages?.length ?? 0;
  const coverage = readCoverage(read, totalPages);
  const fileCount = opts.planFileCount ?? 0;
  let areas = found;
  if (opts.append) {
    const names = new Set(spec.areas.map((a) => a.name.toLowerCase()));
    areas = [...spec.areas, ...found.map((a) => (names.has(a.name.toLowerCase()) ? { ...a, name: `${a.name} (from your plans)` } : a))];
  }
  // The plans say home or business: the question starts answered (an answer the person gave wins).
  const fromRead = (read as PlanRead & { projectType?: unknown }).projectType;
  const projectType: ProjectType | undefined =
    (spec as FlowSpec).projectType ?? (fromRead === "home" || fromRead === "business" ? fromRead : undefined);
  return {
    ...spec,
    ...(projectType ? { projectType } : {}),
    areas,
    source: read.source
      ? { ...read.source, files: read.source.files ?? (fileCount || undefined), read: read.source.read === "failed" ? "partial" : read.source.read }
      : { pages: totalPages || undefined, files: fileCount || undefined, read: coverage ? "partial" : "ai" },
  };
}
