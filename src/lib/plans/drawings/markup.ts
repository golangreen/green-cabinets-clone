// Price my plans drawings: the customer's own plan pages, faded, with every millwork
// area highlighted and tagged (the look the owner approved on an earlier bid).
//
// Geometry is in pure functions (tested); the canvas functions only paint.

import type { AreaKind } from "@plans/types.ts";
import { AREA_WORDS } from "@plans/catalog.ts";

/** [ymin, xmin, ymax, xmax], normalized 0..1000 (Gemini convention). */
export type NormBox = [number, number, number, number];

export interface Mark {
  tag: string;
  kind: AreaKind;
  box: NormBox;
  /** "fill" (default): translucent fill and solid outline. "dash": light fill, dashed outline (a room or zone). */
  style?: "fill" | "dash";
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** One strong color per area kind (no green: the company is Green Cabinets, not a green kitchen). */
export const KIND_COLORS: Record<AreaKind, [number, number, number]> = {
  kitchen: [40, 100, 180],
  vanity: [28, 128, 137],
  closet: [112, 76, 160],
  paneling: [196, 132, 20],
  builtin: [176, 69, 122],
  bar: [178, 58, 43],
};

export function kindColor(kind: AreaKind, alpha = 1): string {
  const [r, g, b] = KIND_COLORS[kind] || [90, 90, 90];
  return alpha >= 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** A 0..1000 box to a pixel rect on a w x h image (min/max fixed if swapped, clamped inside). */
export function boxToRect(box: NormBox, w: number, h: number): Rect {
  const [a, b, c, d] = box.map((v) => Math.min(1000, Math.max(0, Number.isFinite(v) ? v : 0)));
  const y0 = Math.min(a, c);
  const y1 = Math.max(a, c);
  const x0 = Math.min(b, d);
  const x1 = Math.max(b, d);
  return { x: (x0 / 1000) * w, y: (y0 / 1000) * h, w: ((x1 - x0) / 1000) * w, h: ((y1 - y0) / 1000) * h };
}

/**
 * Pixel crop around a box: `pad` (0..1000 units) on every side, at least `minSpan` units wide
 * and tall so a small area keeps some context, kept inside the image.
 */
export function cropRect(box: NormBox, w: number, h: number, pad = 40, minSpan = 160): Rect {
  const r = boxToRect(box, w, h);
  const padX = (pad / 1000) * w;
  const padY = (pad / 1000) * h;
  let x0 = r.x - padX;
  let x1 = r.x + r.w + padX;
  let y0 = r.y - padY;
  let y1 = r.y + r.h + padY;
  const minW = Math.min(w, (minSpan / 1000) * w);
  const minH = Math.min(h, (minSpan / 1000) * h);
  if (x1 - x0 < minW) {
    const c = (x0 + x1) / 2;
    x0 = c - minW / 2;
    x1 = c + minW / 2;
  }
  if (y1 - y0 < minH) {
    const c = (y0 + y1) / 2;
    y0 = c - minH / 2;
    y1 = c + minH / 2;
  }
  // slide back inside the image before clamping, so the crop keeps its size
  if (x0 < 0) [x0, x1] = [0, x1 - x0];
  if (y0 < 0) [y0, y1] = [0, y1 - y0];
  if (x1 > w) [x0, x1] = [Math.max(0, x0 - (x1 - w)), w];
  if (y1 > h) [y0, y1] = [Math.max(0, y0 - (y1 - h)), h];
  return { x: Math.round(x0), y: Math.round(y0), w: Math.round(x1 - x0), h: Math.round(y1 - y0) };
}

/** Size of a round tag (a pill when the text is long). */
export function tagSize(text: string, fontPx: number, measure?: (s: string) => number): { w: number; h: number } {
  const tw = measure ? measure(text) : text.length * fontPx * 0.66;
  const h = Math.round(fontPx * 1.9);
  return { w: Math.max(h, Math.round(tw + fontPx * 1.1)), h };
}

function overlapArea(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * Where each tag goes: the middle of its box when free, else a corner or edge of the box,
 * else just outside it, else a widening ring around it. Tags never overlap each other
 * (with `gap` px between) and always stay inside the image. Returns tag centers.
 */
export function placeTags(items: Array<{ rect: Rect; w: number; h: number }>, bounds: { w: number; h: number }, gap = 4): Array<{ x: number; y: number }> {
  const placed: Rect[] = [];
  const out: Array<{ x: number; y: number }> = [];
  const clamp = (v: number, lo: number, hi: number) => (hi < lo ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));
  for (const it of items) {
    const { rect: r, w, h } = it;
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;
    const m = gap;
    const cands: Array<[number, number]> = [
      [cx, cy],
      [r.x + w / 2 + m, r.y + h / 2 + m],
      [r.x + r.w - w / 2 - m, r.y + h / 2 + m],
      [r.x + w / 2 + m, r.y + r.h - h / 2 - m],
      [r.x + r.w - w / 2 - m, r.y + r.h - h / 2 - m],
      [cx, r.y - h / 2 - m],
      [cx, r.y + r.h + h / 2 + m],
      [r.x - w / 2 - m, cy],
      [r.x + r.w + w / 2 + m, cy],
    ];
    for (let ring = 1; ring <= 6; ring++) {
      const d = ring * (h + m);
      for (let a = 0; a < 8; a++) {
        const t = (a / 8) * Math.PI * 2;
        cands.push([cx + Math.cos(t) * d, cy + Math.sin(t) * d]);
      }
    }
    let best: { x: number; y: number; cost: number } | null = null;
    for (const [px, py] of cands) {
      const x = clamp(px, w / 2 + 1, bounds.w - w / 2 - 1);
      const y = clamp(py, h / 2 + 1, bounds.h - h / 2 - 1);
      const tr: Rect = { x: x - w / 2 - gap / 2, y: y - h / 2 - gap / 2, w: w + gap, h: h + gap };
      const cost = placed.reduce((s, p) => s + overlapArea(tr, p), 0);
      if (cost === 0) {
        best = { x, y, cost };
        break;
      }
      if (!best || cost < best.cost) best = { x, y, cost };
    }
    const pos = best || { x: clamp(cx, w / 2, bounds.w - w / 2), y: clamp(cy, h / 2, bounds.h - h / 2) };
    out.push({ x: pos.x, y: pos.y });
    placed.push({ x: pos.x - w / 2 - gap / 2, y: pos.y - h / 2 - gap / 2, w: w + gap, h: h + gap });
  }
  return out;
}

/** The faded grey of one pixel: luminance, blended `fade` of the way to white (plans.py used 0.55). */
export function fadeGray(r: number, g: number, b: number, fade = 0.55): number {
  const l = 0.299 * r + 0.587 * g + 0.114 * b;
  return Math.round(l * (1 - fade) + 255 * fade);
}

/** Output size for a source of w x h fitted to maxSide (never upscaled). */
export function fitSize(w: number, h: number, maxSide: number): { w: number; h: number; s: number } {
  const s = Math.min(1, maxSide / Math.max(1, w, h));
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)), s };
}

