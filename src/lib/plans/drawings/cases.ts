// Sample areas for the drawings lab and the drawing tests (one of every kind of area).
import { defaultKitchen } from "@plans/layout.ts";
import type { Area, AreaLayout, Materials } from "@plans/types.ts";

export interface LabCase {
  id: string;
  area: Area;
  materials: Materials;
  /** Edits the auto layout (a failed check, a field the layout may set). */
  edit?: (l: AreaLayout) => AreaLayout;
}

const k = (over: Partial<NonNullable<Area["kitchen"]>>) => ({ ...defaultKitchen(), ...over });

export const LAB_CASES: LabCase[] = [
  {
    id: "lkitchen",
    area: { id: "lkitchen", kind: "kitchen", name: "Kitchen, L with island", kitchen: k({ island: { length: 96, depth: 36, seats: true } }) },
    materials: { door: "slim-shaker", finish: "tafisa-sheer-beauty", counter: "raphael-calacatta-statuario", hardware: "brass" },
  },
  {
    id: "ukitchen",
    area: { id: "ukitchen", kind: "kitchen", name: "Kitchen, U shape", kitchen: k({ shape: "U", walls: [96, 132, 96], tallUnits: 1 }) },
    materials: { door: "shaker", finish: "paint:navy", counter: "raphael-venatino-white", hardware: "black" },
  },
  {
    id: "peninsula",
    area: { id: "peninsula", kind: "kitchen", name: "Kitchen, L with peninsula", kitchen: k({ walls: [132, 120], peninsula: { length: 60, depth: 40, seats: true } }) },
    materials: { door: "slim-shaker", finish: "egger-u961-st2", counter: "raphael-calacatta-milano", hardware: "brass" },
  },
  {
    id: "uisland",
    area: { id: "uisland", kind: "kitchen", name: "Kitchen, U with island", kitchen: k({ shape: "U", walls: [144, 216, 144], island: { length: 72, depth: 36, seats: false } }) },
    materials: { door: "slab", finish: "shinnoki-s4-pure-walnut", counter: "raphael-marin-black", hardware: "black" },
  },
  {
    id: "galley",
    area: { id: "galley", kind: "kitchen", name: "Kitchen, galley", kitchen: k({ shape: "galley", walls: [144, 120] }) },
    materials: { door: "slab", finish: "tafisa-white--", counter: "raphael-smokey-engineered-stone", hardware: "steel" },
  },
  {
    id: "onewall",
    area: { id: "onewall", kind: "kitchen", name: "Kitchen, one wall", kitchen: k({ shape: "one-wall", walls: [168] }) },
    materials: { door: "slab", finish: "shinnoki-s4-pure-walnut", counter: "raphael-calacatta-milano", hardware: "push" },
  },
  {
    id: "vanity48",
    area: { id: "vanity48", kind: "vanity", name: "Hall bath vanity", vanity: { width: 48, depth: 21, sinks: 1, mount: "floating" } },
    materials: { door: "slab", finish: "shinnoki-s4-natural-oak", counter: "raphael-calacatta-statuario", hardware: "brass" },
  },
  {
    id: "vanity60",
    area: { id: "vanity60", kind: "vanity", name: "Primary bath vanity", vanity: { width: 60, depth: 22, sinks: 2, mount: "standing" } },
    materials: { door: "shaker", finish: "paint:soft-white", counter: "raphael-venatino-white", hardware: "steel" },
  },
  {
    id: "walkin",
    area: { id: "walkin", kind: "closet", name: "Primary walk-in closet", closet: { type: "walk-in", walls: [84, 120, 84], height: 84, doors: false } },
    materials: { door: "slab", finish: "tafisa-cashmere", counter: "none", hardware: "brass" },
  },
  {
    id: "reachin",
    area: { id: "reachin", kind: "closet", name: "Hall closet", closet: { type: "reach-in", walls: [96], height: 84, doors: true } },
    materials: { door: "slim-shaker", finish: "egger-u961-st2", counter: "none", hardware: "black" },
  },
  {
    id: "fluted",
    area: { id: "fluted", kind: "paneling", name: "Living room fluted wall", paneling: { length: 144, height: 96, style: "fluted" } },
    materials: { door: "slab", finish: "shinnoki-s4-pure-walnut", counter: "none", hardware: "push" },
  },
  {
    id: "media",
    area: { id: "media", kind: "builtin", name: "Media wall", builtin: { type: "media", length: 120, height: 90, depth: 16 } },
    materials: { door: "slab", finish: "tafisa-tuxedo", counter: "none", hardware: "push" },
  },
  {
    id: "slivers",
    area: { id: "slivers", kind: "kitchen", name: "Kitchen, odd wall sizes", kitchen: k({ walls: [157.75, 122.25] }) },
    materials: { door: "shaker", finish: "tafisa-white--", counter: "raphael-calacatta-milano", hardware: "black" },
  },
  {
    id: "nofit",
    area: { id: "nofit", kind: "vanity", name: "Vanity, sizes that do not fit", vanity: { width: 60, depth: 22, sinks: 2, mount: "standing" } },
    materials: { door: "slab", finish: "shinnoki-s4-natural-oak", counter: "raphael-venatino-white", hardware: "brass" },
    edit: (l) => ({ ...l, checks: [...l.checks, { id: "fit", ok: false, text: "Sizes fit the walls", why: "Sizes do not fit: please check" }] }),
  },
  {
    id: "doublehang",
    area: { id: "doublehang", kind: "closet", name: "Walk-in, double hanging", closet: { type: "walk-in", walls: [96, 120, 96], height: 96, doors: false } },
    materials: { door: "slab", finish: "tafisa-cashmere", counter: "none", hardware: "brass" },
    edit: (l) => ({ ...l, runs: l.runs.map((r, ri) => ({ ...r, pieces: r.pieces.map((p) => (p.kind === "closet-hang" ? ({ ...p, hang: ri === 1 ? "single" : "double" } as typeof p) : p)) })) }),
  },
  {
    id: "bar",
    area: { id: "bar", kind: "bar", name: "Bar with back bar", bar: { length: 120, backBar: true, seats: true } },
    materials: { door: "shaker", finish: "shinnoki-s4-pure-walnut", counter: "raphael-patagonia", hardware: "brass" },
  },
];

