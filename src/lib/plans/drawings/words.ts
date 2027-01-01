// Price my plans drawings: the plain words printed on drawings.
import { DOOR_STYLES, HARDWARE_STYLES } from "@plans/catalog.ts";
import type { Area, AreaLayout, Materials, Piece } from "@plans/types.ts";
import { lookupFinish } from "@/lib/plans/finishLookup";
import { formatIn } from "./format";

/**
 * Labels on cabinets: "shop" prints the shop codes (SB36, DB21, W3036) with a
 * code key, for the owner and the shop; "plain" prints words a customer reads
 * at a glance ("Sink", "Drawers 21 in", "Upper 30 in").
 */
export type LabelMode = "shop" | "plain";

/** A, B, C ... for run 0, 1, 2 ... */
export function runLetter(i: number): string {
  return i < 26 ? String.fromCharCode(65 + i) : `R${i + 1}`;
}

/** Customer words for one run of an area: "Wall A", "Island", "Back bar". */
/** "Kitchen, wall A", but never a word twice: a closet with one wall is "Closet", not "Closet, closet". */
export function drawingTitle(area: string, part: string): string {
  const words = (t: string) => t.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const name = area.trim();
  if (!name) return part;
  const [a, b] = [words(name), words(part)];
  if (b.every((w) => a.includes(w))) return name;
  if (a.every((w) => b.includes(w))) return part;
  return `${name}, ${part.charAt(0).toLowerCase()}${part.slice(1)}`;
}

export function runTitle(layout: AreaLayout, runIndex: number): string {
  const run = layout.runs[runIndex];
  const letter = runLetter(runIndex);
  if (!run) return `Wall ${letter}`;
  switch (layout.kind) {
    case "kitchen":
      if (run.peninsula) return "Peninsula";
      return run.island ? "Island" : layout.runs.filter((r) => !r.island).length > 1 ? `Wall ${letter}` : "Cabinet wall";
    case "bar":
      return run.island ? "Bar" : "Back bar";
    case "vanity":
      return "Vanity";
    case "paneling":
      return "Paneling";
    case "builtin":
      return "Built-in";
    case "closet":
      return layout.runs.length > 1 ? `Wall ${letter}` : "Closet";
  }
}

/** Plain words under an appliance's shop label. */
export const APPLIANCE_WORDS: Partial<Record<Piece["kind"], string>> = {
  range: "Stove",
  fridge: "Fridge",
  dishwasher: "Dishwasher",
  "sink-base": "Sink",
  hood: "Hood",
};

const CODE_WORDS: Array<[RegExp, string, string]> = [
  [/^REF/, "REF", "fridge"],
  [/^HOOD/, "HOOD", "hood"],
  [/^WBC/, "WBC", "corner wall cabinet"],
  [/^CLH/, "CLH", "closet, hanging"],
  [/^CLS/, "CLS", "closet, shelves"],
  [/^CLD/, "CLD", "closet, drawers"],
  [/^DW/, "DW", "dishwasher"],
  [/^DB/, "DB", "drawers"],
  [/^DD/, "DD", "desk drawers"],
  [/^DK/, "DK", "desk"],
  [/^SB/, "SB", "sink cabinet"],
  [/^BC/, "BC", "corner cabinet"],
  [/^BR/, "BR", "bar cabinet"],
  [/^BK/, "BK", "bookcase"],
  [/^BN/, "BN", "bench"],
  [/^LB/, "LB", "lower cabinet"],
  [/^SH/, "SH", "open shelves"],
  [/^TP/, "TP", "tall cabinet"],
  [/^OV/, "OV", "wall oven cabinet"],
  [/^TV/, "TV", "open place for a TV"],
  [/^B\d/, "B", "base cabinet"],
  [/^W\d/, "W", "wall cabinet"],
  [/^V\d/, "V", "vanity"],
  [/^F\d/, "F", "filler"],
  [/^R\d/, "R", "stove"],
  [/^P\d/, "P", "panel"],
];

/** "B base cabinet, W wall cabinet, ..." for the codes used on a drawing, in reading order. */
export function codeKey(labels: string[]): Array<{ code: string; words: string }> {
  const seen = new Map<string, string>();
  for (const l of labels) {
    for (const [re, code, words] of CODE_WORDS) {
      if (re.test(l)) {
        if (!seen.has(code)) seen.set(code, words);
        break;
      }
    }
  }
  return [...seen].map(([code, words]) => ({ code, words }));
}

