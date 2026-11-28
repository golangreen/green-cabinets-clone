// Price my plans drawings: the small SVG toolkit shared by the plan and the elevations.
// Everything here works in output pixels. Text is measured with a Helvetica width
// table so labels can be placed without a DOM (tests, Deno, workers).

export type Theme = "light" | "dark";

export interface Palette {
  bg: string;
  ink: string;
  ink2: string;
  faint: string;
  fill: string;
  counter: string;
  wall: string;
  hatch: string;
  accent: string;
  accentInk: string;
  onAccent: string;
  splash: string;
  appliance: string;
  toe: string;
}

export const PALETTES: Record<Theme, Palette> = {
  light: {
    bg: "#FFFFFF",
    ink: "#2B2926",
    ink2: "#6B665E",
    faint: "#B9B3A8",
    fill: "#F8F6F2",
    counter: "#EFEBE4",
    wall: "#E3DED5",
    hatch: "#9C968B",
    accent: "#C6A15B",
    accentInk: "#8A672A",
    onAccent: "#141311",
    splash: "#F6F3EE",
    appliance: "#FCFBF9",
    toe: "#E6E1D8",
  },
  dark: {
    bg: "#141311",
    ink: "#ECE6DB",
    ink2: "#A8A196",
    faint: "#504B44",
    fill: "#1B1916",
    counter: "#26231F",
    wall: "#2A2723",
    hatch: "#6E685F",
    accent: "#C6A15B",
    accentInk: "#D9B878",
    onAccent: "#141311",
    splash: "#191714",
    appliance: "#1D1B18",
    toe: "#0E0D0C",
  },
};

export const FONT = "'Helvetica Neue', Helvetica, Arial, sans-serif";

/**
 * Output width a drawing is designed to print at: the full text width of a
 * letter page (7.5 in = 540 pt, 720 CSS px). PRINT_WIDTH px of drawing = 540 pt.
 */
export const PRINT_PT = 540;
/** Smallest text on any drawing, px at a width up to FONT_REF. */
export const MIN_FONT = 9;
/** Widths above this grow every text with the drawing, so it never prints under 7 pt at letter width. */
export const FONT_REF = 690;

/**
 * Font scale for an output width. Up to FONT_REF px the text keeps its base size
 * (so a 390 px phone drawing still has 9 px labels); wider drawings grow the text
 * in proportion, so any drawing printed across a letter page keeps every text at
 * 7 pt or more (9 px x 540 pt / 690 px = 7.04 pt).
 */
export function fontScale(width: number): number {
  return Math.max(1, width / FONT_REF);
}

/** Size in points of `px` drawing pixels when a `width` px drawing is printed across a letter page. */
export function printedPt(px: number, width: number): number {
  return (px * PRINT_PT) / Math.max(1, width);
}

// Helvetica advance widths, 1/1000 em.
const W: Record<string, number> = {
  " ": 278, "!": 278, '"': 355, "'": 191, "(": 333, ")": 333, ",": 278, "-": 333, ".": 278, "/": 278, ":": 278, ";": 278,
  "0": 556, "1": 556, "2": 556, "3": 556, "4": 556, "5": 556, "6": 556, "7": 556, "8": 556, "9": 556,
  A: 667, B: 667, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722, I: 278, J: 500, K: 667, L: 556, M: 833,
  N: 722, O: 778, P: 667, Q: 778, R: 722, S: 667, T: 611, U: 722, V: 667, W: 944, X: 667, Y: 667, Z: 611,
  a: 556, b: 556, c: 500, d: 556, e: 556, f: 278, g: 556, h: 556, i: 222, j: 222, k: 500, l: 222, m: 833,
  n: 556, o: 556, p: 556, q: 556, r: 333, s: 500, t: 278, u: 556, v: 500, w: 722, x: 500, y: 500, z: 500,
};

/** Estimated width of a string in px (a little generous so real fonts never overflow). */
export function textWidth(s: string, size: number, bold = false, letterSpacing = 0): number {
  let u = 0;
  for (const ch of s) u += W[ch] ?? 600;
  return (u / 1000) * size * (bold ? 1.08 : 1.03) + letterSpacing * Math.max(0, [...s].length - 1);
}

