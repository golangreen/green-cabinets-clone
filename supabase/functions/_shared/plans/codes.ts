// Price my plans: read cabinet codes the way they are written on real plans.
//
// Pure TypeScript (browser and Deno). Sizes are inches. No money in here.
//
// Handles the common families: B24, DB30, DWR30, SB33, LS36/42, BLS36, BC36,
// BBC42, TB18, W3018, W33X36, W301718 (width, height, depth), WC2442, WBC2436,
// BWC2430, WS3036, TP302494.8 (width, depth, height), TP2496, OV30, V36, VDB24,
// fillers like F3-1/2"32, UF3 and FV3, valances (VAL30, FV30), crown (CRN96),
// hoods (RH36) and appliances like REF36, "FRIDGE 36", DW, "Oven 30", R30,
// MICRO30. Farm sink bases (FSB36, ASB36, SBF36), microwave bases (BMW30),
// utility talls (U2484, UB36), base trays (BT18) and plain words ("PANTRY 24",
// "OVEN TOWER 33", "SINK BASE 36") too. A code we do not know that still starts
// with B, W, T, U, P or V and has a size is read by its first letter (base,
// wall, tall, vanity) with low confidence, so it is priced instead of dropped.
// Anything else returns null.

import type { CabinetCode } from "./types.ts";

type Kind = CabinetCode["kind"];

/** A cabinet family: what the prefix means and how to read the numbers after it. */
interface Family {
  /** Prefixes, longest first within the list. */
  prefixes: string[];
  kind: Kind;
  /** Plain words for the customer. */
  name: string;
  /**
   * How the digits after the prefix read:
   * w: width only; wh: width + height (+ depth if 6 digits, 2020 style);
   * tall: width + depth + height (TP302494.8) or width + height (TP2496);
   * panel: width (+ height).
   */
  dims: "w" | "wh" | "tall" | "panel";
  /** Fronts for hardware counts. */
  fronts: "base" | "drawers" | "tray" | "sink" | "corner" | "doors" | "tall" | "none";
}

