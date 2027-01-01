// Price my plans (server only): plain words for emails and prompts.

import { splashWords } from "../plans/splash.ts";
import { DOOR_STYLES, HARDWARE_STYLES, LEAD_COUNTERS, LEAD_FINISHES, PAINT_COLORS, resolveMaterials } from "../plans/catalog.ts";
import type { Area, Materials, ProjectSpec } from "../plans/types.ts";

export function money(n: number): string {
  const v = Math.round(Number(n) || 0);
  return `${v < 0 ? "-" : ""}$${Math.abs(v).toLocaleString("en-US")}`;
}

export function pct(n: number): string {
  return `${(Math.round((Number(n) || 0) * 1000) / 10).toFixed(1)}%`;
}

/** 150 -> 12' 6" */
export function ftIn(inches: number | undefined): string {
  const v = Math.round((Number(inches) || 0) * 2) / 2;
  const ft = Math.floor(v / 12);
  const inch = Math.round((v - ft * 12) * 2) / 2;
  if (!ft) return `${inch}"`;
  return inch ? `${ft}' ${inch}"` : `${ft}'`;
}

function titleCase(s: string): string {
  return s.replace(/\b([a-z])/g, (m) => m.toUpperCase());
}

const BRANDS: Array<[string, string]> = [
  ["tafisa-", "Tafisa"],
  ["shinnoki-", "Shinnoki"],
  ["egger-", "Egger"],
  ["wilsonart-", "Wilsonart"],
  ["agt-", "AGT"],
  ["raphael-", "Raphael Stone"],
];

/** "tafisa-sheer-beauty" -> { brand: "Tafisa", name: "Sheer Beauty" } (best effort from the id). */
export function materialName(id: string): { brand: string; name: string; hex?: string } {
  const v = String(id || "");
  if (v === "none") return { brand: "", name: "No countertop" };
  if (v === "own") return { brand: "", name: "Your own countertop" };
  if (v.startsWith("paint:")) {
    const p = PAINT_COLORS.find((c) => c.id === v);
    return { brand: "Painted", name: p?.name || titleCase(v.slice(6).replace(/-/g, " ")), hex: p?.hex };
  }
  for (const [prefix, brand] of BRANDS) {
    if (v.startsWith(prefix)) {
      let rest = v.slice(prefix.length).replace(/-+$/g, "");
      if (brand === "Shinnoki") rest = rest.replace(/^s\d+-/, "");
      const name = /^[a-z]\d/i.test(rest) ? rest.toUpperCase().replace(/-/g, " ") : titleCase(rest.replace(/-/g, " "));
      return { brand, name: name || brand };
    }
  }
  return { brand: "", name: titleCase(v.replace(/[-_:]+/g, " ")) };
}

export function doorWords(door: string): string {
  return DOOR_STYLES.find((d) => d.id === door)?.name || door;
}

export function hardwareWords(h: string): string {
  const info = HARDWARE_STYLES.find((x) => x.id === h);
  if (!info) return h;
  return h === "push" ? "Push to open" : `${info.name} handles`;
}

export function areaMaterials(spec: ProjectSpec, area: Area): Materials {
  return resolveMaterials(spec, area);
}

/** The stone on the wall, in the middle of a sentence; nothing when none is priced. */
function wallStone(m: Materials, area: Pick<Area, "kind" | "kitchen">): string[] {
  const w = splashWords(m, area);
  return w ? [w.replace(/^Stone/, "stone")] : [];
}

/** "Slim shaker doors, Tafisa Sheer Beauty, Raphael Stone Calacatta Statuario top, Brass handles" */
export function materialsLine(m: Materials, area: Pick<Area, "kind" | "kitchen">): string {
  const kind = area.kind;
  const finish = materialName(m.finish);
  const fin = finish.brand === "Painted" ? `Painted ${finish.name.toLowerCase()}` : [finish.brand, finish.name].filter(Boolean).join(" ");
  const parts = [`${doorWords(m.door)} doors`, fin];
  if (kind === "kitchen" || kind === "vanity" || kind === "bar") {
    const c = materialName(m.counter);
    parts.push(m.counter === "none" || m.counter === "own" ? c.name : `${c.brand ? c.brand + " " : ""}${c.name} top`);
    parts.push(...wallStone(m, area));
  }
  if (kind !== "paneling") parts.push(hardwareWords(m.hardware));
  return parts.join(", ");
}

