// Line drawings of a vanity as plain SVG text: a front view, and the drawer cuts with the pipe for the shop.
// No outside files, no scripts: the same text goes in the page, in an email picture and in a print.
import { LED_THICK, layoutCabinet, type CabinetLayout } from "./cabinet";
import { layoutVanity } from "./layout";
import { vanityParts } from "./parts";
import { inches } from "./price";
import { SCRIBE, VESSEL_H } from "./rules";
import { drainAnswer, drainOnUpright, lookText, pipeZone, shopBoxes, type ShopBox } from "./sheet";
import type { Rect, VanityDesign, VanityLayout } from "./types";

const W = 1000;
const INK = "#1F1D1A";
const SOFT = "#6E675D";
const THIN = "#8C8477";
const WOOD = "#F3EBDD";
const STONE = "#E4E2DE";
const BRASS = "#C6A15B";
const PAPER = "#FFFFFF";
const STRIP = "#D9B98A";
const PLY = "#DFC79C";
const FONT = "Arial, Helvetica, sans-serif";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const n1 = (v: number) => String(Math.round(v * 100) / 100);
const cut16 = (v: number) => inches(Math.floor(v * 16 + 1e-6) / 16);

/** Width of a line of Arial text, a hair on the wide side. */
export function textWidth(text: string, size: number, bold = false): number {
  let w = 0;
  for (const ch of text) w += /[iljI.,:;'|!]/.test(ch) ? 0.28 : /[ ft/()r-]/.test(ch) ? 0.34 : /[mwMW]/.test(ch) ? 0.9 : /[A-Z]/.test(ch) ? 0.72 : 0.56;
  return w * size * (bold ? 1.07 : 1);
}

type Anchor = "start" | "middle" | "end";
interface LineStyle {
  c?: string;
  w?: number;
  dash?: string;
}

class Sheet {
  private parts: string[] = [];
  line(x1: number, y1: number, x2: number, y2: number, s: LineStyle = {}) {
    this.parts.push(`<line x1="${n1(x1)}" y1="${n1(y1)}" x2="${n1(x2)}" y2="${n1(y2)}" stroke="${s.c ?? INK}" stroke-width="${s.w ?? 1.25}"${s.dash ? ` stroke-dasharray="${s.dash}"` : ""}/>`);
  }
  rect(x: number, y: number, w: number, h: number, fill: string, s: LineStyle = {}) {
    this.parts.push(`<rect x="${n1(x)}" y="${n1(y)}" width="${n1(Math.max(0, w))}" height="${n1(Math.max(0, h))}" fill="${fill}" stroke="${s.c ?? INK}" stroke-width="${s.w ?? 1.25}"${s.dash ? ` stroke-dasharray="${s.dash}"` : ""}/>`);
  }
  poly(pts: Array<[number, number]>, fill: string, s: LineStyle & { close?: boolean; cap?: "round" | "butt" } = {}) {
    const at = pts.map(([x, y]) => `${n1(x)},${n1(y)}`).join(" ");
    const tag = s.close === false ? "polyline" : "polygon";
    this.parts.push(`<${tag} points="${at}" fill="${fill}" stroke="${s.c ?? INK}" stroke-width="${s.w ?? 1.25}" stroke-linejoin="round" stroke-linecap="${s.cap ?? "round"}"${s.dash ? ` stroke-dasharray="${s.dash}"` : ""}/>`);
  }
  /** y is the middle of the letters. */
  text(x: number, y: number, t: string, o: { size?: number; anchor?: Anchor; bold?: boolean; c?: string } = {}) {
    const size = o.size ?? 15;
    this.parts.push(`<text x="${n1(x)}" y="${n1(y + size * 0.36)}" font-size="${size}" text-anchor="${o.anchor ?? "start"}"${o.bold ? ' font-weight="bold"' : ""} fill="${o.c ?? INK}">${esc(t)}</text>`);
  }
  out(height: number, label: string): string {
    const h = Math.ceil(height);
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${h}" width="${W}" height="${h}" role="img" font-family="${FONT}"><title>${esc(label)}</title><rect x="0" y="0" width="${W}" height="${h}" fill="${PAPER}"/>${this.parts.join("")}</svg>`;
  }
}

/** Labels beside a drawing, pushed apart so they never touch, in the same order as what they point at. */
function spread(ys: number[], gap: number, lo: number, hi: number): number[] {
  const order = ys.map((y, i) => [y, i] as const).sort((a, b) => a[0] - b[0]);
  const at = order.map(([y]) => Math.max(lo, y));
  for (let i = 1; i < at.length; i++) at[i] = Math.max(at[i], at[i - 1] + gap);
  for (let i = at.length - 1; i >= 0; i--) at[i] = Math.min(at[i], i === at.length - 1 ? hi : at[i + 1] - gap);
  const out: number[] = [];
  order.forEach(([, i], k) => (out[i] = at[k]));
  return out;
}

interface Flag {
  /** Height it points at, and where its line starts. */
  y: number;
  from: number;
  text: string;
  bold?: boolean;
}
/** Names and heights in the margin, each with a thin line to its place. `edge` is the side of the drawing. */
function flags(s: Sheet, list: Flag[], edge: number, side: "left" | "right", lo: number, hi: number, size = 15) {
  const k = side === "left" ? -1 : 1;
  const at = spread(list.map((f) => f.y), size + 8, lo, hi);
  list.forEach((f, i) => {
    s.line(f.from, f.y, edge + k * 12, f.y, { c: THIN, w: 0.9 });
    s.line(edge + k * 12, f.y, edge + k * 34, at[i], { c: THIN, w: 0.9 });
    s.text(edge + k * 40, at[i], f.text, { size, anchor: side === "left" ? "end" : "start", bold: f.bold });
  });
}

/** A dimension line across, with its number under it or over it. */
function across(s: Sheet, x0: number, x1: number, y: number, lines: string[], where: "under" | "over" = "under", size = 15) {
  s.line(x0, y, x1, y, { w: 1 });
  for (const x of [x0, x1]) s.line(x - 4, y + 4, x + 4, y - 4, { w: 1.5 });
  lines.forEach((t, i) => s.text((x0 + x1) / 2, where === "under" ? y + size * 0.95 + i * (size + 4) : y - size * 0.95, t, { size, anchor: "middle" }));
}

/** Does this text fit a space, with air around it? */
const fitsIn = (lines: string[], size: number, w: number, h: number) => lines.every((t) => textWidth(t, size) <= w - 10) && lines.length * (size + 4) + 4 <= h;

interface Spot {
  /** The free space inside the part, in pixels. */
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  name: string;
  size: string;
}

/** Write each size inside its part. When one does not fit, every part gets a letter and a list goes under the drawing. */
function labels(s: Sheet, spots: Spot[], keyY: number): number {
  const ways = (p: Spot) => [[`${p.size}`], p.size.split(" x ").map((t, i) => (i ? `x ${t}` : t))];
  const pick = spots.map((p) => ways(p).find((w) => fitsIn(w, 15, p.x1 - p.x0, p.y1 - p.y0)));
  const center = (p: Spot) => [(p.x0 + p.x1) / 2, (p.y0 + p.y1) / 2] as const;
  if (pick.every(Boolean)) {
    spots.forEach((p, i) => {
      const [cx, cy] = center(p);
      const w = pick[i]!;
      w.forEach((t, k) => s.text(cx, cy + (k - (w.length - 1) / 2) * 19, t, { anchor: "middle" }));
    });
    return keyY;
  }
  const kinds = [...new Set(spots.map((p) => `${p.name}|${p.size}`))];
  spots.forEach((p) => {
    const [cx, cy] = center(p);
    const size = Math.min(16, Math.max(11, p.y1 - p.y0 - 6));
    s.text(cx, cy, String.fromCharCode(65 + kinds.indexOf(`${p.name}|${p.size}`)), { anchor: "middle", bold: true, size: n(size) });
  });
  const colW = 430;
  const rows = Math.ceil(kinds.length / 2);
  kinds.forEach((k, i) => {
    const [name, size] = k.split("|");
    const count = spots.filter((p) => `${p.name}|${p.size}` === k).length;
    const x = 90 + Math.floor(i / rows) * colW;
    const y = keyY + 12 + (i % rows) * 25;
    s.text(x, y, String.fromCharCode(65 + i), { bold: true, size: 16 });
    s.text(x + 26, y, `${name}, ${size}${count > 1 ? `, ${count} of them` : ""}`);
  });
  return keyY + 12 + rows * 25;
}
const n = (v: number) => Math.round(v * 10) / 10;

// ---------------------------------------------------------------- front view

/** The bottom of the mirror cabinet over the floor, as the picture shows it. */
const mirrorFrom = (d: VanityDesign, counterTop: number) => counterTop + (d.sink === "vessel" ? (d.faucet === "wall" ? 13 : 14) : d.faucet === "wall" ? 11.5 : 8);

/** The vanity from the front, with its sizes. For the customer and the shop. */
export function frontDrawing(d: VanityDesign): string {
  const s = new Sheet();
  const vanity = d.piece !== "cabinet";
  const L = vanity ? layoutVanity(d) : null;
  const M = d.piece === "vanity" ? null : layoutCabinet(d.cabinet);
  const my0 = L ? mirrorFrom(d, L.counterTop) : 0;
  const top = M ? my0 + M.H : L!.counterTop + (d.sink === "vessel" ? 15 : 9);
  const wide = Math.max(L ? L.W + 1 : 0, M ? M.W : 0);
  const k = Math.min(700 / wide, (M && L ? 640 : 540) / top, 13);
  const cx = 590;
  const head = 116;
  const X = (x: number) => cx + x * k;
  const floor = head + top * k;
  const Y = (y: number) => floor - y * k;
  const box = (r: Rect, fill: string, st?: LineStyle) => s.rect(X(r.x0), Y(r.y1), (r.x1 - r.x0) * k, (r.y1 - r.y0) * k, fill, st);

  s.text(40, 34, "Front view", { size: 24, bold: true });
  const words = [L ? `Vanity ${inches(L.W)} wide x ${inches(L.H)} high x ${inches(L.D)} deep` : "", M ? (M.led ? `${L ? "lighted" : "Lighted"} mirror ${inches(M.W)} wide x ${inches(M.H)} high x ${inches(LED_THICK)} thick` : `${L ? "mirror" : "Mirror"} cabinet ${inches(M.W)} wide x ${inches(M.H)} high x ${inches(d.cabinet.depth)} deep`) : ""].filter(Boolean).join(", ");
  s.text(40, 62, words, { size: 15 });
  s.text(40, 84, L ? "All sizes in inches. Heights are from the finished floor." : "All sizes in inches.", { size: 14, c: SOFT });

  const spots: Spot[] = [];
  const left: Flag[] = [];
  let edge = X(-wide / 2);
  if (L) {
    edge = Math.min(edge, X(-L.W / 2 - L.overLeft));
    drawFront(s, d, L, k, X, Y, box, spots);
    s.line(edge - 18, floor, 940, floor, { w: 2 });
    const from = X(-L.W / 2 - L.overLeft);
    left.push({ y: floor, from: edge, text: "Floor 0" });
    left.push({ y: Y(L.y0), from, text: `Cabinet bottom ${inches(L.y0)}` }, { y: Y(L.y1), from, text: `Cabinet top ${inches(L.y1)}` }, { y: Y(L.counterTop), from, text: `Countertop ${inches(L.counterTop)}`, bold: true });
    if (d.sink === "vessel") left.push({ y: Y(L.counterTop + VESSEL_H), from: X(L.sinks[0].x - L.sinks[0].w / 2), text: `Rim of the bowl ${inches(L.counterTop + VESSEL_H)}` });
  }
  if (M) {
    drawMirror(s, d, M, my0, k, X, Y, box, spots);
    const from = X(-M.W / 2);
    if (L) left.push({ y: Y(my0), from, text: `Mirror bottom ${inches(my0)}` }, { y: Y(my0 + M.H), from, text: `Mirror top ${inches(my0 + M.H)}` });
    else {
      const x = from - 22;
      for (const y of [my0, my0 + M.H]) s.line(from - 4, Y(y), x - 6, Y(y), { c: THIN, w: 0.9 });
      s.line(x, Y(my0), x, Y(my0 + M.H), { w: 1 });
      for (const y of [my0, my0 + M.H]) s.line(x - 4, Y(y) + 4, x + 4, Y(y) - 4, { w: 1.5 });
      s.text(x - 10, Y(my0 + M.H / 2), `${inches(M.H)} high`, { anchor: "end" });
    }
  }
  if (left.length) flags(s, left, edge - 6, "left", head - 6, floor);

  let y = floor + 30;
  const under = L ? Y(L.toeKick ? 0 : L.y0) + 5 : floor + 5;
  const dim = (stops: number[], words: string[], size: number) => {
    for (const x of stops) s.line(X(x), under, X(x), y + 7, { c: THIN, w: 0.9 });
    words.forEach((t, i) => across(s, X(stops[i]), X(stops[i + 1]), y, [t], "under", size));
    y += 44;
  };
  if (L) {
    const box = L.cabX1 - L.cabX0;
    const strips = L.scribeLeft || L.scribeRight;
    if (L.split !== null) dim([L.cabX0, L.split, L.cabX1], [`Left piece ${inches(L.split - L.cabX0)}`, `Right piece ${inches(L.cabX1 - L.split)}`], 15);
    dim([L.cabX0, L.cabX1], [strips ? `Cabinet ${inches(box)}` : inches(box)], 17);
    if (strips) dim([-L.W / 2, L.W / 2], [`Space ${inches(L.W)}, with a loose ${inches(SCRIBE)} strip at the ${[L.scribeLeft && "left", L.scribeRight && "right"].filter(Boolean).join(" and the ")} wall`], 15);
  } else dim([-M!.W / 2, M!.W / 2], [inches(M!.W)], 17);
  const end = labels(s, spots, y + 2);
  return s.out(end + 20, `Front view. ${words}`);
}

type Map1 = (v: number) => number;
type Box = (r: Rect, fill: string, st?: LineStyle) => void;

function drawFront(s: Sheet, d: VanityDesign, L: VanityLayout, k: number, X: Map1, Y: Map1, box: Box, spots: Spot[]) {
  const half = L.W / 2;
  // walls beside it
  if (d.wallLeft) s.rect(X(-half) - 9, Y(L.counterTop + 7), 9, (L.counterTop + 7) * k, "#D9D3C8", { c: THIN, w: 0.9 });
  if (d.wallRight) s.rect(X(half), Y(L.counterTop + 7), 9, (L.counterTop + 7) * k, "#D9D3C8", { c: THIN, w: 0.9 });
  box({ x0: L.cabX0, x1: L.cabX1, y0: L.y0, y1: L.y1 }, WOOD);
  if (L.toeKick) box({ x0: L.cabX0 + 0.01, x1: L.cabX1 - 0.01, y0: 0, y1: L.toeKick }, "#E6DCCB");
  for (const [x0, x1] of [[-half, L.cabX0], [L.cabX1, half]]) if (x1 > x0) box({ x0, x1, y0: L.toeKick ? 0 : L.y0, y1: L.y1 }, STRIP, { w: 0.9 });
  box({ x0: -half - L.overLeft, x1: half + L.overRight, y0: L.y1, y1: L.counterTop }, STONE);
  if (d.sink !== "vessel" && !L.apron) box({ x0: -half - L.overLeft, x1: half + L.overRight, y0: L.counterTop, y1: L.counterTop + 4 }, "#F4F3F1", { c: THIN, w: 0.9 });
  for (const b of L.bays) {
    box(b, "#E6DCCB");
    for (const y of b.shelves) box({ x0: b.x0, x1: b.x1, y0: y - L.t / 2, y1: y + L.t / 2 }, WOOD);
    // the size goes in the tallest free space between two shelves
    const stops = [b.y0, ...b.shelves.flatMap((y) => [y - L.t / 2, y + L.t / 2]), b.y1];
    let best = 0;
    for (let i = 0; i < stops.length; i += 2) if (stops[i + 1] - stops[i] > stops[best + 1] - stops[best] + 0.01) best = i;
    spots.push({ x0: X(b.x0), x1: X(b.x1), y0: Y(stops[best + 1]), y1: Y(stops[best]), name: "Open shelves", size: `${cut16(b.x1 - b.x0)} wide` });
  }
  if (L.base) {
    box(L.base, "#E6DCCB");
    // a wide one comes apart here too: two uprights stand in the open shelf
    for (const u of L.uprights) if (u.joint) box({ x0: u.x - L.t / 2, x1: u.x + L.t / 2, y0: L.base.y0, y1: L.base.y1 }, WOOD);
    const places = L.split === null ? [[L.base.x0, L.base.x1]] : [[L.base.x0, L.split - L.t], [L.split + L.t, L.base.x1]];
    for (const [x0, x1] of places) spots.push({ x0: X(x0), x1: X(x1), y0: Y(L.base.y1), y1: Y(L.base.y0), name: "Open shelf at the bottom", size: `${cut16(x1 - x0)} x ${cut16(L.base.y1 - L.base.y0)}` });
  }
  for (const f of L.fronts) {
    box(f, "#FBF7EF");
    const [x0, x1, y0, y1] = [X(f.x0), X(f.x1), Y(f.y1), Y(f.y0)];
    const spot: Spot = { x0, x1, y0, y1, name: f.kind === "door" ? "Door" : f.kind === "fixed" ? "Fixed front" : "Drawer", size: `${cut16(f.x1 - f.x0)} x ${cut16(f.y1 - f.y0)}` };
    handle(s, d, f, k, spot);
    spots.push(spot);
  }
  for (const p of L.sinks) faucet(s, d, L, p.x, p.w, k, X, Y);
}

/** The handle, and what it leaves free for the size. */
function handle(s: Sheet, d: VanityDesign, f: VanityLayout["fronts"][number], k: number, spot: Spot) {
  const w = f.x1 - f.x0;
  const metal = { c: SOFT, w: 1 };
  if (d.handle === "channel" || d.handle === "push") return;
  if (f.kind === "door") {
    const left = f.hinge === "right";
    const x = left ? spot.x0 + 1.75 * k : spot.x1 - 1.75 * k;
    const long = d.handle === "knob" ? 1.25 : 5;
    s.rect(x - (d.handle === "knob" ? 0.6 : 0.2) * k, spot.y0 + 2 * k, (d.handle === "knob" ? 1.2 : 0.4) * k, long * k, BRASS, metal);
    if (left) spot.x0 += 2.6 * k;
    else spot.x1 -= 2.6 * k;
    return;
  }
  const cx = (spot.x0 + spot.x1) / 2;
  if (d.handle === "edge") {
    const len = Math.min(w * 0.4, 9) * k;
    s.rect(cx - len / 2, spot.y0, len, 0.45 * k, BRASS, metal);
    spot.y0 += 0.5 * k;
    return;
  }
  const mid = (spot.y0 + spot.y1) / 2;
  if (d.handle === "bar") {
    const len = (w <= 24 ? 5 : w <= 36 ? 9 : 12.5) * k;
    s.rect(cx - len / 2, mid - 0.2 * k, len, 0.4 * k, BRASS, metal);
  } else for (const x of w > 30 ? [spot.x0 + w * 0.22 * k, spot.x1 - w * 0.22 * k] : [cx]) s.rect(x - 0.6 * k, mid - 0.6 * k, 1.2 * k, 1.2 * k, BRASS, metal);
  spot.y0 = mid + (d.handle === "bar" ? 0.2 : 0.6) * k;
}

function faucet(s: Sheet, d: VanityDesign, L: VanityLayout, x: number, w: number, k: number, X: Map1, Y: Map1) {
  const y0 = L.counterTop;
  const vessel = d.sink === "vessel";
  if (vessel) s.poly([[X(x - w / 2), Y(y0 + VESSEL_H)], [X(x + w / 2), Y(y0 + VESSEL_H)], [X(x + w * 0.33), Y(y0)], [X(x - w * 0.33), Y(y0)]], PAPER);
  const metal = { c: SOFT, w: 1 };
  if (d.faucet === "wall") {
    const y = y0 + (vessel ? 9.5 : 7.5);
    for (const dx of [-4, 0, 4]) s.rect(X(x + dx) - 0.55 * k, Y(y + 0.55), 1.1 * k, 1.1 * k, BRASS, metal);
  } else {
    const from = vessel ? y0 + VESSEL_H : y0;
    s.rect(X(x) - 0.7 * k, Y(y0 + (vessel ? 11.5 : 6)), 1.4 * k, (y0 + (vessel ? 11.5 : 6) - from) * k, BRASS, metal);
  }
}

function drawMirror(s: Sheet, d: VanityDesign, M: CabinetLayout, y0: number, k: number, X: Map1, Y: Map1, box: Box, spots: Spot[]) {
  const up = (r: Rect): Rect => ({ x0: r.x0, x1: r.x1, y0: r.y0 + y0, y1: r.y1 + y0 });
  box(up({ x0: M.x0, x1: M.x1, y0: 0, y1: M.H }), M.led ? "#FFF8E6" : WOOD);
  for (const b of M.bays) {
    const r = up(b);
    box(r, "#E6DCCB");
    for (const y of b.shelves) box(up({ x0: b.x0, x1: b.x1, y0: y - 0.375, y1: y + 0.375 }), WOOD);
    const stops = [b.y0, ...b.shelves.flatMap((y) => [y - 0.375, y + 0.375]), b.y1];
    spots.push({ x0: X(b.x0), x1: X(b.x1), y0: Y(stops[stops.length - 1] + y0), y1: Y(stops[stops.length - 2] + y0), name: b.shelves.length ? "Open shelves" : "Open shelf", size: b.shelves.length ? `${cut16(b.x1 - b.x0)} wide` : `${cut16(b.x1 - b.x0)} x ${cut16(b.y1 - b.y0)}` });
  }
  for (const m of M.doors) {
    const r = up(m);
    box(r, "#EAF0F2");
    spots.push({ x0: X(r.x0), x1: X(r.x1), y0: Y(r.y1), y1: Y(r.y0), name: M.led ? "Mirror" : "Mirror door", size: `${cut16(m.x1 - m.x0)} x ${cut16(m.y1 - m.y0)}` });
  }
}

// ---------------------------------------------------------------- drawer cuts and the pipe

/** The sink drawers from above with their cuts, and the vanity from the side with the trap. For the shop. */
export function notchDrawing(d: VanityDesign): string {
  const s = new Sheet();
  const L = layoutVanity(d);
  const boxes = shopBoxes(L);
  s.text(40, 34, "Drawer cuts and pipe", { size: 24, bold: true });
  s.text(40, 62, `Vanity ${inches(L.W)} wide x ${inches(L.H)} high x ${inches(L.D)} deep, ${lookText(d)}. All sizes in inches.`, { size: 15 });
  s.text(40, 84, `Drain pipe: ${drainAnswer(d)}.`, { size: 15, bold: d.drain !== "wall" });
  let y = 118;
  const rows = [...new Set(boxes.filter((b) => b.cuts.length).map((b) => b.front.row))].sort((a, b) => a - b);
  const count = Math.max(0, ...L.fronts.map((f) => f.row)) + 1;
  for (const r of rows) {
    const list = boxes.filter((b) => b.front.row === r);
    const word = `drawer${list.length > 1 ? "s" : ""}`;
    const name = count === 1 ? `D${word.slice(1)}` : `${r === 0 ? "Top" : r === count - 1 ? "Bottom" : "Middle"} ${word}`;
    y = planView(s, d, L, list, `${name}, looking down`, y);
  }
  if (!rows.length) y = planView(s, d, L, [], "Looking down. No drawers to cut under the sink", y);
  else if (L.fronts.some((f) => f.kind === "fixed")) {
    s.text(40, y, "The top front over the sink drawer is fixed. No box behind it.", { size: 15, bold: true });
    y += 34;
  }
  if (drainOnUpright(L)) {
    s.text(40, y, "Check before cutting: the drain lands on an upright. See the build sheet.", { size: 15, bold: true });
    y += 34;
  }
  y = sideView(s, d, L, boxes, y);
  return s.out(y + 16, `Drawer cuts and pipe. Vanity ${inches(L.W)} wide`);
}

function planView(s: Sheet, d: VanityDesign, L: VanityLayout, boxes: ShopBox[], title: string, top: number): number {
  const k = Math.min(594 / L.W, 13);
  const cx = 474;
  const X = (x: number) => cx + x * k;
  const left = X(L.cabX0);
  const right = X(L.cabX1);
  const level = 28;
  s.text(40, top, title, { size: 17, bold: true });
  s.text(40, top + 23, `Sink ${L.sinks.length > 1 ? "centers are" : "center is"} from the left end of the cabinet${L.scribeLeft ? ", not from the wall" : ""}.`, { size: 14, c: SOFT });
  const wall = top + 48 + L.sinks.length * level;
  const Z = (z: number) => wall + z * k;
  const edgeZ = L.D + L.overFront;

  // the wall, the cabinet from above, its front
  s.rect(left - 26, wall - 7, right - left + 52, 7, "#D9D3C8", { c: THIN, w: 0.9 });
  s.rect(left, wall, right - left, L.D * k, "#FBF7EF");
  s.rect(left, wall, L.t * k, L.D * k, WOOD);
  s.rect(right - L.t * k, wall, L.t * k, L.D * k, WOOD);
  for (const u of L.uprights) s.rect(X(u.x - L.t / 2), wall, L.t * k, u.z1 * k, WOOD);
  for (const [x0, x1] of [[-L.W / 2, L.cabX0], [L.cabX1, L.W / 2]]) if (x1 > x0) s.rect(X(x0), Z(L.D - L.t), (x1 - x0) * k, L.t * k, STRIP, { w: 0.9 });
  const row = boxes[0]?.front.row;
  const shown = boxes.length ? L.fronts.filter((f) => f.row === row && f.kind !== "door") : L.fronts.filter((f) => f.row === 0);
  for (const f of shown) s.rect(X(f.x0), Z(L.D - L.t), (f.x1 - f.x0) * k, L.t * k, WOOD);

  // each box as one outline, open where it is cut
  for (const b of boxes) {
    const back = Z(b.behind);
    const front = Z(b.behind + b.length);
    const pts: Array<[number, number]> = [[X(b.x0), front], [X(b.x0), back]];
    for (const c of [...b.cuts].sort((p, q) => p.x0 - q.x0)) pts.push([X(c.x0), back], [X(c.x0), Z(b.behind + c.d)], [X(c.x1), Z(b.behind + c.d)], [X(c.x1), back]);
    pts.push([X(b.x1), back], [X(b.x1), front]);
    s.poly(pts, "#EADFC9", { w: 2 });
  }

  // sinks, drains, centerlines
  L.sinks.forEach((p, i) => {
    const y = wall - 14 - i * level;
    if (d.sink === "vessel") {
      const ring = Array.from({ length: 36 }, (_, a): [number, number] => [X(p.x + (Math.cos((a * Math.PI) / 18) * p.w) / 2), Z(p.z + (Math.sin((a * Math.PI) / 18) * p.d) / 2)]);
      s.poly(ring, "none", { c: THIN, w: 1.1, dash: "6 4" });
    } else s.rect(X(p.x - p.w / 2), Z(p.z - p.d / 2), p.w * k, p.d * k, "none", { c: THIN, w: 1.1, dash: "6 4" });
    s.line(X(p.x), y - 6, X(p.x), Z(L.drain.fromWall) + 10, { c: BRASS, w: 1.4, dash: "12 4 3 4" });
    s.line(X(p.x) - 10, Z(L.drain.fromWall), X(p.x) + 10, Z(L.drain.fromWall), { c: BRASS, w: 1.4 });
    across(s, left, X(p.x), y, [inches(p.x - L.cabX0)], "over");
  });
  s.line(left, wall - 7, left, wall - 20 - (L.sinks.length - 1) * level, { c: THIN, w: 0.9 });
  flags(s, [{ y: wall, from: left - 26, text: "Wall" }, { y: Z(L.drain.fromWall), from: X(L.sinks[0].x) - 10, text: `Drain ${inches(L.drain.fromWall)}` }, { y: Z(L.D), from: left, text: `Front ${inches(L.D)}` }], left - 30, "left", wall - 2, Z(edgeZ) + 2);

  // front to back, on the right
  const cut = boxes.find((b) => b.cuts.length);
  let bottom = Z(L.D);
  if (cut) {
    const c = [...cut.cuts].sort((a, b) => b.x1 - a.x1)[0];
    const last = boxes.filter((b) => b.cuts.length).slice(-1)[0];
    const end = [...last.cuts].sort((a, b) => b.x1 - a.x1)[0];
    const x = right + 44;
    const stops: Array<[number, string, number]> = [
      [0, "", right + 28],
      [cut.behind, `Behind the box ${inches(cut.behind)}`, X(last.x1)],
      [cut.behind + c.d, `Cut ${inches(c.d)} deep`, X(end.x1)],
      [cut.behind + cut.length, `Left in front ${inches(cut.length - c.d)}`, X(last.x1)],
    ];
    for (const [z, , from] of stops) {
      s.line(from, Z(z), x + 6, Z(z), { c: THIN, w: 0.9 });
      s.line(x - 4, Z(z) + 4, x + 4, Z(z) - 4, { w: 1.5 });
    }
    s.line(x, Z(0), x, Z(cut.behind + cut.length), { w: 1 });
    const mids = stops.slice(1).map(([z], i) => Z((stops[i][0] + z) / 2));
    const at = spread(mids, 23, wall, Z(edgeZ) + 6);
    mids.forEach((m, i) => {
      s.line(x + 6, m, x + 26, at[i], { c: THIN, w: 0.9 });
      s.text(x + 32, at[i], stops[i + 1][1]);
    });

    // widths, under the front
    const y1 = Z(L.D) + 24;
    const sinks = new Map<number, [number, number]>();
    for (const b of boxes) for (const q of b.cuts) {
      const was = sinks.get(q.sink);
      sinks.set(q.sink, was ? [Math.min(was[0], q.x0), Math.max(was[1], q.x1)] : [q.x0, q.x1]);
    }
    for (const [x0, x1] of sinks.values()) {
      for (const v of [x0, x1]) s.line(X(v), Z(cut.behind + c.d), X(v), y1 + 6, { c: THIN, w: 0.9, dash: "3 3" });
      across(s, X(x0), X(x1), y1, [inches(x1 - x0)]);
    }
    s.text(left - 70, y1 + 14, "Cut width", { anchor: "end" });
    const y2 = y1 + 44;
    for (const b of boxes) across(s, X(b.x0), X(b.x1), y2, [cut16(b.x1 - b.x0), `x ${inches(b.length)}`]);
    s.text(left - 70, y2 + 14, "Box outside", { anchor: "end" });
    s.text(left - 70, y2 + 33, "and length", { anchor: "end" });
    bottom = y2 + 42;
  }
  return bottom + 42;
}

function sideView(s: Sheet, d: VanityDesign, L: VanityLayout, boxes: ShopBox[], top: number): number {
  const z = pipeZone(L);
  const tall = L.counterTop + (d.sink === "vessel" ? VESSEL_H : 0);
  const k = 13;
  const x0 = 380;
  const X = (v: number) => x0 + v * k;
  s.text(40, top, "From the side, at the sink", { size: 17, bold: true });
  s.text(40, top + 23, "Heights are from the finished floor.", { size: 14, c: SOFT });
  const floor = top + 56 + tall * k;
  const Y = (v: number) => floor - v * k;
  const r = (a: number, b: number, c: number, e: number, fill: string, st?: LineStyle) => s.rect(X(a), Y(e), (b - a) * k, (e - c) * k, fill, st);
  const { t, D } = L;
  const sink = L.sinks[0];
  const depth = D + L.overFront;

  // wall, floor, cabinet
  s.rect(x0 - 9, Y(tall) - 8, 9, floor - Y(tall) + 8, "#D9D3C8", { c: THIN, w: 0.9 });
  s.line(x0 - 9, floor, X(depth) + 24, floor, { w: 2 });
  // what stands beside the sink is drawn behind it, in dashes
  const parts = vanityParts(d, L);
  const cuts = (q: { x0: number; x1: number }) => q.x0 <= sink.x + 0.01 && q.x1 >= sink.x - 0.01;
  for (const p of parts) if (p.name === "Front top rail" && !p.solids.some(cuts)) for (const q of p.solids.slice(0, 1)) r(q.z0, q.z1, q.y0, q.y1, "none", { c: THIN, dash: "4 3", w: 1 });
  for (const p of parts) for (const q of p.solids) if (cuts(q)) r(q.z0, q.z1, q.y0, q.y1, p.group === "stone frame" || /^Hanging|^Front top/.test(p.name) ? PLY : WOOD);
  if (L.apron) {
    r(0, depth, L.counterTop - 1.1875, L.counterTop, STONE);
    r(depth - 1.1875, depth, L.y1, L.counterTop - 1.1875, STONE);
  } else r(0, depth, L.y1, L.counterTop, STONE);

  // fronts and boxes in the sink's own column
  const mine = L.fronts.filter((f) => sink.x > f.x0 - 1 && sink.x < f.x1 + 1);
  const seen = new Set<number>();
  for (const f of mine) {
    if (seen.has(f.row)) continue;
    seen.add(f.row);
    r(D - t, D, f.y0, f.y1, WOOD);
    const b = boxes.find((q) => q.front === f);
    if (!b) continue;
    r(b.behind, b.behind + b.length, b.y0, b.y1, "#FBF7EF", { c: THIN });
    const c = b.cuts.find((q) => Math.abs(q.sink - sink.x) < 1);
    if (c) {
      r(b.behind, b.behind + c.d, b.y0, b.y1, PAPER, { c: THIN, dash: "5 4", w: 1 });
      r(b.behind + c.d, b.behind + b.length, b.y0, b.y1, "#EADFC9", { w: 1.6 });
    }
  }

  // bowl, pipe, trap hanging down
  const under = d.sink === "undermount" ? L.y1 - sink.h : d.sink === "stone" ? L.counterTop - 5.5 : L.counterTop;
  const bowl = (a: number, b: number, y1: number, y0: number) => s.poly([[X(a), Y(y1)], [X(a + 0.6), Y(y0 + 1)], [X(a + 2), Y(y0)], [X(b - 2), Y(y0)], [X(b - 0.6), Y(y0 + 1)], [X(b), Y(y1)]], PAPER);
  if (d.sink === "vessel") bowl(sink.z - sink.d / 2, sink.z + sink.d / 2, L.counterTop + VESSEL_H, L.counterTop);
  else bowl(sink.z - sink.d / 2, sink.z + sink.d / 2, d.sink === "stone" ? L.counterTop : L.y1, under);
  const bend = 1.55;
  const low = z.trapBottom + 0.625 + bend;
  const pipe: Array<[number, number]> = [[X(z.fromWall), Y(under)], [X(z.fromWall), Y(low)]];
  for (let a = 1; a <= 12; a++) pipe.push([X(z.fromWall - bend + Math.cos((a * Math.PI) / 12) * bend), Y(low - Math.sin((a * Math.PI) / 12) * bend)]);
  const up = z.fromWall - 2 * bend;
  for (let a = 0; a <= 6; a++) pipe.push([X(up - 1 + Math.cos((a * Math.PI) / 12)), Y(z.at - 1 + Math.sin((a * Math.PI) / 12))]);
  pipe.push([X(0), Y(z.at)]);
  s.poly(pipe, "none", { c: INK, w: 1.25 * k + 2.5, close: false, cap: "butt" });
  s.poly(pipe, "none", { c: "#DCE1E4", w: 1.25 * k, close: false, cap: "butt" });

  // where the drain may come out of the wall
  if (z.hidden) s.rect(x0 - 9, Y(z.high), 9, (z.high - z.low) * k, BRASS, { w: 1 });
  const [isHigh, isLow] = [inches(z.at) === inches(z.high), inches(z.at) === inches(z.low)];
  const leftFlags: Flag[] = [{ y: Y(z.at), from: x0 - 9, text: `Drain, best ${z.hidden && isHigh ? "and highest " : z.hidden && isLow ? "and lowest " : ""}${inches(z.at)}`, bold: true }];
  if (z.hidden && !isHigh) leftFlags.push({ y: Y(z.high), from: x0 - 9, text: `Drain, highest ${inches(z.high)}` });
  if (z.hidden && !isLow) leftFlags.push({ y: Y(z.low), from: x0 - 9, text: `Drain, lowest ${inches(z.low)}` });
  leftFlags.push({ y: Y(z.trapBottom), from: X(z.fromWall - bend), text: `Bottom of the trap ${inches(z.trapBottom)}` });
  flags(s, leftFlags, x0 - 12, "left", Y(tall), floor - 4);
  const rightFlags: Flag[] = [
    { y: Y(L.counterTop), from: X(depth), text: `Countertop ${inches(L.counterTop)}`, bold: true },
    { y: Y(L.y1), from: X(depth), text: `Cabinet top ${inches(L.y1)}` },
    { y: Y(L.y0), from: X(D), text: `Cabinet bottom ${inches(L.y0)}` },
    { y: floor, from: X(depth), text: "Floor 0" },
  ];
  if (d.sink === "vessel") rightFlags.push({ y: Y(tall), from: X(sink.z + sink.d / 2), text: `Rim of the bowl ${inches(tall)}` });
  flags(s, rightFlags, X(depth) + 14, "right", Y(tall), floor);

  // out from the wall
  const y1 = floor + 26;
  const y2 = y1 + 40;
  s.line(X(0), floor, X(0), y2 + 6, { c: THIN, w: 0.9 });
  s.line(X(z.fromWall), Y(z.trapBottom) + 4, X(z.fromWall), y1 + 6, { c: BRASS, w: 1.4, dash: "12 4 3 4" });
  s.line(X(depth), floor, X(depth), y2 + 6, { c: THIN, w: 0.9 });
  across(s, X(0), X(z.fromWall), y1, [inches(z.fromWall)]);
  s.text(x0 - 46, y1 + 14, "Wall to the drain", { anchor: "end" });
  across(s, X(0), X(depth), y2, [inches(depth)]);
  s.text(x0 - 46, y2 + 14, "Wall to the edge of the stone", { anchor: "end" });
  return y2 + 40;
}
