// What a shop can build and New York City code allows. Every size a customer can pick goes
// through fit(), so the picture, the price and the shop sheet always describe a real vanity.
import type { CabinetDesign, StyleId, VanityDesign } from "./types";

export interface StyleRule {
  id: StyleId;
  name: string;
  hint: string;
  min: number;
  max: number;
  /** Cabinet height range and the height it starts with. */
  height: [number, number, number];
  rows: 1 | 2;
  sizes: number[];
}

export const STYLES: StyleRule[] = [
  { id: "two-drawer", name: "Two drawers", hint: "Wide and clean", min: 24, max: 48, height: [18, 24, 20], rows: 2, sizes: [24, 30, 36, 42, 48] },
  { id: "four-drawer", name: "Four drawers", hint: "Room for two sinks", min: 54, max: 96, height: [18, 24, 20], rows: 2, sizes: [54, 60, 72, 84] },
  { id: "six-drawer", name: "Six drawers", hint: "The big family bath", min: 72, max: 96, height: [18, 24, 20], rows: 2, sizes: [72, 84, 96] },
  { id: "doors", name: "Doors", hint: "Best for small baths", min: 18, max: 36, height: [18, 24, 20], rows: 1, sizes: [18, 24, 30, 36] },
  { id: "doors-drawers", name: "Doors and drawers", hint: "Two sinks, easy plumbing", min: 66, max: 96, height: [18, 24, 20], rows: 2, sizes: [66, 72, 84, 96] },
  { id: "stone-apron", name: "Stone front", hint: "A thick stone sink on top", min: 36, max: 96, height: [12, 16, 12], rows: 1, sizes: [36, 48, 60, 72] },
  { id: "powder", name: "Powder room", hint: "One drawer, bowl sink", min: 18, max: 36, height: [10, 14, 12], rows: 1, sizes: [18, 24, 30, 36] },
];
export const styleOf = (id: StyleId) => STYLES.find((s) => s.id === id) ?? STYLES[0];

/** NYC Plumbing Code 405.3.1: 30 in between sink centers, 15 in from a center to a side wall. */
export const SINK_TO_SINK = 30;
export const SINK_TO_WALL = 15;
export const TWO_SINKS_FROM = 60;
export const DEPTH: [number, number] = [18, 22];
export const STONE_T = 1.1875;
export const APRON_T = 8;
export const VESSEL_H = 5;
/** The rim of a bowl sink stays at a comfortable height. */
export const VESSEL_RIM_MAX = 36;

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const snap = (v: number, step: number) => Math.round(v / step) * step;
const num = (v: unknown, or: number) => (typeof v === "number" && Number.isFinite(v) ? v : or);

export const canHaveTwoSinks = (d: Pick<VanityDesign, "style" | "width">) => d.width >= TWO_SINKS_FROM && d.style !== "two-drawer" && d.style !== "doors" && d.style !== "powder";

/** Nearest a sink center comes to the end of its drawers: half a 24 1/2 in bank. */
export const SINK_EDGE = 12.25;
/** Widest side shelf that still leaves the sinks and drawers their room. */
export function shelfMax(d: Pick<VanityDesign, "width" | "sinks" | "shelf"> & Partial<Pick<VanityDesign, "wallLeft" | "wallRight">>, shelf = d.shelf): number {
  const n = shelf === "both" ? 2 : 1;
  const wall = (shelf === "left" && d.wallRight) || (shelf === "right" && d.wallLeft) ? 2 : 0;
  const keep = d.sinks === 2 && shelf !== "middle" ? SINK_TO_SINK + 2 * SINK_EDGE + wall : shelf === "middle" ? 50 : 24.5;
  return Math.min(18, Math.floor(((d.width - 1.5 - n * 0.75 - keep) / n) * 2) / 2);
}

/** Shelf bays a width leaves room for: the drawers always keep 24 in. */
export function shelfChoices(d: Pick<VanityDesign, "style" | "width" | "sinks" | "shelf"> & Partial<Pick<VanityDesign, "wallLeft" | "wallRight">>): VanityDesign["shelf"][] {
  const out: VanityDesign["shelf"][] = ["none"];
  if (d.style === "powder" || d.style === "doors-drawers" || d.style === "six-drawer") return out;
  if (d.width >= 48) out.push("left", "right");
  if (d.width >= 66) out.push("both");
  if (d.width >= 72 && d.sinks === 2) out.push("middle");
  return out.filter((s) => s === "none" || shelfMax(d, s) >= 8);
}

export const canOpenBase = (d: Pick<VanityDesign, "style" | "height">) => (d.style === "two-drawer" || d.style === "four-drawer") && d.height >= 20;

