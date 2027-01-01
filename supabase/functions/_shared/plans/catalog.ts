// Price my plans: material choices (no money in here; prices live in rates.ts on the server).
// Pure TypeScript, shared by the browser and Deno.

import type { Area, DoorStyle, HardwareStyle, Materials, ProjectSpec } from "./types.ts";

/** Pricing tier of a finish, from its supplier. */
export type FinishTier = "tfl" | "egger" | "hpl" | "acrylic" | "veneer" | "paint";

export function tierOf(finishId: string): FinishTier {
  const id = (finishId || "").toLowerCase();
  if (id.startsWith("paint:")) return "paint";
  if (id.startsWith("shinnoki-")) return "veneer";
  if (id.startsWith("egger-")) return "egger";
  if (id.startsWith("wilsonart-")) return "hpl";
  if (id.startsWith("agt-")) return "acrylic";
  return "tfl"; // tafisa and anything unknown price as the base tier
}

/** Customer words for a tier (never "TFL" or "decor"). */
export const TIER_WORDS: Record<FinishTier, string> = {
  tfl: "Durable panel",
  egger: "European panel",
  hpl: "Extra-tough laminate",
  acrylic: "High-gloss acrylic",
  veneer: "Real wood veneer",
  paint: "Painted",
};

export interface PaintColor {
  id: string; // "paint:soft-white"
  name: string;
  hex: string;
}

/** Painted finishes. Generic names (we match any brand's color on request). */
export const PAINT_COLORS: PaintColor[] = [
  { id: "paint:soft-white", name: "Soft white", hex: "#F2F0EA" },
  { id: "paint:warm-white", name: "Warm white", hex: "#EDE6D8" },
  { id: "paint:greige", name: "Greige", hex: "#C9C1B2" },
  { id: "paint:stone-grey", name: "Stone grey", hex: "#8F8E88" },
  { id: "paint:navy", name: "Navy", hex: "#2F3B4E" },
  { id: "paint:charcoal", name: "Charcoal", hex: "#3A3A3A" },
  { id: "paint:black", name: "Black", hex: "#1E1E1E" },
  { id: "paint:sage", name: "Sage", hex: "#9DA58E" },
];

export interface DoorStyleInfo {
  id: DoorStyle;
  name: string;
  blurb: string;
}

export const DOOR_STYLES: DoorStyleInfo[] = [
  { id: "slab", name: "Flat", blurb: "Clean and modern. One smooth panel." },
  { id: "slim-shaker", name: "Slim shaker", blurb: "A thin frame around the door. Warm and current." },
  { id: "shaker", name: "Shaker", blurb: "The classic frame. Timeless in any home." },
];

export interface HardwareInfo {
  id: HardwareStyle;
  name: string;
  blurb: string;
  /** Color for drawings and 3D. */
  hex: string;
}

export const HARDWARE_STYLES: HardwareInfo[] = [
  { id: "brass", name: "Brass", blurb: "Warm gold pulls", hex: "#B58A4C" },
  { id: "black", name: "Black", blurb: "Matte black pulls", hex: "#1C1C1C" },
  { id: "steel", name: "Steel", blurb: "Brushed steel pulls", hex: "#A7A9AC" },
  { id: "push", name: "Push to open", blurb: "No handles at all", hex: "#00000000" },
];

/** The first finishes customers see (Tafisa, Shinnoki and Egger lead). Full catalogs are one tap deeper. */
export const LEAD_FINISHES: string[] = [
  "tafisa-sheer-beauty", // light natural oak look
  "tafisa-white--", // white
  "tafisa-cashmere", // soft warm white
  "shinnoki-s4-natural-oak", // real oak veneer
  "shinnoki-s4-pure-walnut", // real walnut veneer
  "tafisa-tuxedo", // dark wood look
  "egger-u961-st2", // graphite grey
  "tafisa-black", // black wood grain
];

/** Countertop lead picks (Raphael Stone). */
export const LEAD_COUNTERS: string[] = [
  "raphael-calacatta-statuario",
  "raphael-venatino-white",
  "raphael-calacatta-milano",
  "raphael-patagonia",
  "raphael-smokey-engineered-stone",
  "raphael-marin-black",
];

export const DEFAULT_MATERIALS: Materials = {
  door: "slim-shaker",
  finish: "tafisa-sheer-beauty",
  counter: "raphael-calacatta-statuario",
  hardware: "brass",
};

/** The materials that apply to an area: its own choices over the project's. */
export function resolveMaterials(spec: Pick<ProjectSpec, "materials">, area: Pick<Area, "materials" | "kind">): Materials {
  const base = { ...DEFAULT_MATERIALS, ...(spec.materials || {}) };
  const m = { ...base, ...(area.materials || {}) } as Materials;
  // the backsplash: an unknown word means the 4 in strip, and a missing one stays missing (the strip too)
  const splash = area.materials?.splash ?? base.splash;
  if (splash === undefined) delete m.splash;
  else m.splash = splash === "full" ? "full" : "low";
  // Paneling has no countertop or handles.
  if (area.kind === "paneling") return { ...m, counter: "none", hardware: "push" };
  if (area.kind === "closet" && !area.materials?.counter) return { ...m, counter: "none" };
  return m;
}

/** Areas that can have a countertop. */
export function hasCounter(kind: Area["kind"]): boolean {
  return kind === "kitchen" || kind === "vanity" || kind === "bar";
}

export const AREA_WORDS: Record<Area["kind"], { one: string; blurb: string }> = {
  kitchen: { one: "Kitchen", blurb: "Cabinets, island and countertops" },
  vanity: { one: "Bathroom vanity", blurb: "Vanity cabinet and stone top" },
  closet: { one: "Closet", blurb: "Hanging, shelves and drawers" },
  paneling: { one: "Wall paneling", blurb: "Wood or painted wall panels" },
  builtin: { one: "Built-in", blurb: "Bookcases, media walls, benches, desks" },
  bar: { one: "Bar", blurb: "Bar front, top and back bar" },
};