/**
 * A material name we can put in a customer email. Material ids are typed by the
 * browser, so a name is used only when it is a known pick, or plainly shaped:
 * up to 3 capitalized words of letters (no digits, dots or symbols), or a short
 * Egger or Wilsonart code such as "U961 ST2". Otherwise the brand alone.
 */
function plainMaterial(id: string, generic: string, bare: string): string {
  const m = materialName(id);
  const known = LEAD_FINISHES.includes(id) || LEAD_COUNTERS.includes(id);
  const words = /^[A-Z][a-z]{0,13}(?: [A-Z][a-z]{0,13}){0,2}$/.test(m.name) && m.name.length <= 30;
  const code = (m.brand === "Egger" || m.brand === "Wilsonart") && /^[A-Z]{1,2}\d{2,4}(?: [A-Z]{1,3}\d{0,2})?$/.test(m.name);
  if (known || words || code) return [m.brand, m.name].filter(Boolean).join(" ");
  if (!m.brand) return bare;
  return generic ? `${m.brand} ${generic}` : m.brand;
}

/** materialsLine for customer emails: only enum words and plainly shaped material names. */
export function customerMaterialsLine(m: Materials, area: Pick<Area, "kind" | "kitchen">): string {
  const kind = area.kind;
  let fin: string;
  if (m.finish.startsWith("paint:")) {
    const paint = PAINT_COLORS.find((c) => c.id === m.finish);
    fin = paint ? `Painted ${paint.name.toLowerCase()}` : "Painted finish";
  } else {
    fin = plainMaterial(m.finish, "finish", "Custom finish");
  }
  const parts = [`${doorWords(m.door)} doors`, fin];
  if (kind === "kitchen" || kind === "vanity" || kind === "bar") {
    if (m.counter === "none") parts.push("No countertop");
    else if (m.counter === "own") parts.push("Your own countertop");
    else parts.push(`${plainMaterial(m.counter, "", "Stone")} top`);
    parts.push(...wallStone(m, area));
  }
  if (kind !== "paneling") parts.push(hardwareWords(m.hardware));
  return parts.join(", ");
}

const KIND_WORDS: Record<Area["kind"], [string, string]> = {
  kitchen: ["Kitchen", "kitchens"],
  vanity: ["Vanity", "vanities"],
  closet: ["Closet", "closets"],
  paneling: ["Wall paneling", "paneled walls"],
  builtin: ["Built-in", "built-ins"],
  bar: ["Bar", "bars"],
};

/** "Kitchen + 2 vanities + Closet" */
export function areaSummary(spec: ProjectSpec): string {
  const counts = new Map<Area["kind"], number>();
  for (const a of spec.areas || []) counts.set(a.kind, (counts.get(a.kind) || 0) + 1);
  const order: Area["kind"][] = ["kitchen", "vanity", "closet", "builtin", "bar", "paneling"];
  return order
    .filter((k) => counts.get(k))
    .map((k) => {
      const n = counts.get(k)!;
      return n === 1 ? KIND_WORDS[k][0] : `${n} ${KIND_WORDS[k][1]}`;
    })
    .join(" + ");
}

