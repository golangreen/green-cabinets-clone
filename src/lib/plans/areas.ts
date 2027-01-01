// Price my plans: the pure room helpers.
//
// Plain functions with no screen or store code in them, so the website's flow
// state and the iPhone app's bundled engine share one copy. The flow state
// (store.ts) re-exports these and calls specFromRead when a plan read arrives.
import type { Area, AreaKind, BuiltinSpec, KitchenShape, PlanRead, ProjectSpec } from "@plans/types.ts";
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

// ------------------------------------------------------------ whose sizes are they

export const WALL_NAMES: Record<KitchenShape, string[]> = {
  "one-wall": ["wall"],
  L: ["long wall", "side wall"],
  U: ["left wall", "back wall", "right wall"],
  galley: ["first wall", "facing wall"],
};

/** A kitchen's walls after its shape changes: what was typed stays, the rest is filled in. */
export function wallsFor(shape: KitchenShape, walls: number[]): number[] {
  const n = WALL_NAMES[shape].length;
  const longest = Math.max(...walls, 120);
  if (shape === "U") {
    if (walls.length === 3) return walls;
    if (walls.length === 2) return [walls[1], walls[0], walls[1]];
    return [96, walls[0] || 120, 96];
  }
  if (walls.length >= n) return walls.slice(0, n);
  const out = [...walls];
  while (out.length < n) out.push(shape === "galley" ? longest : 96);
  return out;
}

/** The wall each wall of the new shape was before, or -1 when we filled it in. */
function wallsBefore(shape: KitchenShape, n: number): number[] {
  if (shape === "U" && n === 2) return [1, 0, -1];
  if (shape === "U" && n === 1) return [-1, 0, -1];
  return WALL_NAMES[shape].map((_, i) => (i < n ? i : -1));
}

/** Kept with a room on this device: the main sizes the person gave, by key (the server leaves it out). */
export type OwnSizes = { given?: string[] };

/** One size a room is priced by. `ours`: still the sample we filled in. */
export interface MainSize {
  key: string;
  words: string;
  value: number;
  ours: boolean;
}

/** The sizes a room is priced by, and which of them are still our samples. */
export function mainSizes(input: Area): MainSize[] {
  const a = completeArea(input);
  const fresh = makeArea(a.kind);
  const list: Array<[key: string, words: string, value: number, sample: number]> = [];
  if (a.kitchen) {
    const { shape, walls, island, peninsula } = a.kitchen;
    const sample = wallsFor(shape, fresh.kitchen!.walls);
    wallsFor(shape, walls).forEach((w, i) => list.push([`wall-${i}`, WALL_NAMES[shape][i], w, sample[i]]));
    if (island) list.push(["island", "island", island.length, 96]);
    if (peninsula) list.push(["peninsula", "peninsula", peninsula.length, 72]);
  }
  if (a.vanity) list.push(["width", "width", a.vanity.width, fresh.vanity!.width]);
  if (a.closet) {
    const walls = a.closet.type === "reach-in" ? a.closet.walls.slice(0, 1) : a.closet.walls;
    walls.forEach((w, i) => list.push([`wall-${i}`, walls.length > 1 ? `wall ${i + 1}` : "width", w, i ? 60 : 72]));
    list.push(["height", "height", a.closet.height, fresh.closet!.height]);
  }
  if (a.paneling) list.push(["length", "length", a.paneling.length, fresh.paneling!.length], ["height", "height", a.paneling.height, fresh.paneling!.height]);
  if (a.builtin) {
    list.push(["length", "length", a.builtin.length, fresh.builtin!.length]);
    // Every desk is desk height: nobody is asked about it.
    if (a.builtin.type !== "desk") list.push(["height", "height", a.builtin.height, withBuiltinType(fresh.builtin!, a.builtin.type).height]);
  }
  if (a.bar) list.push(["length", "length", a.bar.length, fresh.bar!.length]);
  const given = (a as Area & OwnSizes).given;
  const fromPlans = Boolean(a.sources?.length) || (typeof a.confidence === "number" && a.confidence < 1);
  return list.map(([key, words, value, sample]) => ({ key, words, value, ours: !fromPlans && (given ? !given.includes(key) : value === sample) }));
}

/** Our own sizes, not the person's yet: a typed room nobody gave a size for. */
export function isSampleArea(a: Area): boolean {
  return mainSizes(a).every((s) => s.ours);
}

/** The room after a change, still knowing which sizes the person gave. `typed`: the size they just typed, even when it equals ours. */
export function keepGiven(before: Area, after: Area, typed?: string): Area {
  let given = mainSizes(before)
    .filter((s) => !s.ours)
    .map((s) => s.key);
  const shape = after.kitchen?.shape;
  if (shape && before.kitchen && shape !== before.kitchen.shape) {
    const from = wallsBefore(shape, before.kitchen.walls.length);
    given = [...given.filter((k) => !k.startsWith("wall-")), ...from.flatMap((was, i) => (given.includes(`wall-${was}`) ? [`wall-${i}`] : []))];
  }
  // Another type of built-in with a height of its own: that height is ours again.
  if (after.builtin && before.builtin && after.builtin.type !== before.builtin.type && after.builtin.height !== before.builtin.height) given = given.filter((k) => k !== "height");
  if (typed) given = [...given.filter((k) => k !== typed), typed];
  const keys = mainSizes(after).map((s) => s.key);
  return { ...after, given: given.filter((k) => keys.includes(k)) } as Area & OwnSizes;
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