/** Auto tags A, B, C ... for marks given without one. */
export function autoTags(marks: Mark[]): string[] {
  let next = 0;
  return marks.map((m) => (m.tag && m.tag.trim() ? m.tag.trim() : String.fromCharCode(65 + (next++ % 26))));
}

type Source = CanvasImageSource & { width: number; height: number };

function sourceSize(img: Source): { w: number; h: number } {
  const anyImg = img as unknown as { naturalWidth?: number; naturalHeight?: number; videoWidth?: number; videoHeight?: number };
  const w = anyImg.naturalWidth || anyImg.videoWidth || img.width;
  const h = anyImg.naturalHeight || anyImg.videoHeight || img.height;
  return { w: Math.max(1, Number(w) || 1), h: Math.max(1, Number(h) || 1) };
}

const TAG_FONT = `"Helvetica Neue", Helvetica, Arial, sans-serif`;

export interface MarkPageOptions {
  /** Longest side of the result in px (default 1800, never upscaled). */
  maxSide?: number;
  /** Add a legend strip under the page: true for "A Kitchen" from the marks, or your own rows. */
  legend?: boolean | Array<{ tag: string; kind: AreaKind; label: string }>;
  /** How far toward white the plan fades (default 0.55). */
  fade?: number;
}

/**
 * The plan page, grey and faded, with each millwork area filled in its color, outlined,
 * and tagged with a round colored label in white bold letters.
 */
export function markPage(image: Source, marks: Mark[], opts: MarkPageOptions = {}): HTMLCanvasElement {
  const src = sourceSize(image);
  const { w, h } = fitSize(src.w, src.h, opts.maxSide || 1800);
  const tags = autoTags(marks);
  const legendRows = opts.legend === true ? legendFromMarks(marks, tags) : Array.isArray(opts.legend) ? opts.legend : [];
  const side = Math.max(w, h);
  const font = Math.max(13, Math.round(side * 0.017));
  const legendH = legendRows.length ? Math.round(font * 2.6) : 0;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h + legendH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0, w, h);
  try {
    const data = ctx.getImageData(0, 0, w, h);
    const px = data.data;
    const fade = opts.fade ?? 0.55;
    for (let i = 0; i < px.length; i += 4) {
      const v = fadeGray(px[i], px[i + 1], px[i + 2], fade);
      px[i] = px[i + 1] = px[i + 2] = v;
      px[i + 3] = 255;
    }
    ctx.putImageData(data, 0, 0);
  } catch {
    // a tainted image cannot be read: fade it with a white veil instead
    ctx.fillStyle = `rgba(255,255,255,${opts.fade ?? 0.55})`;
    ctx.fillRect(0, 0, w, h);
  }

  const lineW = Math.max(2, Math.round(side * 0.0026));
  const rects = marks.map((m) => boxToRect(m.box, w, h));
  marks.forEach((m, i) => {
    const r = rects[i];
    ctx.save();
    if (m.style === "dash") {
      ctx.fillStyle = kindColor(m.kind, 0.11);
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.setLineDash([lineW * 3, lineW * 2.4]);
    } else {
      ctx.fillStyle = kindColor(m.kind, 0.3);
      ctx.fillRect(r.x, r.y, r.w, r.h);
    }
    ctx.strokeStyle = kindColor(m.kind);
    ctx.lineWidth = lineW;
    ctx.strokeRect(r.x + lineW / 2, r.y + lineW / 2, Math.max(0, r.w - lineW), Math.max(0, r.h - lineW));
    ctx.restore();
  });

  // one tag per distinct tag text, on its largest box
  ctx.font = `700 ${font}px ${TAG_FONT}`;
  const measure = (s: string) => ctx.measureText(s).width;
  const firstOf = new Map<string, number>();
  marks.forEach((m, i) => {
    const t = tags[i];
    const prev = firstOf.get(t);
    if (prev === undefined || rects[i].w * rects[i].h > rects[prev].w * rects[prev].h) firstOf.set(t, i);
  });
  const order = [...firstOf.values()].sort((a, b) => a - b);
  const items = order.map((i) => ({ rect: rects[i], ...tagSize(tags[i], font, measure) }));
  const spots = placeTags(items, { w, h }, Math.round(font * 0.3));
  order.forEach((mi, j) => drawTag(ctx, spots[j].x, spots[j].y, items[j].w, items[j].h, tags[mi], kindColor(marks[mi].kind), font));

  if (legendRows.length) drawLegendStrip(ctx, legendRows, 0, h, w, legendH, font);
  return canvas;
}