/** Owner-facing size summary of an area. */
export function sizeWords(a: Area): string {
  if (a.kind === "kitchen" && a.kitchen) {
    const k = a.kitchen;
    const bits = [`${k.shape === "one-wall" ? "One wall" : k.shape === "galley" ? "Galley" : `${k.shape} shape`}, runs ${k.walls.map(ftIn).join(" + ")}`];
    if (k.island) bits.push(`island ${ftIn(k.island.length)} x ${ftIn(k.island.depth)}${k.island.seats ? " with seats" : ""}`);
    bits.push(k.uppers ? `uppers ${k.upperHeight}"` : "no uppers");
    if (k.tallUnits) bits.push(`${k.tallUnits} tall`);
    bits.push(`ceiling ${ftIn(k.ceiling)}`);
    const ap = k.appliances;
    const apps = [ap.sink && "sink", ap.dishwasher && "dishwasher", ap.range && `range ${ap.rangeWidth || 30}"`, ap.fridge && `fridge ${ap.fridgeWidth || 36}"`, ap.hood && "hood"].filter(Boolean);
    if (apps.length) bits.push(apps.join(", "));
    if (k.cabinets?.length) bits.push(`${k.cabinets.reduce((n, c) => n + (c.qty || 1), 0)} cabinets from codes`);
    return bits.join("; ");
  }
  if (a.kind === "vanity" && a.vanity) {
    const v = a.vanity;
    return `${ftIn(v.width)} wide x ${ftIn(v.depth)} deep, ${v.sinks} sink${v.sinks > 1 ? "s" : ""}, ${v.mount}`;
  }
  if (a.kind === "closet" && a.closet) {
    const c = a.closet;
    return `${c.type}, walls ${c.walls.map(ftIn).join(" + ")}, ${ftIn(c.height)} high, ${c.doors ? "with doors" : "open"}`;
  }
  if (a.kind === "paneling" && a.paneling) {
    const p = a.paneling;
    return `${ftIn(p.length)} long x ${ftIn(p.height)} high, ${p.style}`;
  }
  if (a.kind === "builtin" && a.builtin) {
    const b = a.builtin;
    return `${b.type}, ${ftIn(b.length)} long x ${ftIn(b.height)} high x ${ftIn(b.depth)} deep`;
  }
  if (a.kind === "bar" && a.bar) {
    const b = a.bar;
    return `${ftIn(b.length)} long${b.backBar ? ", back bar" : ""}${b.seats ? ", seats" : ""}`;
  }
  return "Default size (not read from the plan)";
}

export const ROLE_WORDS: Record<string, string> = {
  homeowner: "Homeowner",
  designer: "Designer or architect",
  contractor: "Contractor or developer",
};

/** Owner-facing first word of the name (escaped wherever it is shown). */
export function firstName(name: string | undefined): string {
  return String(name || "").trim().split(/\s+/)[0]?.slice(0, 40) || "";
}

/**
 * A first name that is safe to put in an email we send to whatever address was
 * typed: 1 to 20 letters (a hyphen or apostrophe between letters is fine), no
 * dots, slashes, @, digits or anything else. Otherwise "" and the email says "Hello,".
 */
export function safeFirstName(name: string | undefined): string {
  const first = String(name || "").normalize("NFC").trim().split(/\s+/)[0] || "";
  if (first.length < 1 || first.length > 20) return "";
  return /^\p{L}+(?:['’-]\p{L}+)*$/u.test(first) ? first : "";
}

const BUILTIN_WORDS: Record<string, string> = {
  bookcase: "Bookcase",
  media: "Media wall",
  bench: "Bench",
  desk: "Desk",
  pantry: "Pantry",
  mudroom: "Mudroom lockers",
};

/** What an area is, in our words (never the name the customer typed). */
export function kindLabel(a: Pick<Area, "kind" | "builtin">): string {
  switch (a.kind) {
    case "kitchen":
      return "Kitchen";
    case "vanity":
      return "Bathroom vanity";
    case "closet":
      return "Closet";
    case "paneling":
      return "Wall paneling";
    case "builtin":
      return BUILTIN_WORDS[a.builtin?.type || ""] || "Built-in";
    case "bar":
      return "Bar";
    default:
      return "Cabinets";
  }
}

/** Area id -> "Kitchen", "Bathroom vanity 1", "Bathroom vanity 2" (numbered only when a label repeats). */
export function areaLabels(spec: ProjectSpec): Map<string, string> {
  const areas = spec.areas || [];
  const total = new Map<string, number>();
  for (const a of areas) total.set(kindLabel(a), (total.get(kindLabel(a)) || 0) + 1);
  const seen = new Map<string, number>();
  const out = new Map<string, string>();
  for (const a of areas) {
    const base = kindLabel(a);
    const n = (seen.get(base) || 0) + 1;
    seen.set(base, n);
    out.set(a.id, (total.get(base) || 0) > 1 ? `${base} ${n}` : base);
  }
  return out;
}

/**
 * Remove anything link-like (web addresses, bare domains, email addresses,
 * schemes such as javascript:) from text that goes into an email to a customer.
 */
export function stripUrls(text: string): string {
  return String(text || "")
    .replace(/\b[a-z][a-z0-9+.-]{1,15}:\/\/\S*/gi, " ")
    .replace(/\b(?:mailto|javascript|data|file|tel|sms|vbscript):\S*/gi, " ")
    .replace(/\S+@\S+/g, " ")
    .replace(/\bwww\.\S*/gi, " ")
    .replace(/[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)*\.[\p{L}]{2,}\b\S*/gu, " ")
    .replace(/[<>]/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}