export function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Round for compact SVG. */
export function n(v: number): string {
  const r = Math.round(v * 100) / 100;
  return String(Object.is(r, -0) ? 0 : r);
}

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface TextBox extends Box {
  text: string;
  size: number;
}

export function boxesOverlap(a: Box, b: Box, pad = 0): boolean {
  return a.x0 < b.x1 + pad && b.x0 < a.x1 + pad && a.y0 < b.y1 + pad && b.y0 < a.y1 + pad;
}

export interface TextSpec {
  x: number;
  y: number;
  text: string;
  size: number;
  fill: string;
  bold?: boolean;
  italic?: boolean;
  /** Horizontal anchor relative to the (unrotated) text. */
  anchor?: "start" | "middle" | "end";
  /** 0 or -90 (reads bottom to top). */
  rotate?: 0 | -90;
  /** Background-colored outline so lines behind the text never cut through it. */
  halo?: string;
  letterSpacing?: number;
}

/** The box a text will take (x, y is the anchor point on the vertical middle of the text). */
export function textBox(t: TextSpec): TextBox {
  const w = textWidth(t.text, t.size, t.bold, t.letterSpacing || 0);
  const h = t.size * 1.05;
  const a = t.anchor || "middle";
  const along0 = a === "start" ? 0 : a === "end" ? -w : -w / 2;
  if (t.rotate === -90) {
    // text runs up the page: along axis is -y
    return { x0: t.x - h / 2, x1: t.x + h / 2, y0: t.y - (along0 + w), y1: t.y - along0, text: t.text, size: t.size };
  }
  return { x0: t.x + along0, x1: t.x + along0 + w, y0: t.y - h / 2, y1: t.y + h / 2, text: t.text, size: t.size };
}

/** Collects SVG parts, tracks the drawing's extent and every text box (for overlap checks). */
export class Sheet {
  parts: string[] = [];
  texts: TextBox[] = [];
  /** Things labels must not cover (tags, symbols). */
  blocks: Box[] = [];
  x0 = Infinity;
  y0 = Infinity;
  x1 = -Infinity;
  y1 = -Infinity;

  extend(x0: number, y0: number, x1: number, y1: number) {
    this.x0 = Math.min(this.x0, x0, x1);
    this.y0 = Math.min(this.y0, y0, y1);
    this.x1 = Math.max(this.x1, x0, x1);
    this.y1 = Math.max(this.y1, y0, y1);
  }

  extendPts(pts: Array<[number, number]>) {
    for (const [x, y] of pts) this.extend(x, y, x, y);
  }

  push(svg: string) {
    this.parts.push(svg);
  }

  /** True when a box is free of every placed text (and block, unless told otherwise). */
  free(b: Box, pad = 1.5, blocks = true): boolean {
    for (const t of this.texts) if (boxesOverlap(b, t, pad)) return false;
    if (blocks) for (const t of this.blocks) if (boxesOverlap(b, t, pad)) return false;
    return true;
  }

  /** A small rounded backing behind a block of text, so seams, pulls and dashed lines never run through a label. */
  backing(b: Box, fill: string, pad = 2) {
    const x0 = b.x0 - pad;
    const y0 = b.y0 - pad * 0.6;
    const w = b.x1 - b.x0 + pad * 2;
    const h = b.y1 - b.y0 + pad * 1.2;
    this.parts.push(`<rect x="${n(x0)}" y="${n(y0)}" width="${n(w)}" height="${n(h)}" rx="${n(Math.min(3, h / 3))}" fill="${fill}" fill-opacity="0.94"/>`);
    this.blocks.push({ x0, y0, x1: x0 + w, y1: y0 + h });
  }