export function cabinetSizes(c: CabinetDesign): CabinetDesign {
  const width = clamp(snap(num(c.width, 30), 1 / 16), c.style === "framed-shelf" ? 24 : 18, 60);
  return {
    ...c,
    width,
    height: clamp(snap(num(c.height, 32), 0.5), 26, 40),
    depth: clamp(snap(num(c.depth, 5), 0.5), 4, 6),
    shelf: (c.shelf === "both" || c.shelf === "middle") && width < 42 ? "right" : c.shelf,
    shelfWidth: clamp(num(c.shelfWidth, 8), 6, Math.max(6, Math.min(14, c.shelf === "both" ? (width - 20) / 2 : width - 16))),
    qty: clamp(Math.round(num(c.qty, 1)), 1, 20),
  };
}

/** The nearest design a shop can build. Never throws, whatever came in from a link or an old save. */
export function fit(d: VanityDesign): VanityDesign {
  const s = styleOf(d.style);
  const o: VanityDesign = { ...d, style: s.id };
  o.width = clamp(snap(num(d.width, 48), 1 / 16), s.min, s.max);
  o.height = clamp(snap(num(d.height, s.height[2]), 0.5), s.height[0], s.height[1]);
  o.depth = clamp(snap(num(d.depth, 21), 0.5), s.id === "powder" ? 16 : DEPTH[0], DEPTH[1]);
  if (s.id === "stone-apron") o.sink = "stone";
  else if (o.sink === "stone" || (o.sink !== "vessel" && s.id === "powder")) o.sink = s.id === "powder" ? "vessel" : "undermount";
  // a full bowl needs room behind it for the faucet, or a faucet on the wall
  if (o.sink === "vessel") o.counterHeight = clamp(snap(num(d.counterHeight, 31), 0.5), 28, VESSEL_RIM_MAX - VESSEL_H);
  else o.counterHeight = clamp(snap(num(d.counterHeight, 34), 0.5), 32, 36);
  o.sinks = d.sinks === 2 && canHaveTwoSinks(o) ? 2 : 1;
  if (s.id !== "four-drawer" && s.id !== "stone-apron") o.sinkSide = "center";
  if (!shelfChoices(o).includes(o.shelf)) o.shelf = "none";
  o.shelfWidth = clamp(snap(num(d.shelfWidth, 12), 0.5), 8, Math.max(8, shelfMax(o)));
  if (!canOpenBase(o)) o.openBase = false;
  if (o.mount === "standing") {
    // from the floor up: the kick takes what the cabinet leaves
    o.height = clamp(snap(o.counterHeight - (s.id === "stone-apron" ? APRON_T : STONE_T) - TOE_KICK, 1 / 16), 10, 32);
  }
  o.qty = clamp(Math.round(num(d.qty, 1)), 1, 20);
  o.cabinet = cabinetSizes(d.cabinet);
  if (o.piece === "set") o.cabinet = cabinetSizes({ ...o.cabinet, width: Math.min(o.cabinet.width, Math.max(o.cabinet.style === "framed-shelf" ? 24 : 18, o.width)) });
  return o;
}
export const TOE_KICK = 4;

/** The style asked for, or the nearest one that can be built this wide. */
export function styleForWidth(id: StyleId, width: number): StyleId {
  const s = styleOf(id);
  const ok = (x: StyleId) => width >= styleOf(x).min && width <= styleOf(x).max;
  if (ok(s.id)) return s.id;
  const tryNext: StyleId[] = width > s.max ? ["four-drawer", "six-drawer"] : ["four-drawer", "two-drawer", "doors"];
  return tryNext.find(ok) ?? (width > 48 ? "four-drawer" : width >= 24 ? "two-drawer" : "doors");
}

/** Change the width. The style follows when it cannot be built that wide. */
export function withWidth(d: VanityDesign, width: number): VanityDesign {
  const w = clamp(num(width, d.width), WIDTH[0], WIDTH[1]);
  const style = styleForWidth(d.style, w);
  return style === d.style ? fit({ ...d, width: w }) : withStyle({ ...d, width: w }, style);
}
export const WIDTH: [number, number] = [18, 96];

/** Change the look: keep what still fits, take the style's own sensible size when it does not. */
export function withStyle(d: VanityDesign, id: StyleId): VanityDesign {
  const s = styleOf(id);
  const was = styleOf(d.style);
  const n: VanityDesign = { ...d, style: id };
  if (s.height[2] !== was.height[2] || d.height < s.height[0] || d.height > s.height[1]) n.height = s.height[2];
  if (id === "stone-apron") n.sink = "stone";
  else if (id === "powder") n.sink = "vessel";
  else if (d.sink !== "undermount" && (was.id === "powder" || was.id === "stone-apron")) n.sink = "undermount";
  if (n.sink === "vessel" && d.sink !== "vessel") n.counterHeight = 31;
  if (n.sink !== "vessel" && d.sink === "vessel") n.counterHeight = 34;
  if (id === "powder" && d.width > s.max) n.width = 24;
  if ((id === "six-drawer" || id === "doors-drawers") && was.id !== id) n.sinks = 2;
  return fit(n);
}