// Order matters: longer and more specific prefixes first.
const FAMILIES: Family[] = [
  // ---- panels (before base "B", range "R", dishwasher "DW")
  { prefixes: ["FP", "BP"], kind: "panel", name: "Finished panel", dims: "panel", fronts: "none" },
  { prefixes: ["REP", "RP"], kind: "panel", name: "Fridge panel", dims: "panel", fronts: "none" },
  { prefixes: ["DWP"], kind: "panel", name: "Dishwasher panel", dims: "panel", fronts: "none" },
  { prefixes: ["BDE", "WDE", "TDE", "FEP", "BEP", "WEP", "TEP", "EP"], kind: "panel", name: "Finished end panel", dims: "panel", fronts: "none" },

  // ---- tall (OVD before OV)
  { prefixes: ["OVD", "OC", "OV", "OT", "TO"], kind: "tall", name: "Oven tower", dims: "tall", fronts: "tall" },
  { prefixes: ["TP", "PC", "PT"], kind: "tall", name: "Tall pantry", dims: "tall", fronts: "tall" },
  { prefixes: ["UC", "UT", "TC", "TU"], kind: "tall", name: "Tall cabinet", dims: "tall", fronts: "tall" },
  // U2484, U182484, UB36: utility (broom, linen) talls. UF3 is a filler, read before the families.
  { prefixes: ["UB", "U"], kind: "tall", name: "Utility cabinet", dims: "tall", fronts: "tall" },

  // ---- wall (specific prefixes before plain W)
  { prefixes: ["WBC", "BWC"], kind: "wall", name: "Blind corner wall cabinet", dims: "wh", fronts: "doors" },
  { prefixes: ["WDC", "WSQ", "WCOR", "WC", "BLW", "CW", "WD"], kind: "wall", name: "Corner wall cabinet", dims: "wh", fronts: "doors" },
  { prefixes: ["WEC"], kind: "wall", name: "Wall end cabinet", dims: "wh", fronts: "doors" },
  { prefixes: ["WMC", "MW"], kind: "wall", name: "Microwave wall cabinet", dims: "wh", fronts: "doors" },
  { prefixes: ["WGD", "WG"], kind: "wall", name: "Glass door wall cabinet", dims: "wh", fronts: "doors" },
  { prefixes: ["WR"], kind: "wall", name: "Wine rack", dims: "wh", fronts: "none" },
  { prefixes: ["AGD", "AG"], kind: "wall", name: "Appliance garage", dims: "wh", fronts: "doors" },
  // WS3036: an open wall shelf unit, 30 wide and 36 high (WS36 alone is a single shelf, see OTHER)
  { prefixes: ["WS"], kind: "wall", name: "Open wall shelf", dims: "wh", fronts: "none" },
  { prefixes: ["W"], kind: "wall", name: "Wall cabinet", dims: "wh", fronts: "doors" },

  // ---- vanity (VAL is a valance, handled under "other")
  { prefixes: ["VDB", "VD"], kind: "vanity", name: "Vanity with drawers", dims: "w", fronts: "drawers" },
  { prefixes: ["VSB", "VS"], kind: "vanity", name: "Vanity sink base", dims: "w", fronts: "sink" },
  { prefixes: ["VANITY", "VB", "VAN", "V"], kind: "vanity", name: "Vanity", dims: "w", fronts: "sink" },

  // ---- base (specific prefixes before plain B)
  { prefixes: ["BLS"], kind: "base", name: "Blind corner base with lazy susan", dims: "w", fronts: "corner" },
  { prefixes: ["LSB", "LS"], kind: "base", name: "Corner base with lazy susan", dims: "w", fronts: "corner" },
  { prefixes: ["BBC", "BLB", "BC", "BB"], kind: "base", name: "Blind corner base", dims: "w", fronts: "corner" },
  { prefixes: ["CSB", "DSB"], kind: "base", name: "Corner sink base", dims: "w", fronts: "sink" },
  // apron front (farmhouse) sinks: FSB36, ASB36, SBF36
  { prefixes: ["AFSB", "FSB", "ASB", "SBF"], kind: "base", name: "Farm sink base", dims: "w", fronts: "sink" },
  { prefixes: ["EZR"], kind: "base", name: "Easy reach corner base", dims: "w", fronts: "corner" },
  { prefixes: ["SBA", "SB"], kind: "base", name: "Sink base", dims: "w", fronts: "sink" },
  { prefixes: ["DWR", "DB"], kind: "base", name: "Drawer base", dims: "w", fronts: "drawers" },
  { prefixes: ["BTD", "TB", "BT"], kind: "base", name: "Tray base", dims: "w", fronts: "tray" },
  { prefixes: ["BWBK", "BWKW", "BWB", "WBB"], kind: "base", name: "Trash pull-out base", dims: "w", fronts: "tray" },
  { prefixes: ["BPO", "BPS"], kind: "base", name: "Pull-out base", dims: "w", fronts: "tray" },
  { prefixes: ["BEC"], kind: "base", name: "Base end cabinet", dims: "w", fronts: "doors" },
  { prefixes: ["MCB"], kind: "base", name: "Microwave base", dims: "w", fronts: "base" },
  { prefixes: ["BMWD", "BMW"], kind: "base", name: "Microwave base", dims: "w", fronts: "tray" },
  { prefixes: ["FDB", "FD"], kind: "base", name: "Base cabinet, full doors", dims: "w", fronts: "doors" },
  { prefixes: ["BR"], kind: "base", name: "Bar cabinet", dims: "w", fronts: "base" },
  { prefixes: ["B"], kind: "base", name: "Base cabinet", dims: "w", fronts: "base" },
];

/**
 * Recognized items that are not cabinet boxes (moldings, accessories). Width read when present.
 * `linear`: the number is a run length (crown comes in long sticks): a small bare number or one
 * marked ' / FT / LF is feet.
 */