function finishWords(id: string): string {
  const f = lookupFinish(id);
  if (!f) {
    const bare = id.replace(/^paint:/, "").replace(/[-_]+/g, " ").trim();
    return bare ? bare.charAt(0).toUpperCase() + bare.slice(1) : "";
  }
  if (f.kind === "paint") return `painted ${f.name.toLowerCase()}`;
  return `${f.name} by ${f.brand}`;
}

function counterWords(id: string): string {
  if (!id || id === "none") return "";
  if (id === "own") return "your own top";
  const f = lookupFinish(id);
  if (!f) return id.replace(/^raphael-/, "").replace(/-/g, " ");
  return `${f.name} by ${f.brand}`;
}

/**
 * The material note under an elevation:
 * "Doors: Slim shaker, Sheer Beauty by Tafisa. Top: Calacatta Statuario by Raphael Stone. Handles: Brass."
 */
export function materialNote(layout: AreaLayout, materials: Materials, area?: Area): string {
  const door = DOOR_STYLES.find((d) => d.id === materials.door)?.name || "Flat";
  const finish = finishWords(materials.finish);
  const parts: string[] = [];
  if (layout.kind === "paneling") {
    const style = area?.paneling?.style;
    const styleWord = style === "fluted" ? "Fluted" : style === "shaker" ? "Shaker" : "Flat";
    parts.push(`Panels: ${styleWord}${finish ? `, ${finish}` : ""}.`);
    return parts.join(" ");
  }
  const hasFronts = layout.runs.some((r) => r.pieces.some((p) => !p.appliance && (p.doors > 0 || p.drawers > 0)));
  const openCloset = layout.kind === "closet" && !layout.runs.some((r) => r.pieces.some((p) => p.doors > 0));
  if (openCloset) parts.push(`Finish: ${finish || "to match"}.`);
  else if (hasFronts) parts.push(`Doors: ${door}${finish ? `, ${finish}` : ""}.`);
  else if (finish) parts.push(`Finish: ${finish}.`);
  const top = counterWords(materials.counter);
  const hasCounter = layout.runs.some((r) => !!r.counter);
  if (hasCounter && top) parts.push(`Top: ${top}.`);
  if (hasFronts) {
    const hw = HARDWARE_STYLES.find((h) => h.id === materials.hardware);
    parts.push(materials.hardware === "push" ? "Handles: none, push to open." : `Handles: ${hw?.name || "Brass"}.`);
  }
  return parts.join(" ");
}

export function hardwareHex(materials?: Materials): string | null {
  if (!materials || materials.hardware === "push") return null;
  return HARDWARE_STYLES.find((h) => h.id === materials.hardware)?.hex || "#B58A4C";
}

/** Inches in words: 24 -> "24 in", 15.75 -> "15 3/4 in". */
export function plainInches(inches: number): string {
  return `${formatIn(inches).replace(/"$/, "")} in`;
}

/**
 * Customer words for a piece, longest first (the drawing uses the first that
 * fits). Empty for pieces that carry no label (fillers). `sink`: a bowl sits over this piece.
 */
export function plainLabel(p: Pick<Piece, "kind" | "width" | "label" | "tv" | "hooks">, sink = true): string[] {
  const w = plainInches(p.width);
  const corner = /^LS/i.test(p.label) ? ["Corner, turntable", "Corner"] : ["Corner cabinet", "Corner"];
  switch (p.kind) {
    case "sink-base":
      return ["Sink"];
    case "drawer-base":
      return [`Drawers ${w}`, "Drawers", w];
    case "base":
      return [`Cabinet ${w}`, w];
    case "corner-base":
      return corner;
    case "dishwasher":
      return ["Dishwasher", "DW"];
    case "range":
      return ["Stove"];
    case "fridge":
      return ["Fridge"];
    case "hood":
      return ["Hood"];
    case "wall":
      return [`Upper ${w}`, "Upper", w];
    case "corner-wall":
      return ["Upper corner", "Corner"];
    case "tall":
      return /^OV/i.test(p.label) ? ["Wall oven", "Oven"] : [`Pantry ${w}`, "Pantry"];
    case "end-panel":
      return ["Panel"];
    case "vanity":
      return sink ? [`Sink ${w}`, "Sink"] : [`Drawers ${w}`, "Drawers", w];
    case "closet-hang":
      return ["Hanging"];
    case "closet-shelves":
      return ["Shelves"];
    case "closet-drawers":
      return ["Drawers"];
    case "panel":
      return [`Panel ${w}`, "Panel", w];
    case "bookcase":
      return p.tv ? ["TV"] : p.hooks ? ["Coat hooks", "Hooks"] : ["Shelves"];
    case "bench":
      return ["Bench"];
    case "desk":
      return ["Knee space", "Desk"];
    case "bar-front":
      return ["Bar front"];
    default:
      return [];
  }
}