function drawTag(ctx: CanvasRenderingContext2D, cx: number, cy: number, w: number, h: number, text: string, color: string, font: number) {
  const r = h / 2;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx - w / 2 + r, cy - r);
  ctx.lineTo(cx + w / 2 - r, cy - r);
  ctx.arc(cx + w / 2 - r, cy, r, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(cx - w / 2 + r, cy + r);
  ctx.arc(cx - w / 2 + r, cy, r, Math.PI / 2, (Math.PI * 3) / 2);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.shadowColor = "rgba(0,0,0,0.18)";
  ctx.shadowBlur = Math.round(font * 0.3);
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.lineWidth = Math.max(2, Math.round(font * 0.16));
  ctx.strokeStyle = "#FFFFFF";
  ctx.stroke();
  ctx.fillStyle = "#FFFFFF";
  ctx.font = `700 ${font}px ${TAG_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, cx, cy + font * 0.04);
  ctx.restore();
}

function legendFromMarks(marks: Mark[], tags: string[]): Array<{ tag: string; kind: AreaKind; label: string }> {
  const seen = new Set<string>();
  const rows: Array<{ tag: string; kind: AreaKind; label: string }> = [];
  marks.forEach((m, i) => {
    if (seen.has(tags[i])) return;
    seen.add(tags[i]);
    rows.push({ tag: tags[i], kind: m.kind, label: AREA_WORDS[m.kind]?.one || m.kind });
  });
  return rows;
}

function drawLegendStrip(ctx: CanvasRenderingContext2D, rows: Array<{ tag: string; kind: AreaKind; label: string }>, x: number, y: number, w: number, h: number, font: number) {
  ctx.save();
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = "#E6E1D8";
  ctx.fillRect(x, y, w, Math.max(1, Math.round(font * 0.08)));
  const small = Math.round(font * 0.82);
  let cx = x + font;
  const cy = y + h / 2;
  for (const r of rows) {
    ctx.font = `700 ${small}px ${TAG_FONT}`;
    const ts = tagSize(r.tag, small, (s) => ctx.measureText(s).width);
    ctx.font = `400 ${font * 0.9}px ${TAG_FONT}`;
    const lw = ctx.measureText(r.label).width;
    if (cx + ts.w + lw + font > x + w) break;
    drawTag(ctx, cx + ts.w / 2, cy, ts.w, ts.h, r.tag, kindColor(r.kind), small);
    ctx.fillStyle = "#3A3834";
    ctx.font = `400 ${font * 0.9}px ${TAG_FONT}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(r.label, cx + ts.w + font * 0.4, cy);
    cx += ts.w + font * 0.4 + lw + font * 1.2;
  }
  ctx.restore();
}

export interface CropOptions {
  /** Context around the box, in 0..1000 units (default 40). */
  pad?: number;
  /** Longest side of the result in px (default 900, never upscaled). */
  maxSide?: number;
  /** Smallest crop span in 0..1000 units so tiny areas keep context (default 160). */
  minSpan?: number;
}

/** A crop of the image around a [ymin, xmin, ymax, xmax] 0..1000 box. Works on a marked page too. */
export function cropArea(image: Source, box: NormBox, opts: CropOptions = {}): HTMLCanvasElement {
  const src = sourceSize(image);
  const r = cropRect(box, src.w, src.h, opts.pad ?? 40, opts.minSpan ?? 160);
  const { w, h } = fitSize(r.w, r.h, opts.maxSide || 900);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, r.x, r.y, r.w, r.h, 0, 0, w, h);
  return canvas;
}