  text(t: TextSpec): TextBox {
    const b = textBox(t);
    this.texts.push(b);
    this.extend(b.x0, b.y0, b.x1, b.y1);
    const anchor = t.anchor || "middle";
    // Baseline sits 0.35 em below the visual middle for Helvetica caps and digits.
    const attrs = [
      `x="${n(t.x)}"`,
      `y="${n(t.y + t.size * 0.35)}"`,
      `font-size="${n(t.size)}"`,
      `fill="${t.fill}"`,
      anchor !== "start" ? `text-anchor="${anchor}"` : "",
      t.bold ? `font-weight="700"` : "",
      t.italic ? `font-style="italic"` : "",
      t.letterSpacing ? `letter-spacing="${n(t.letterSpacing)}"` : "",
      t.rotate === -90 ? `transform="rotate(-90 ${n(t.x)} ${n(t.y)})"` : "",
      t.halo ? `stroke="${t.halo}" stroke-width="${n(Math.max(2.5, t.size * 0.32))}" stroke-linejoin="round" paint-order="stroke"` : "",
    ]
      .filter(Boolean)
      .join(" ");
    this.parts.push(`<text ${attrs}>${esc(t.text)}</text>`);
    return b;
  }

  /** Tries each candidate text in order, draws the first that is free; returns it or null. */
  tryText(cands: TextSpec[], pad = 1.5, inside?: (b: Box) => boolean): TextBox | null {
    for (const c of cands) {
      const b = textBox(c);
      if (inside && !inside(b)) continue;
      if (this.free(b, pad)) return this.text(c);
    }
    return null;
  }
}

export interface Pt {
  x: number;
  y: number;
}

export function line(x1: number, y1: number, x2: number, y2: number, stroke: string, width: number, extra = ""): string {
  return `<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" stroke="${stroke}" stroke-width="${n(width)}"${extra ? " " + extra : ""}/>`;
}

export function rect(x: number, y: number, w: number, h: number, attrs: string): string {
  const x0 = Math.min(x, x + w);
  const y0 = Math.min(y, y + h);
  return `<rect x="${n(x0)}" y="${n(y0)}" width="${n(Math.abs(w))}" height="${n(Math.abs(h))}" ${attrs}/>`;
}

export function poly(pts: Array<[number, number]>, attrs: string): string {
  return `<polygon points="${pts.map(([x, y]) => `${n(x)},${n(y)}`).join(" ")}" ${attrs}/>`;
}

// ---------------------------------------------------------------- dimensions

/**
 * A straight dimension frame in px: `o` is where s = 0 sits on the object's edge, `d` the unit
 * direction along the measured line, `nv` the unit normal pointing away from the object.
 */
export interface Frame {
  o: [number, number];
  d: [number, number];
  nv: [number, number];
}

export function fp(f: Frame, s: number, off: number): [number, number] {
  return [f.o[0] + f.d[0] * s + f.nv[0] * off, f.o[1] + f.d[1] * s + f.nv[1] * off];
}

export interface DimStyle {
  pal: Palette;
  size: number;
  /** Line weight of dimension lines. */
  lw: number;
  halo: string;
}

export interface Seg {
  /** Start and end along the frame, px. */
  a: number;
  b: number;
  text: string;
}

/** Text orientation for a frame direction: horizontal frames read normally, vertical ones bottom to top. */
function frameRotation(f: Frame): 0 | -90 {
  return Math.abs(f.d[0]) >= Math.abs(f.d[1]) ? 0 : -90;
}

/**
 * Draws a chain of dimensions on one line at `off` px from the object edge (extension lines
 * start at `edge` px). Text that does not fit between its ticks slides outside the ticks or
 * moves to a second row with a short leader, never on top of another text.
 * Returns the outermost offset used, so the next tier can sit beyond it.
 */
