// Price my plans: words and numbers shared by the proposal (customer) and review (owner) pages.
import type { Area, CostLine, CustomerPrice, LineKey, ProjectSpec } from "@plans/types.ts";
import { AREA_WORDS, DOOR_STYLES, HARDWARE_STYLES, resolveMaterials } from "@plans/catalog.ts";
import { roundPrice } from "@plans/sell.ts";
import { lookupFinish } from "@/lib/plans/finishLookup";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
export const money = (v: number): string => usd.format(Math.round(Number.isFinite(v) ? v : 0));
export const moneyRange = (low: number, high: number): string => `${money(low)} to ${money(high)}`;
export const pct = (v: number, digits = 0): string => `${(Number.isFinite(v) ? v * 100 : 0).toFixed(digits)}%`;
export const hrs = (v: number): string => (Number.isFinite(v) ? (Math.abs(v) >= 10 ? v.toFixed(0) : v.toFixed(1)) : "0");
export const qtyText = (v: number): string => (Number.isInteger(v) ? v.toLocaleString("en-US") : v.toLocaleString("en-US", { maximumFractionDigits: 1 }));

export function longDate(iso?: string): string {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

/** How many identical copies of an area the job has (Area.count, at least 1). */
export function copiesOf(area: Pick<Area, "count">): number {
  const n = Math.round(Number(area.count) || 1);
  return n > 1 ? n : 1;
}

/** "× 8" next to a room built 8 times over, else "". */
export function copiesMark(area: Pick<Area, "count">): string {
  const n = copiesOf(area);
  return n > 1 ? `\u00d7 ${n}` : "";
}

/** "Home" or "Business" for ProjectSpec.projectType, else "". */
export function projectTypeWords(spec: Pick<ProjectSpec, "projectType">): string {
  return spec.projectType === "business" ? "Business" : spec.projectType === "home" ? "Home" : "";
}

/** "Kitchen, 2 vanities and a closet" from the areas (a room built 8 times counts 8). */
export function areasSentence(areas: Area[]): string {
  const counts = new Map<Area["kind"], number>();
  for (const a of areas) counts.set(a.kind, (counts.get(a.kind) || 0) + copiesOf(a));
  const plural: Record<Area["kind"], string> = {
    kitchen: "kitchens",
    vanity: "vanities",
    closet: "closets",
    paneling: "paneled walls",
    builtin: "built-ins",
    bar: "bars",
  };
  const single: Record<Area["kind"], string> = {
    kitchen: "kitchen",
    vanity: "vanity",
    closet: "closet",
    paneling: "paneled wall",
    builtin: "built-in",
    bar: "bar",
  };
  const parts = [...counts.entries()].map(([k, n]) => (n === 1 ? `${/^[aeiou]/.test(single[k]) ? "an" : "a"} ${single[k]}` : `${n} ${plural[k]}`));
  if (!parts.length) return "";
  const s = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Sizes in plain words, exact to the inch (a proposal is a promise): 21 -> "21 in",
 * 126 -> "10 ft 6 in", 156 -> "13 ft". Under 4 ft reads better in inches.
 */
export function sizeWords(inches: number): string {
  const v = Math.round(Math.abs(Number.isFinite(inches) ? inches : 0));
  if (v < 48) return `${v} in`;
  const ft = Math.floor(v / 12);
  const inch = v - ft * 12;
  return inch ? `${ft} ft ${inch} in` : `${ft} ft`;
}

const SHAPE_WORDS: Record<string, string> = { "one-wall": "One-wall", L: "L-shaped", U: "U-shaped", galley: "Galley" };

/** Plain words for an area's sizes, one short line per fact. */
export function areaFacts(area: Area, plainLength: (inches: number) => string = sizeWords): string[] {
  const out: string[] = [];
  const n = copiesOf(area);
  if (n > 1) out.push(`${n} of these, all the same`);
  if (area.kind === "kitchen" && area.kitchen) {
    const k = area.kitchen;
    out.push(`${SHAPE_WORDS[k.shape] || "Kitchen"} kitchen, walls ${k.walls.map(plainLength).join(" and ")}`);
    if (k.island) out.push(`Island ${plainLength(k.island.length)} by ${plainLength(k.island.depth)}${k.island.seats ? ", with seats" : ""}`);
    if (k.uppers) out.push(`Wall cabinets ${k.upperHeight} in tall`);
    if (k.tallUnits) out.push(`${k.tallUnits} tall pantry unit${k.tallUnits > 1 ? "s" : ""}`);
    if (k.cabinets?.length) out.push(`${k.cabinets.reduce((s, c) => s + c.qty, 0)} cabinets read from your plan`);
  } else if (area.kind === "vanity" && area.vanity) {
    const v = area.vanity;
    out.push(`${plainLength(v.width)} wide, ${plainLength(v.depth)} deep`);
    out.push(`${v.sinks === 2 ? "Two sinks" : "One sink"}, ${v.mount === "floating" ? "floating on the wall" : "standing on the floor"}`);
  } else if (area.kind === "closet" && area.closet) {
    const c = area.closet;
    out.push(`${c.type === "walk-in" ? "Walk-in" : "Reach-in"} closet, ${c.walls.map(plainLength).join(" and ")}`);
    out.push(`${plainLength(c.height)} tall, ${c.doors ? "with doors" : "open shelves and hanging"}`);
  } else if (area.kind === "paneling" && area.paneling) {
    const p = area.paneling;
    out.push(`${plainLength(p.length)} long, ${plainLength(p.height)} tall`);
    out.push(`${p.style === "fluted" ? "Fluted" : p.style === "shaker" ? "Shaker" : "Flat"} panels`);
  } else if (area.kind === "builtin" && area.builtin) {
    const b = area.builtin;
    const word: Record<string, string> = { bookcase: "Bookcase", media: "Media wall", bench: "Bench", desk: "Desk", pantry: "Pantry", mudroom: "Mudroom" };
    out.push(`${word[b.type] || "Built-in"}, ${plainLength(b.length)} long`);
    out.push(`${plainLength(b.height)} tall, ${plainLength(b.depth)} deep`);
  } else if (area.kind === "bar" && area.bar) {
    const b = area.bar;
    out.push(`Bar ${plainLength(b.length)} long${b.seats ? ", with seats" : ""}`);
    if (b.backBar) out.push("Back bar cabinets behind it");
  } else {
    out.push(AREA_WORDS[area.kind]?.blurb || "");
  }
  return out.filter(Boolean);
}

/**
 * "Smokey Engineered Stone" -> "Smokey": the line under the name already says Raphael Stone,
 * so the word is not said twice. Names without the generic ending stay as they are.
 */
export function stoneName(name: string): string {
  const t = name.replace(/\s+(?:engineered|mineral|natural|printed)\s+stone$/i, "").trim();
  return t.length >= 3 ? t : name;
}

/** The middle of a price range. Customer views may leave out or round `mid`. */
export function midOf(r: { low: number; high: number; mid?: number }): number {
  return typeof r.mid === "number" && Number.isFinite(r.mid) && r.mid > 0 ? r.mid : (r.low + r.high) / 2;
}

export interface MaterialRow {
  role: "door" | "finish" | "counter" | "hardware";
  label: string;
  name: string;
  detail?: string;
  image?: string;
  hex?: string;
  /** Door style rows draw a little door instead of a photo. */
  door?: "slab" | "shaker" | "slim-shaker";
}

/** The materials that apply to an area, in customer words, with a swatch. */
export function materialRows(spec: ProjectSpec, area: Area): MaterialRow[] {
  const m = resolveMaterials(spec, area);
  const rows: MaterialRow[] = [];
  const door = DOOR_STYLES.find((d) => d.id === m.door);
  rows.push({ role: "door", label: "Door style", name: door?.name || m.door, detail: door?.blurb, door: m.door });
  const f = lookupFinish(m.finish);
  rows.push({
    role: "finish",
    label: "Finish",
    name: f?.name || "Custom finish",
    detail: f ? [f.brand === "Paint" ? "Painted" : f.brand, f.brand === "Paint" ? "" : f.tierWords].filter(Boolean).join(", ") : undefined,
    image: f?.thumb || f?.image,
    hex: f?.hex,
  });
  if (m.counter && m.counter !== "none" && area.kind !== "paneling") {
    if (m.counter === "own") rows.push({ role: "counter", label: "Countertop", name: "Your own countertop", detail: "You supply it, we fit the cabinets to it" });
    else {
      const c = lookupFinish(m.counter);
      rows.push({ role: "counter", label: "Countertop", name: c ? stoneName(c.name) : "Stone countertop", detail: "Raphael Stone", image: c?.thumb || c?.image, hex: c?.hex });
    }
  }
  if (area.kind !== "paneling") {
    const h = HARDWARE_STYLES.find((x) => x.id === m.hardware);
    rows.push({ role: "hardware", label: "Handles", name: h?.name || m.hardware, detail: h?.blurb, hex: h && h.id !== "push" ? h.hex : undefined });
  }
  return rows;
}

// ---------------------------------------------------------------- pictures

/**
 * Picture shapes: "hero" 16:10 (the big picture of a room), "tile" 4:3 (small views),
 * "banner" 21:9 (one extra view across the page). A capture made in the shape fits
 * exactly; any other picture is cropped with object-fit cover, aimed a little below
 * the middle (where the cabinets are) by SHOT_POSITION.
 */
export type PictureShape = "hero" | "tile" | "banner";
export const SHOT_POSITION = "50% 65%";

export interface Shot {
  key: string;
  url: string;
  title: string;
  /** Captures made in an exact shape, when the 3D view saved them. */
  shapes?: Partial<Record<PictureShape, string>>;
}

export interface RoomImages {
  /** The big picture: the AI photo look when it is ready, else the 3D view. */
  hero?: { url: string; kind: "photo" | "3d"; shapes?: Partial<Record<PictureShape, string>> };
  /** The other views (photo straight on, 3D angle, front, top). */
  more: Shot[];
  /** A crop of the customer's plan with this room highlighted, when one was saved. */
  plan?: string;
}

/** The picture to show in a slot: the capture made in that shape when there is one. */
export function pictureFor(shot: { url: string; shapes?: Partial<Record<PictureShape, string>> }, shape: PictureShape): { src: string; exact: boolean } {
  const exact = shot.shapes?.[shape];
  return exact ? { src: exact, exact: true } : { src: shot.url, exact: false };
}

interface FileLike { name: string; url: string }
interface PhotoLike { areaId: string; view: string; url: string; createdAt?: string }

const VIEW_WORDS: Record<string, string> = { angle: "3D view", front: "3D, straight on", top: "3D, from above" };
const VIEWS = ["angle", "front", "top"];
/**
 * 3D capture names (captures.ts): <areaId>-angle.png and <areaId>-front.png are 16:10 (the hero
 * shape), <areaId>-<view>-4x3.jpg are tiles, <areaId>-banner.jpg is the angle view at 21:9.
 * Other shape words (hero, tile, 16x10, 21x9, wide) are read too.
 */
const CAPTURE = /^(.+)-(angle|front|top)(?:[-_](hero|tile|banner|wide|16x10|4x3|21x9))?\.(png|jpe?g|webp)$/i;
const BANNER = /^(.+)-banner\.(png|jpe?g|webp)$/i;
const CAPTURE_SHAPES: Record<string, PictureShape> = { hero: "hero", "16x10": "hero", tile: "tile", "4x3": "tile", banner: "banner", wide: "banner", "21x9": "banner" };

function parseCapture(name: string): { areaId: string; view: string; shape?: PictureShape } | null {
  const b = BANNER.exec(name);
  if (b) return { areaId: b[1], view: "angle", shape: "banner" };
  const m = CAPTURE.exec(name);
  if (!m) return null;
  return { areaId: m[1], view: m[2].toLowerCase(), shape: m[3] ? CAPTURE_SHAPES[m[3].toLowerCase()] : undefined };
}

/** Sort stored pictures into rooms: AI photos by area and view, 3D captures by their file name. */
export function roomImages(spec: ProjectSpec, files: { render3d?: FileLike[]; marked?: FileLike[] }, photos: PhotoLike[]): Record<string, RoomImages> {
  const out: Record<string, RoomImages> = {};
  const parsed = (files.render3d || []).map((f) => ({ f, c: parseCapture(f.name) })).filter((x) => x.c);
  for (const a of spec.areas) {
    const ph = photos.filter((p) => p.areaId === a.id).sort((x, y) => (x.view === "angle" ? -1 : y.view === "angle" ? 1 : 0));
    const byView = new Map<string, { url?: string; shapes: Partial<Record<PictureShape, string>> }>();
    for (const { f, c } of parsed) {
      if (c!.areaId !== a.id) continue;
      const cur = byView.get(c!.view) || { shapes: {} };
      if (c!.shape) cur.shapes[c!.shape] = f.url;
      else {
        cur.url = f.url;
        // the plain angle and front captures are made in the 16:10 hero shape
        if (/\.png$/i.test(f.name) && !cur.shapes.hero) cur.shapes.hero = f.url;
      }
      byView.set(c!.view, cur);
    }
    const caps = [...byView.entries()]
      .map(([view, v]) => ({
        key: `3d-${view}`,
        // a view saved only in shapes still has a picture: the hero, then the tile, then the banner
        url: v.url || v.shapes.hero || v.shapes.tile || v.shapes.banner || "",
        title: VIEW_WORDS[view] || "3D view",
        view,
        shapes: v.shapes,
      }))
      .filter((c) => c.url)
      .sort((x, y) => VIEWS.indexOf(x.view) - VIEWS.indexOf(y.view));
    const plan = (files.marked || []).find((f) => f.name.startsWith(`${a.id}.`) || f.name.startsWith(`${a.id}-`))?.url;
    let hero: RoomImages["hero"];
    const more: RoomImages["more"] = [];
    const strip = ({ key, url, title, shapes }: (typeof caps)[number]): Shot => ({ key, url, title, shapes });
    if (ph.length) {
      hero = { url: ph[0].url, kind: "photo" };
      ph.slice(1).forEach((p) => more.push({ key: `photo-${p.view}`, url: p.url, title: p.view === "front" ? "Photo look, straight on" : "Photo look" }));
      caps.forEach((c) => more.push(strip(c)));
    } else if (caps.length) {
      hero = { url: caps[0].url, kind: "3d", shapes: caps[0].shapes };
      caps.slice(1).forEach((c) => more.push(strip(c)));
    }
    out[a.id] = { hero, more, plan };
  }
  return out;
}

/** Whole marked plan pages (not the per-room crops), in upload order. */
export function planPages(spec: ProjectSpec, marked: FileLike[] = []): FileLike[] {
  const ids = spec.areas.map((a) => a.id);
  return marked.filter((f) => !ids.some((id) => f.name.startsWith(`${id}.`) || f.name.startsWith(`${id}-`)));
}

const UNIT: Record<string, string> = { lf: "lf", sf: "sf", ea: "ea", hr: "hr" };
export function unitOf(key: LineKey | string): string {
  const m = /-(lf|sf|ea|hr)$/.exec(key);
  return m ? UNIT[m[1]] : "";
}

/**
 * A cost line's quantity in one number and one unit, the way the owner reads it:
 * "16 ft", "5.7 ft", "55 sq ft", "6 hrs", "36". Feet keep one decimal, areas round to the foot.
 */
export function lineQty(qty: number, key: LineKey | string): string {
  const v = Number.isFinite(qty) ? qty : 0;
  switch (unitOf(key)) {
    case "lf":
      return `${qtyText(Math.round(v * 10) / 10)} ft`;
    case "sf":
      return `${qtyText(Math.round(v))} sq ft`;
    case "hr":
      return `${qtyText(Math.round(v * 10) / 10)} ${Math.round(v * 10) / 10 === 1 ? "hr" : "hrs"}`;
    default:
      return qtyText(Math.round(v * 10) / 10);
  }
}

/**
 * A cost line's name without the size the takeoff writes into it ("Wall cabinets, about 17 ft"
 * -> "Wall cabinets"): the quantity column says it once, exactly.
 */
export function lineName(label: string): string {
  const t = label.replace(/,\s*(?:about\s+)?[\d.,]+\s*(?:ft|feet|in|sq\s*ft|sf|hours?|hrs?|trips?)?\s*$/i, "").trim();
  return t || label;
}

/**
 * Shop and install hours as the owner reads them: whole hours, and the total is the sum of the
 * shown parts (81 + 56 = 137), never a separately rounded 138.
 */
export function hoursSplit(shopHrs: number, installHrs: number): { shop: number; install: number; total: number } {
  const shop = Math.round(Number.isFinite(shopHrs) ? shopHrs : 0);
  const install = Math.round(Number.isFinite(installHrs) ? installHrs : 0);
  return { shop, install, total: shop + install };
}

export interface LineGroup {
  areaId: string;
  name: string;
  lines: CostLine[];
  totals: Pick<CostLine, "material" | "shopHrs" | "installHrs" | "labor" | "sub" | "cost" | "sell">;
}

/** Cost lines grouped by room, in the spec's room order, then the whole-project lines. */
export function groupLines(lines: CostLine[], spec: ProjectSpec): LineGroup[] {
  const names = new Map(spec.areas.map((a) => [a.id, a.name] as const));
  const order = [...spec.areas.map((a) => a.id), "project"];
  const groups = new Map<string, CostLine[]>();
  for (const l of lines) {
    const id = l.areaId || "project";
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id)!.push(l);
  }
  const ids = [...groups.keys()].sort((a, b) => {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
  });
  return ids.map((id) => {
    const ls = groups.get(id)!;
    const sum = (k: keyof LineGroup["totals"]) => ls.reduce((s, l) => s + (Number(l[k]) || 0), 0);
    return {
      areaId: id,
      name: names.get(id) || (id === "project" ? "Whole project" : id === "extras" ? "Added items" : "Other"),
      lines: ls,
      totals: { material: sum("material"), shopHrs: sum("shopHrs"), installHrs: sum("installHrs"), labor: sum("labor"), sub: sum("sub"), cost: sum("cost"), sell: sum("sell") },
    };
  });
}

/**
 * Split a final price across rooms in proportion to their computed prices, so the
 * room prices on a final proposal add up to exactly the final price (extras keep
 * their own price). Rounded to $10; the rounding difference lands on the largest room.
 */
export function splitFinal(final: number, rooms: Array<{ areaId: string; mid: number }>, extrasTotal: number): Map<string, number> {
  const out = new Map<string, number>();
  rooms = rooms.map((r) => ({ ...r, mid: Number.isFinite(r.mid) ? r.mid : 0 }));
  const pool = Math.max(0, final - extrasTotal);
  const sum = rooms.reduce((s, r) => s + Math.max(0, r.mid), 0);
  if (!rooms.length) return out;
  let used = 0;
  rooms.forEach((r) => {
    const v = sum > 0 ? Math.round(((pool * Math.max(0, r.mid)) / sum) / 10) * 10 : Math.round(pool / rooms.length / 10) * 10;
    out.set(r.areaId, v);
    used += v;
  });
  const big = rooms.reduce((a, b) => (b.mid > a.mid ? b : a));
  out.set(big.areaId, (out.get(big.areaId) || 0) + (pool - used));
  return out;
}

/** Added items as the customer's page lists them: a name and a price above zero. */
export function customerExtras(spec: Pick<ProjectSpec, "extras">): Array<{ id: string; label: string; price: number }> {
  return (spec.extras || []).filter((x) => Boolean(x.label?.trim()) && Number(x.price) > 0).map(({ id, label, price }) => ({ id, label, price }));
}

export function customerExtrasTotal(spec: Pick<ProjectSpec, "extras">): number {
  return customerExtras(spec).reduce((s, x) => s + x.price, 0);
}

/**
 * The middle of a range the way the customer's page gets it: the server never sends the exact
 * computed sell to a customer, only a mid rounded to whole hundreds (plan-quote publicPrice).
 * Both pages split prices from this, so the owner's "Customer sees" matches to the dollar.
 */
export function publicMid(r: { low: number; high: number; mid?: number }): number {
  return Math.round(midOf(r) / 100) * 100;
}

/**
 * Each room's price as the customer's page shows it: the final price split over the rooms
 * once it is sent, else the room's range. The server spreads delivery, design and added
 * items over the rooms; the page lists added items on their own, so their share is taken
 * back out of the room ranges. Empty when the job is priced by hand (and not final yet).
 * Takes the customer's price or the owner's exact one: mids are rounded like the server's.
 */
export function customerRoomPrices(price: CustomerPrice | null | undefined, extrasTotal: number, finalPrice?: number | null): Map<string, string> {
  const out = new Map<string, string>();
  const areas = price?.areas || [];
  if (finalPrice && finalPrice > 0) {
    const shares = splitFinal(finalPrice, areas.map((a) => ({ areaId: a.areaId, mid: publicMid(a) })), extrasTotal);
    for (const a of areas) out.set(a.areaId, money(shares.get(a.areaId) || 0));
    return out;
  }
  if (!price || price.handPriced) return out;
  const totalMid = publicMid(price.total);
  const keep = totalMid > 0 ? Math.max(0, totalMid - extrasTotal) / totalMid : 1;
  for (const a of areas) {
    out.set(a.areaId, keep < 1 ? moneyRange(roundPrice(a.low * keep), roundPrice(a.high * keep)) : moneyRange(a.low, a.high));
  }
  return out;
}