const OTHER: Array<{ re: RegExp; name: string; linear?: boolean }> = [
  { re: /^(?:CRN|CROWN)\s*-?\s*(\d+(?:\.\d+)?)?\s*('|FT|LF)?/, name: "Crown molding", linear: true },
  { re: /^(?:CMD|TLM|SM|OCM|RCRM|LTRM|WDM|LR)\s*-?\s*(\d+(?:\.\d+)?)?/, name: "Molding" },
  { re: /^(?:TK|TOE ?KICK)\s*-?\s*(\d+(?:\.\d+)?)?/, name: "Toe kick" },
  { re: /^VAL\s*-?\s*(\d+(?:\.\d+)?)?/, name: "Valance" },
  { re: /^ROT\s*-?\s*(\d+(?:\.\d+)?)?/, name: "Roll-out tray" },
  { re: /^WH\s*-?\s*(\d+(?:\.\d+)?)/, name: "Wood hood" },
  // RH36, RH3630: a range hood (width first)
  { re: /^RH\s*-?\s*(\d{2})(?:\d{2})?(?![\d.])/, name: "Range hood" },
  // WS36: one open shelf (WS3036 is a shelf unit, read as a wall cabinet)
  { re: /^WS\s*-?\s*(\d{1,2}(?:\.\d+)?)(?![\d.])/, name: "Open shelf" },
  { re: /^BS\s*-?\s*(\d{2})(?:\d{2})?(?![\d.])/, name: "Open shelf" },
  { re: /^BS\s*-?\s*(\d(?:\.\d+)?)(?![\d.])/, name: "Open shelf" },
  { re: /^BSR\s*-?\s*(\d+(?:\.\d+)?)/, name: "Spice pull-out" },
  { re: /^RAS-?[\dA-Z-]*/, name: "Pull-out organizer" },
];

/** Appliances read by word or short code. Default widths when the plan leaves them out. */
const APPLIANCES: Array<{ re: RegExp; name: string; width: number }> = [
  { re: /^(?:REFRIGERATOR|REFRIG|REF|FRIDGE|FRIG)\s*-?\s*(\d{2}(?:\.\d+)?)?(?:\b|$)/, name: "Fridge", width: 36 },
  { re: /^(?:DISHWASHER|DW)\s*-?\s*(\d{2})?$/, name: "Dishwasher", width: 24 },
  { re: /^(?:DOUBLE OVEN|WALL OVEN|OVEN|WO)\s*-?\s*(\d{2})?$/, name: "Oven", width: 30 },
  { re: /^(?:RANGE|R)\s*-?\s*(\d{2})$/, name: "Range", width: 30 },
  { re: /^RANGE$/, name: "Range", width: 30 },
  { re: /^(?:MICROWAVE|MICRO|MWO|MW)\s*-?\s*(\d{2})?$/, name: "Microwave", width: 30 },
  { re: /^(?:COOKTOP|CT)\s*-?\s*(\d{2})?$/, name: "Cooktop", width: 30 },
  { re: /^(?:HOOD|RANGE HOOD)\s*-?\s*(\d{2})?$/, name: "Hood", width: 30 },
  { re: /^(?:WINE|BEVERAGE|BEV)\s*(?:FRIDGE|COOLER|CENTER|REF)?\s*-?\s*(\d{2})?$/, name: "Wine fridge", width: 24 },
];

/**
 * Cabinets written in words, rewritten to the code they mean before reading:
 * "PANTRY 24" -> TP24, "OVEN TOWER 33" -> OV33, "SINK BASE 36" -> SB36.
 * Only when a size follows. Appliances ("WALL OVEN 30") are read before this.
 */
const WORDS: Array<[RegExp, string]> = [
  [/^(?:TALL\s+)?PANTRY(?:\s+(?:CAB|CABINET|TALL|UNIT))?\s*-?\s*(?=\d)/, "TP"],
  [/^DOUBLE\s+OVEN\s+(?:TOWER|CAB|CABINET|TALL|UNIT)\s*-?\s*(?=\d)/, "OVD"],
  [/^OVEN\s+(?:TOWER|CAB|CABINET|TALL|UNIT)\s*-?\s*(?=\d)/, "OV"],
  [/^(?:UTILITY|BROOM|LINEN)(?:\s+(?:CAB|CABINET|TALL|UNIT))?\s*-?\s*(?=\d)/, "U"],
  [/^TALL(?:\s+(?:CAB|CABINET|UNIT))?\s*-?\s*(?=\d)/, "TC"],
  [/^(?:FARM(?:HOUSE)?|APRON)(?:\s+FRONT)?\s+SINK(?:\s+(?:BASE|CAB|CABINET))?\s*-?\s*(?=\d)/, "FSB"],
  [/^SINK\s+(?:BASE|CAB|CABINET)\s*-?\s*(?=\d)/, "SB"],
  [/^DRAWER\s+(?:BASE|CAB|CABINET)\s*-?\s*(?=\d)/, "DB"],
  [/^(?:LAZY\s+)?SUSAN(?:\s+(?:BASE|CAB|CABINET))?\s*-?\s*(?=\d)/, "LS"],
  [/^BASE(?:\s+(?:CAB|CABINET|UNIT))?\s*-?\s*(?=\d)/, "B"],
  [/^(?:WALL|UPPER)(?:\s+(?:CAB|CABINET|UNIT))?\s*-?\s*(?=\d)/, "W"],
];

function fromWords(s: string): string {
  for (const [re, code] of WORDS) {
    const m = s.match(re);
    if (m) return code + s.slice(m[0].length);
  }
  return s;
}

/**
 * Codes we do not know, read by their first letter when a size follows (BKS30, WXR3036, PNTRY24):
 * base, wall, tall or vanity, with low confidence. Short words that are not cabinets stay unread.
 */
const GUESS: Record<string, { kind: Kind; name: string; dims: Family["dims"] }> = {
  B: { kind: "base", name: "Base cabinet", dims: "w" },
  W: { kind: "wall", name: "Wall cabinet", dims: "wh" },
  T: { kind: "tall", name: "Tall cabinet", dims: "tall" },
  U: { kind: "tall", name: "Tall cabinet", dims: "tall" },
  P: { kind: "tall", name: "Tall cabinet", dims: "tall" },
  V: { kind: "vanity", name: "Vanity", dims: "w" },
};
const NOT_A_CABINET = /^(?:PNL|PANEL|PL|PLAM|POST|PIL|PULL|PUSH|TOP|TOE|TV|TRIM|TILE|VENT|VAL|BEAM|BENCH|BKT|BRKT|BRACE|BAR|WIN|WINDOW|WAL|WALK|WASH|WD|TUB|TOIL)/;
/** How sure we are about a code read only by its first letter. */
export const GUESSED_CODE_CONFIDENCE = 0.4;

function clean(raw: string): string {
  return String(raw || "")
    .toUpperCase()
    .replace(/[“”″ʺ„]/g, '"')
    .replace(/[‘’′]/g, "'")
    .replace(/[‐-―]/g, "-")
    .replace(/×/g, "X")
    .replace(/\s+/g, " ")
    .trim();
}

function round3(v: number) {
  return Math.round(v * 1000) / 1000;
}

/** Read a length like "3", "3.5", "3-1/2", "3 1/2", "7/8" from the start of s. */
function readLength(s: string): { value: number; rest: string } | null {
  let m = s.match(/^(\d+)[\s-](\d+)\/(\d+)/);
  if (m && Number(m[3]) > 0 && Number(m[2]) < Number(m[3])) {
    return { value: Number(m[1]) + Number(m[2]) / Number(m[3]), rest: s.slice(m[0].length) };
  }
  m = s.match(/^(\d+)\/(\d+)/);
  if (m) {
    const den = Number(m[2]);
    // A real fraction (1/4, 7/8, 3/16). Anything else is "width / height" (F1/42).
    if ([2, 4, 8, 16, 32, 64].includes(den) && Number(m[1]) < den) return { value: Number(m[1]) / den, rest: s.slice(m[0].length) };
    return { value: Number(m[1]), rest: s.slice(m[1].length) };
  }
  m = s.match(/^\d+(?:\.\d+)?/);
  if (m) return { value: Number(m[0]), rest: s.slice(m[0].length) };
  return null;
}

/** Inches in plain words: 3.5 -> "3 1/2", 94.8 -> "94.8", 30 -> "30". */
export function inchWords(v: number): string {
  if (!isFinite(v)) return "";
  const whole = Math.floor(v + 1e-9);
  const frac = v - whole;
  if (frac < 1e-6) return String(whole);
  for (const den of [2, 4, 8, 16]) {
    const num = Math.round(frac * den);
    if (Math.abs(frac * den - num) < 1e-6 && num > 0 && num < den) {
      let n = num;
      let d = den;
      while (n % 2 === 0 && d % 2 === 0) {
        n /= 2;
        d /= 2;
      }
      return whole ? `${whole} ${n}/${d}` : `${n}/${d}`;
    }
  }
  return String(Math.round(v * 10) / 10);
}

/** Pull a quantity off the code: "2 B24", "(2) B24", "2X B24", "B24 X2", "B24 (2)", "B24 QTY 2". */
function takeQty(s: string): { s: string; qty: number } {
  let qty = 1;
  let out = s;
  const lead = out.match(/^\(?(\d{1,2})\)?\s*(?:X|PCS?|EA)?\s*[-@]?\s+(?=[A-Z])/);
  if (lead) {
    qty = Number(lead[1]);
    out = out.slice(lead[0].length);
  }
  const tail = out.match(/\s*(?:\(\s*(\d{1,2})\s*\)|\s[X]\s*(\d{1,2})|\sQTY\.?\s*(\d{1,2}))$/);
  // "W33 X 36" is a size: a count after X is 12 or less
  if (tail && !(tail[2] && Number(tail[2]) > 12)) {
    qty = Number(tail[1] || tail[2] || tail[3]);
    out = out.slice(0, out.length - tail[0].length);
  }
  return { s: out.trim(), qty: Math.max(1, qty || 1) };
}

interface NumberPart {
  digits: string;
  dec: string;
  tail: string;
  /** Sizes written with X between them: W33X36, TP24X24X96, B24 X 34.5. */
  parts?: number[];
}

/** Split the number part after a prefix: digits (with an optional decimal) and what follows. */
function numberPart(rest: string): NumberPart | null {
  const x = rest.match(/^\s*-?\s*(\d+(?:\.\d+)?)\s*X\s*(\d+(?:\.\d+)?)(?:\s*X\s*(\d+(?:\.\d+)?))?(.*)$/);
  if (x) {
    const parts = [x[1], x[2], x[3]].filter((v) => v !== undefined).map(Number);
    const [whole, dec = ""] = x[1].split(".");
    return { digits: whole, dec: dec ? `.${dec}` : "", tail: x[4] || "", parts };
  }
  const m = rest.match(/^\s*-?\s*(\d+)(\.\d+)?(.*)$/);
  if (!m) return null;
  return { digits: m[1], dec: m[2] || "", tail: m[3] || "" };
}

/** Width, height, depth from sizes written with X, read the way the family writes them. */
function xDims(dims: Family["dims"], parts: number[]): { width: number; height?: number; depth?: number } {
  const [width, a, b] = parts;
  if (dims === "wh") return { width, height: a, depth: b };
  if (dims === "panel") return { width, height: a };
  if (dims === "tall") {
    if (b === undefined) return a >= 48 ? { width, height: a } : { width, depth: a };
    // the height is the big number; the other is the depth
    return b >= a ? { width, depth: a, height: b } : { width, height: a, depth: b };
  }
  return { width };
}

function pair(d: string, i: number) {
  return Number(d.slice(i, i + 2));
}

/** Width, height, depth for a wall style code: W30, W3018, W301718 (w h d), W930. */
function wallDims(n: { digits: string; dec: string }): { width: number; height?: number; depth?: number } | null {
  const d = n.digits;
  const dec = n.dec ? Number(n.dec) : 0;
  switch (d.length) {
    case 1:
    case 2:
      return { width: Number(d) + dec };
    case 3:
      return { width: Number(d[0]), height: Number(d.slice(1)) + dec };
    case 4:
      return { width: pair(d, 0), height: pair(d, 2) + dec };
    case 5:
      return { width: pair(d, 0), height: pair(d, 2) };
    default: {
      const depth = pair(d, 4) + dec;
      return { width: pair(d, 0), height: pair(d, 2), depth: depth >= 6 ? depth : undefined };
    }
  }
}

/** Width, height, depth for a tall code: TP302494.8 (w d h), TP2496 (w h), OV30 (w), UC189024 (w h d). */
function tallDims(n: { digits: string; dec: string }): { width: number; height?: number; depth?: number } | null {
  const d = n.digits;
  const dec = n.dec ? Number(n.dec) : 0;
  if (d.length <= 2) return { width: Number(d) + dec };
  const width = pair(d, 0);
  const r = d.slice(2);
  if (r.length === 1) return { width };
  if (r.length === 2) {
    const v = Number(r) + dec;
    return v >= 48 ? { width, height: v } : { width, depth: v };
  }
  if (r.length === 3) {
    // "948" is most likely 94.8 with the dot lost
    const v = Number(r) / 10;
    return v >= 48 && v <= 120 ? { width, height: v } : { width, height: pair(r, 0) };
  }
  const a = pair(r, 0);
  const b = Number(r.slice(2, 4)) + (r.length === 4 ? dec : 0);
  // The height is the big number (60 and up); the other is the depth.
  if (b >= 60 || (a < 60 && b >= a)) return { width, depth: a, height: b };
  return { width, height: a, depth: b };
}

function panelDims(n: { digits: string; dec: string }): { width: number; height?: number } {
  const d = n.digits;
  const dec = n.dec ? Number(n.dec) : 0;
  if (d.length <= 2) return { width: Number(d) + dec };
  if (d.length === 3) return { width: Number(d[0]), height: Number(d.slice(1)) + dec };
  return { width: pair(d, 0), height: Number(d.slice(2)) + dec };
}

function fillerCode(s: string): CabinetCode | null {
  const m = s.match(/^(OWF|UF|BF|WF|TF|VF|FILLER|F)(?=[\s."\d])/);
  if (!m) return null;
  const prefix = m[1];
  let rest = s.slice(prefix.length).replace(/^[\s."]+/, "");
  // Pure digits with no separator: "WF330" = 3 wide, 30 high; "F324" = 3 wide, 24 high.
  const digitsOnly = rest.match(/^(\d+)$/);
  let width: number;
  let height: number | undefined;
  if (digitsOnly && digitsOnly[1].length >= 3) {
    width = Number(digitsOnly[1][0]);
    height = Number(digitsOnly[1].slice(1));
  } else {
    const w = readLength(rest);
    if (!w) return null;
    width = w.value;
    rest = w.rest.replace(/^["'\s/X-]+/, "");
    const h = rest.match(/^\d+(?:\.\d+)?/);
    if (h) height = Number(h[0]);
  }
  if (!(width > 0) || width > 24) return null;
  if (height !== undefined && !(height > 0 && height <= 144)) height = undefined;
  if (prefix === "TF" && height === undefined) height = 96;
  return {
    code: s,
    kind: "filler",
    width: round3(width),
    height,
    qty: 1,
    label: `Filler strip, ${inchWords(width)} in`,
  };
}

/** FV: a filler when narrow (FV3), a valance when wide (FV30). */
function fvCode(s: string): CabinetCode | null {
  const m = s.match(/^FV(?=[\s."\d-])/);
  if (!m) return null;
  const rest = s.slice(2).replace(/^[\s."-]+/, "");
  const w = readLength(rest);
  if (!w || !(w.value > 0)) return null;
  if (w.value <= 6 || /^\d{3,}$/.test(rest)) {
    const f = fillerCode(`F${rest}`);
    return f ? { ...f, code: s } : null;
  }
  if (w.value > 144) return null;
  return { code: s, kind: "other", width: round3(w.value), qty: 1, label: `Valance, ${inchWords(w.value)} in` };
}

/** A run length in plain words: "8 ft" (half feet) from 24 in up, else inches. */
function runWords(inches: number): string {
  if (inches >= 24) {
    const half = Math.round((inches / 12) * 2) / 2;
    return `${half % 1 ? half.toFixed(1) : half.toFixed(0)} ft`;
  }
  return `${inchWords(inches)} in`;
}

function sizeWords(width: number, height?: number, depth?: number, withHeight = true): string {
  const parts = [`${inchWords(width)} in`];
  if (withHeight && height) parts[0] += " wide";
  if (withHeight && height) parts.push(`${inchWords(height)} in high`);
  if (withHeight && depth) parts.push(`${inchWords(depth)} in deep`);
  return parts.join(", ");
}

/**
 * Read one cabinet code. Returns null when the code is not a cabinet, filler,
 * panel or appliance we know.
 */
export function parseCabinetCode(raw: string): CabinetCode | null {
  const cleaned = clean(raw);
  if (!cleaned) return null;
  const { s, qty } = takeQty(cleaned);
  if (!s) return null;

  // Appliances first ("Oven 30" must not read as an oven tower, "DW" as a dishwasher panel).
  for (const a of APPLIANCES) {
    const m = s.match(a.re);
    if (m) {
      const width = m[1] ? Number(m[1]) : a.width;
      return { code: s, kind: "appliance", width, qty, label: `${a.name}, ${inchWords(width)} in` };
    }
  }

  const w = fromWords(s);
  const fv = fvCode(w);
  if (fv) return { ...fv, code: s, qty };

  const filler = fillerCode(w);
  if (filler) return { ...filler, code: s, qty };

  for (const o of OTHER) {
    const m = w.match(o.re);
    if (m) {
      let width = m[1] ? Number(m[1]) : 0;
      if (o.linear) {
        // CRN96 = 96 in; CRN 8' / CRN8FT / CRN 8 = 8 ft
        if (m[2] || (width > 0 && width < 24)) width *= 12;
        return { code: s, kind: "other", width: round3(width), qty, label: width ? `${o.name}, ${runWords(width)}` : o.name };
      }
      return { code: s, kind: "other", width, qty, label: width ? `${o.name}, ${inchWords(width)} in` : o.name };
    }
  }

  // "3DB30": a three drawer base written with the drawer count first.
  const s2 = w.replace(/^\dDB/, "DB").replace(/^(\d)D-?B(?=\d)/, "DB");

  for (const f of FAMILIES) {
    const prefix = f.prefixes.find((p) => s2.startsWith(p) && /^\s*-?\s*\d/.test(s2.slice(p.length)));
    if (!prefix) continue;
    const n = numberPart(s2.slice(prefix.length));
    if (!n) continue;
    let width: number;
    let height: number | undefined;
    let depth: number | undefined;
    if (n.parts && n.parts.length >= 2) {
      ({ width, height, depth } = xDims(f.dims, n.parts));
    } else if (f.dims === "wh") {
      const d = wallDims(n);
      if (!d) continue;
      ({ width, height, depth } = d);
    } else if (f.dims === "tall") {
      const d = tallDims(n);
      if (!d) continue;
      ({ width, height, depth } = d);
    } else if (f.dims === "panel") {
      const d = panelDims(n);
      ({ width, height } = d);
      if (prefix === "REP" && n.digits.length === 2) {
        height = width;
        width = 24;
      }
    } else {
      // width only: B24, DB30, LS36/42 (the "/42" is the other leg of the corner), V30F
      width = Number(n.digits.length > 2 ? n.digits.slice(0, 2) : n.digits) + (n.digits.length <= 2 && n.dec ? Number(n.dec) : 0);
    }
    if (!(width >= (f.kind === "panel" ? 0.25 : 6) && width <= 72)) continue;

    let kind: Kind = f.kind;
    let name = f.name;
    // A "wall" code taller than 60 in is really a tall unit (W2484).
    if (kind === "wall" && height && height >= 60) {
      kind = "tall";
      name = "Tall cabinet";
    }
    if (kind === "wall" && height !== undefined && !(height >= 6)) continue;
    if (kind === "vanity" && /F\b|FLOAT/.test(n.tail)) name = `Floating ${name.toLowerCase()}`;
    if (prefix === "OVD") name = "Double oven tower";
    if (prefix === "PC" || prefix === "PT") name = "Pantry";
    if (kind === "wall" && depth && depth >= 18 && f.name === "Wall cabinet") name = "Deep wall cabinet";

    const showDims = kind === "wall" || kind === "tall" || kind === "panel";
    return {
      code: s,
      kind,
      width: round3(width),
      ...(height !== undefined ? { height: round3(height) } : {}),
      ...(depth !== undefined ? { depth: round3(depth) } : {}),
      qty,
      label: `${name}, ${sizeWords(width, height, depth, showDims)}`,
    };
  }
  return guessByLetter(s, s2, qty);
}

/** The last try: an unknown code read by its first letter (see GUESS), or null. */
function guessByLetter(code: string, s: string, qty: number): CabinetCode | null {
  if (NOT_A_CABINET.test(s)) return null;
  const m = s.match(/^([BWTUPV])[A-Z]{0,4}(?=\s*-?\s*\d)/);
  if (!m) return null;
  const g = GUESS[m[1]];
  const n = numberPart(s.slice(m[0].length));
  if (!g || !n) return null;
  let width: number;
  let height: number | undefined;
  let depth: number | undefined;
  if (n.parts && n.parts.length >= 2) ({ width, height, depth } = xDims(g.dims, n.parts));
  else if (g.dims === "wh") {
    const d = wallDims(n);
    if (!d) return null;
    ({ width, height, depth } = d);
  } else if (g.dims === "tall") {
    const d = tallDims(n);
    if (!d) return null;
    ({ width, height, depth } = d);
  } else width = Number(n.digits.length > 2 ? n.digits.slice(0, 2) : n.digits) + (n.digits.length <= 2 && n.dec ? Number(n.dec) : 0);
  if (!(width >= 6 && width <= 72)) return null;
  let kind = g.kind;
  let name = g.name;
  if (kind === "wall" && height !== undefined && !(height >= 6)) return null;
  if (kind === "wall" && height && height >= 60) {
    kind = "tall";
    name = "Tall cabinet";
  }
  const showDims = kind === "wall" || kind === "tall";
  return {
    code,
    kind,
    width: round3(width),
    ...(height !== undefined ? { height: round3(height) } : {}),
    ...(depth !== undefined ? { depth: round3(depth) } : {}),
    qty,
    label: `${name}, ${sizeWords(width, height, depth, showDims)}`,
    confidence: GUESSED_CODE_CONFIDENCE,
  };
}

/** The family behind a code (for hardware counts). */
function familyOf(code: string): Family | undefined {
  const s = fromWords(clean(code)).replace(/^\dDB/, "DB");
  return FAMILIES.find((f) => f.prefixes.some((p) => s.startsWith(p) && /^\s*-?\s*\d/.test(s.slice(p.length))));
}

/** A corner base with fittings inside (lazy susan LS36, BLS36, blind corner BBC42, BC36, easy reach). Priced with a corner premium. */
export function isCornerBase(c: CabinetCode): boolean {
  return c.kind === "base" && familyOf(c.code)?.fronts === "corner";
}

/** A base cabinet that holds a sink (SB36, CSB36): one sink cutout in the stone. */
export function isSinkBase(c: CabinetCode): boolean {
  return c.kind === "base" && familyOf(c.code)?.fronts === "sink";
}

/**
 * Doors and drawers on a coded cabinet, for handles and pulls.
 * Doors: 2 when 24 in or wider, else 1. Drawer bases: 3 drawers. Trays and
 * pull-outs: 1 pull. Base cabinets: doors plus a top drawer. Tall units: doors
 * stacked twice. Fillers, panels, appliances and moldings: none.
 */
export function codeFronts(c: CabinetCode): { doors: number; drawers: number } {
  if (c.kind === "filler" || c.kind === "panel" || c.kind === "appliance" || c.kind === "other") return { doors: 0, drawers: 0 };
  const w = c.width || 0;
  const doors = w >= 24 ? 2 : 1;
  const f = familyOf(c.code);
  const style = f ? f.fronts : c.kind === "tall" ? "tall" : c.kind === "wall" ? "doors" : "base";
  switch (style) {
    case "drawers":
      return { doors: 0, drawers: 3 };
    case "tray":
      return { doors: 0, drawers: 1 };
    case "sink":
      return { doors, drawers: 0 };
    case "corner":
      return { doors: 1, drawers: 1 };
    case "doors":
      return { doors, drawers: 0 };
    case "tall":
      return { doors: doors * ((c.height ?? 90) > 60 ? 2 : 1), drawers: 0 };
    case "none":
      return { doors: 0, drawers: 0 };
    default:
      return { doors, drawers: 1 };
  }
}