export function chainDim(sheet: Sheet, f: Frame, segs: Seg[], edge: number, off: number, st: DimStyle, opts: { extFrom?: number[] } = {}): number {
  const clean = segs.filter((s) => s.b - s.a > 0.01).sort((p, q) => p.a - q.a);
  if (!clean.length) return off;
  const { pal, size, lw } = st;
  const rot = frameRotation(f);
  const lo = clean[0].a;
  const hi = clean[clean.length - 1].b;
  const marks = [...new Set(clean.flatMap((s) => [s.a, s.b]).map((v) => Math.round(v * 100) / 100))].sort((p, q) => p - q);
  const out: string[] = [];
  const [l0x, l0y] = fp(f, lo, off);
  const [l1x, l1y] = fp(f, hi, off);
  out.push(line(l0x, l0y, l1x, l1y, pal.ink2, lw));
  for (const m of marks) {
    const [ax, ay] = fp(f, m, opts.extFrom ? edge : edge);
    const [bx, by] = fp(f, m, off + 4);
    out.push(line(ax, ay, bx, by, pal.faint, lw));
    const [cx, cy] = fp(f, m, off);
    const t = 3.2;
    const dx = (f.d[0] + f.nv[0]) * t * 0.7071;
    const dy = (f.d[1] + f.nv[1]) * t * 0.7071;
    out.push(line(cx - dx, cy - dy, cx + dx, cy + dy, pal.ink, lw * 1.6));
  }
  sheet.push(`<g>${out.join("")}</g>`);
  sheet.extendPts([fp(f, lo, edge), fp(f, hi, off + 4)]);

  const rowH = size * 1.05 + 3;
  const rowOff = (r: number) => off + 3 + size * 0.55 + r * rowH;
  const widths = clean.map((s) => textWidth(s.text, size));
  const rows: Array<Array<[number, number]>> = [[], [], []];
  const taken = (r: number, c: number, w: number) => rows[r].some(([p, q]) => c - w / 2 - 3 < q && p < c + w / 2 + 3);
  let maxRow = 0;
  const placeAt = (i: number, r: number, c: number, leader: "none" | "along" | "up") => {
    const w = widths[i];
    const [x, y] = fp(f, c, rowOff(r));
    const spec: TextSpec = { x, y, text: clean[i].text, size, fill: pal.ink2, rotate: rot, halo: st.halo };
    const b = textBox(spec);
    if (!sheet.free(b, 1)) return false;
    if (taken(r, c, w)) return false;
    rows[r].push([c - w / 2, c + w / 2]);
    sheet.text(spec);
    maxRow = Math.max(maxRow, r);
    const mid = (clean[i].a + clean[i].b) / 2;
    if (leader === "along") {
      // extend the dimension line out to the text
      const end = c > mid ? c - w / 2 - 1 : c + w / 2 + 1;
      const [p0x, p0y] = fp(f, c > mid ? clean[i].b : clean[i].a, off);
      const [p1x, p1y] = fp(f, end, off);
      sheet.push(line(p0x, p0y, p1x, p1y, pal.ink2, lw));
    } else if (leader === "up") {
      const [p0x, p0y] = fp(f, mid, off + 1);
      const [p1x, p1y] = fp(f, c, rowOff(r) - size * 0.55);
      sheet.push(line(p0x, p0y, p1x, p1y, pal.faint, lw));
    }
    return true;
  };
  const fits = clean.map((s, i) => widths[i] + 6 <= s.b - s.a);
  // 1. texts that fit between their ticks
  clean.forEach((s, i) => {
    if (fits[i]) placeAt(i, 0, (s.a + s.b) / 2, "none");
  });
  // 2. the rest: centered if neighbors allow, then just outside the ticks, then a second row
  clean.forEach((s, i) => {
    if (fits[i]) return;
    const w = widths[i];
    const mid = (s.a + s.b) / 2;
    if (placeAt(i, 0, mid, "none")) return;
    if (placeAt(i, 0, s.b + 3 + w / 2, "along")) return;
    if (placeAt(i, 0, s.a - 3 - w / 2, "along")) return;
    for (const r of [1, 2]) {
      if (placeAt(i, r, mid, "up")) return;
      if (placeAt(i, r, mid + w / 2 + 2, "up")) return;
      if (placeAt(i, r, mid - w / 2 - 2, "up")) return;
    }
  });
  return rowOff(maxRow) + size * 0.55;
}

/** A single overall dimension (one segment) at `off`. */
export function overallDim(sheet: Sheet, f: Frame, a: number, b: number, text: string, edge: number, off: number, st: DimStyle): number {
  return chainDim(sheet, f, [{ a, b, text }], edge, off, st);
}

/** Wraps words into lines no wider than `max` px. */
export function wrapText(s: string, size: number, max: number): string[] {
  const words = s.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (cur && textWidth(next, size) > max) {
      lines.push(cur);
      cur = w;
    } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
}

let uid = 0;
/** Unique id prefix per drawing, so several inline SVGs on one page never share pattern ids. */
export function nextId(prefix: string): string {
  uid = (uid + 1) % 1e6;
  return `${prefix}${uid.toString(36)}`;
}

/** Wraps a finished sheet into an SVG string of exactly `width` px, adding padding around the drawing. */
export function wrapSvg(
  sheet: Sheet,
  width: number,
  pal: Palette,
  opts: { pad: number; title: string; defs?: string; minHeight?: number; cx?: number },
): { svg: string; height: number; dx: number; dy: number; scale: number } {
  const contentW = sheet.x1 - sheet.x0;
  const avail = width - 2 * opts.pad;
  let dx = opts.cx !== undefined ? width / 2 - opts.cx : (width - contentW) / 2 - sheet.x0;
  // never clip: content that would run past either edge is centered instead, and shrunk only if it is wider than the page
  if (sheet.x0 + dx < opts.pad - 0.5 || sheet.x1 + dx > width - opts.pad + 0.5) dx = (width - contentW) / 2 - sheet.x0;
  const scale = contentW > avail + 0.5 ? avail / contentW : 1;
  if (scale < 1) dx = opts.pad - sheet.x0 * scale;
  const dy = opts.pad - sheet.y0 * scale;
  const height = Math.max(opts.minHeight || 0, Math.ceil((sheet.y1 - sheet.y0) * scale + opts.pad * 2));
  const tf = scale < 1 ? `translate(${n(dx)} ${n(dy)}) scale(${n(Math.floor(scale * 10000) / 10000)})` : `translate(${n(dx)} ${n(dy)})`;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMin meet" font-family="${esc(FONT)}" role="img" aria-label="${esc(opts.title)}">` +
    `<title>${esc(opts.title)}</title>` +
    (opts.defs ? `<defs>${opts.defs}</defs>` : "") +
    `<rect width="${width}" height="${height}" fill="${pal.bg}"/>` +
    `<g transform="${tf}" stroke-linecap="butt">${sheet.parts.join("")}</g></svg>`;
  return { svg, height, dx, dy, scale };
}

/** The words for a layout whose sizes do not add up (the layout's failed "fit" check), else null. */
export function fitWarning(layout: { checks?: Array<{ id: string; ok: boolean; why?: string; text?: string }> }): string | null {
  const c = layout.checks?.find((x) => x.id === "fit" && !x.ok);
  if (!c) return null;
  return "Sizes do not fit: please check";
}

/**
 * A warning band across the top of a drawing (above its title): a soft brass panel with
 * a mark and one plain line, so a drawing whose sizes do not add up is never read as final.
 */
export function warnBand(sh: Sheet, text: string | null, left: number, width: number, pal: Palette, k: number) {
  if (!text) return;
  const size = 11.5 * k;
  const h = 26 * k;
  const y1 = sh.y0 - 10 * k;
  const y0 = y1 - h;
  const light = pal.bg.toUpperCase() === "#FFFFFF";
  const fill = light ? "#FBF3E1" : "#2B2417";
  sh.push(`<rect x="${n(left)}" y="${n(y0)}" width="${n(width)}" height="${n(h)}" rx="${n(4 * k)}" fill="${fill}" stroke="${pal.accent}" stroke-width="1.2"/>`);
  const r = 7.5 * k;
  const cx = left + 10 * k + r;
  const cy = y0 + h / 2;
  sh.push(`<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}" fill="${pal.accent}"/>`);
  sh.text({ x: cx, y: cy, text: "!", size: 11 * k, bold: true, fill: pal.onAccent });
  const lines = wrapText(text, size, width - (cx + r + 8 * k - left) - 8 * k);
  sh.text({ x: cx + r + 8 * k, y: cy, text: lines[0] || text, size, bold: true, fill: pal.accentInk, anchor: "start" });
  sh.extend(left, y0, left + width, y1);
}
