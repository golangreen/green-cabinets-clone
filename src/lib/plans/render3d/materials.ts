// Price my plans 3D: materials.
//
// Fronts and countertops use the supplier's own swatch photo (through the
// same-origin /swatch proxy, see swatchUrl) at true physical scale: UVs are
// in inches and the texture repeat is 1 / the photo's size in inches.
// Ported from public/vanity-designer.html: reliefCanvasFrom (normal map from
// the photo), roughnessCanvasFrom (gloss that breathes with the grain),
// makeWoodCanvas / makeStoneCanvas (fallbacks), the PANEL_PRESETS and
// STONE_PRESETS tables, tunePhysical.

import * as THREE from "three";
import { seamless } from "./seamless";
import { firstLookUrl, lookupFinish, swatchUrl, type FinishInfo } from "@/lib/plans/finishLookup";
import type { HardwareStyle } from "@plans/types.ts";
import { seeded, hashString } from "./geom";

export interface Surface {
  id: string;
  mat: THREE.MeshPhysicalMaterial;
  /** Photo size in inches (u, v). */
  tile: [number, number];
  /** Resolves when the finish can be shown: our own small photo, the supplier's, or the fallback. */
  ready: Promise<void>;
  /** Resolves once the best picture is in: true when it replaced the small one (draw again then). */
  sharp: Promise<boolean>;
  /** "photo" when the supplier photo loaded. */
  source: "photo" | "procedural" | "color";
  info?: FinishInfo;
  /** Average color, "#rrggbb". */
  avg: string;
  /** Wood look: grain direction matters. */
  woodgrain: boolean;
  /** Light or dark (drives the reveal color). */
  luminance: number;
  /** The color before the light on level surfaces is taken into account (stone only, see lightTops). */
  base?: THREE.Color;
  /** The same stone in the shade of wall cabinets (see shaded()). */
  shaded?: Partial<Record<"under" | "splash", THREE.MeshPhysicalMaterial>>;
  /** A countertop (stone photos repeat without mirroring). */
  stone?: boolean;
}

interface Preset {
  roughness: number;
  clearcoat: number;
  clearcoatRoughness: number;
  normalScale: number;
  normalStrength: number;
  metalness: number;
  /** Reflection strength: matte panels throw back very little, or dark woods wash out. */
  specular?: number;
  /** Roughness map window (0 = flat roughness). */
  span?: number;
}

// No clearcoat or sheen on matte panels: the supplier's photo already holds the panel's own soft sheen.
const PANEL: Record<string, Preset> = {
  // Tafisa / Egger melamine: low sheen with a fine embossed texture
  tfl: { roughness: 0.58, clearcoat: 0, clearcoatRoughness: 0.5, normalScale: 0.2, normalStrength: 1.6, metalness: 0, span: 0.14 },
  egger: { roughness: 0.58, clearcoat: 0, clearcoatRoughness: 0.5, normalScale: 0.2, normalStrength: 1.7, metalness: 0, span: 0.14 },
  hpl: { roughness: 0.6, clearcoat: 0, clearcoatRoughness: 0.55, normalScale: 0.14, normalStrength: 1.5, metalness: 0, span: 0.1 },
  // AGT acrylic: high gloss
  acrylic: { roughness: 0.12, clearcoat: 0.8, clearcoatRoughness: 0.05, normalScale: 0.02, normalStrength: 1.1, metalness: 0, span: 0, specular: 1 },
  // Shinnoki veneer: matte lacquer, open pores
  veneer: { roughness: 0.55, clearcoat: 0, clearcoatRoughness: 0.42, normalScale: 0.4, normalStrength: 2.6, metalness: 0, span: 0.18 },
  // satin paint
  paint: { roughness: 0.5, clearcoat: 0, clearcoatRoughness: 0.35, normalScale: 0, normalStrength: 0, metalness: 0 },
  super_matte: { roughness: 0.78, clearcoat: 0, clearcoatRoughness: 0.8, normalScale: 0.08, normalStrength: 1.2, metalness: 0, span: 0.06, specular: 0.15 },
  high_gloss: { roughness: 0.12, clearcoat: 0.8, clearcoatRoughness: 0.05, normalScale: 0.02, normalStrength: 1.1, metalness: 0, span: 0, specular: 1 },
};

// specular is for a pale stone; a dark one throws back less (see stoneSheen), or black turns gray at low angles
const STONE: Record<string, Preset> = {
  quartz: { roughness: 0.18, clearcoat: 0, clearcoatRoughness: 0.08, normalScale: 0, normalStrength: 0, metalness: 0, span: 0.03, specular: 0.45 },
  honed: { roughness: 0.55, clearcoat: 0, clearcoatRoughness: 0.5, normalScale: 0, normalStrength: 0, metalness: 0, span: 0.04, specular: 0.45 },
  solid: { roughness: 0.45, clearcoat: 0, clearcoatRoughness: 0.4, normalScale: 0, normalStrength: 0, metalness: 0, specular: 0.45 },
};

/** Light on a level surface, as a multiple of a door's, at which a stone's color is the color of its photo. */
const TOP_MATCH = 1.04;
/** What the shade of wall cabinets takes, given back: to a counter under them, and (partly) to the splash between. */
const UNDER_MATCH = 1.38;
const SPLASH_MATCH = 1.5;

const stoneSheen = (specular: number, lum: number) => specular * (0.07 + 0.93 * Math.min(1, lum / 0.6));

/**
 * Stones whose big supplier photo is the whole slab, evenly lit (checked by eye, one by one; the
 * others are photos of furnished rooms). On a long top the whole slab shows its veins at their true
 * size, where the small close-up would have to be enlarged.
 */
const WHOLE_SLABS = new Set(
  ["breccia-onichiata", "cristallo-royal", "monte-oro", "organic-gold", "calacatta-rhino", "perla-taj", "calacatta-bologna", "calacatta-statuario", "super-blanco", "calacatta-arabescato", "vagli-leathered", "diamond-black", "grey-agate", "crystal-engineered-stone"].map((s) => `raphael-${s}`),
);

function panelPreset(info: FinishInfo | undefined): Preset {
  if (!info) return PANEL.tfl;
  const n = `${info.name} ${info.category || ""} ${info.id}`.toLowerCase();
  if (info.kind === "paint") return PANEL.paint;
  if (/high\s*gloss|hi-?gloss|\bgloss/.test(n)) return PANEL.high_gloss;
  if (/super\s*mat|supermat|fenix|velvet|soft\s*touch/.test(n)) return PANEL.super_matte;
  return PANEL[info.tier] || PANEL.tfl;
}

function stonePreset(info: FinishInfo | undefined): Preset {
  const n = `${info?.name || ""} ${info?.id || ""}`.toLowerCase();
  if (/honed|matte|concrete|leather/.test(n)) return STONE.honed;
  return STONE.quartz;
}

// ---------------------------------------------------------------- canvas helpers

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

export function loadImage(url: string, timeoutMs = 15000): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    const timer = setTimeout(() => {
      img.src = "";
      reject(new Error("timeout"));
    }, timeoutMs);
    img.onload = () => {
      clearTimeout(timer);
      if (img.naturalWidth > 1) resolve(img);
      else reject(new Error("empty image"));
    };
    img.onerror = () => {
      clearTimeout(timer);
      reject(new Error("load failed"));
    };
    img.src = url;
  });
}

/** Draw an image into a canvas no larger than maxSide on its long side. */
function fitCanvas(img: CanvasImageSource & { width: number; height: number }, maxSide: number): HTMLCanvasElement {
  const w = (img as HTMLImageElement).naturalWidth || img.width;
  const h = (img as HTMLImageElement).naturalHeight || img.height;
  const s = Math.min(1, maxSide / Math.max(w, h));
  const c = canvas(w * s, h * s);
  const x = c.getContext("2d")!;
  x.imageSmoothingQuality = "high";
  x.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

/**
 * A photo as a canvas no larger than maxSide. It is unpacked and made small beside the page where
 * the browser can: a supplier's 5000 px slab would hold a phone up for half a second.
 */
async function loadFit(url: string, maxSide: number): Promise<HTMLCanvasElement> {
  const blob = typeof createImageBitmap === "function" ? await fetchPhoto(url) : null;
  if (blob) {
    const at = URL.createObjectURL(blob);
    try {
      const { naturalWidth: w, naturalHeight: h } = await loadImage(at);
      const s = Math.min(1, maxSide / Math.max(w, h));
      const small = await createImageBitmap(blob, { resizeWidth: Math.max(1, Math.round(w * s)), resizeHeight: Math.max(1, Math.round(h * s)), resizeQuality: "high" });
      const cv = fitCanvas(small, maxSide);
      small.close();
      return cv;
    } catch {
      // the plain way then
    } finally {
      URL.revokeObjectURL(at);
    }
  }
  return fitCanvas(await loadImage(url), maxSide);
}

/** The photo's file, or null when it can only be loaded as an image. Throws when there is no such photo. */
async function fetchPhoto(url: string, timeoutMs = 15000): Promise<Blob | null> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: stop.signal }).catch(() => null);
    if (stop.signal.aborted) throw new Error("timeout");
    // an app's own file scheme may give no status
    if (!res || res.status === 0) return null;
    if (!res.ok) throw new Error("load failed");
    return await res.blob();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Spread of brightness across an 8 x 8 grid of the photo. Material photos
 * (a slab, a wood leaf) are even at that scale (under 0.08); a photo of a
 * whole room is not (over 0.15). Used to skip supplier "lifestyle" shots.
 */
export function blockSpread(src: HTMLCanvasElement): number {
  const N = 8;
  const c = canvas(N, N);
  const x = c.getContext("2d", { willReadFrequently: true })!;
  x.drawImage(src, 0, 0, N, N);
  try {
    const d = x.getImageData(0, 0, N, N).data;
    const L: number[] = [];
    for (let i = 0; i < d.length; i += 4) L.push((0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255);
    const m = L.reduce((a, b) => a + b, 0) / L.length;
    return Math.sqrt(L.reduce((a, b) => a + (b - m) ** 2, 0) / L.length);
  } catch {
    return 1;
  }
}

/** Load the first photo that looks like the material itself. */
export async function firstMaterialPhoto(urls: Array<string | undefined>, maxSide: number, limit: number): Promise<HTMLCanvasElement> {
  for (const u of urls) {
    if (!u) continue;
    try {
      const cv = await loadFit(u, maxSide);
      const even = blockSpread(cv) <= limit;
      // the page gets a turn before the photo's grain is worked out
      await new Promise((r) => setTimeout(r, 0));
      if (even) return cv;
    } catch {
      // try the next one
    }
  }
  throw new Error("no material photo");
}

/**
 * The supplier photos to try for a finish, in order, and how lively each may be (see blockSpread).
 * A stone's big photo is often a furnished room; the small one is always the slab itself. The first
 * one is never turned down for being lively; only the second try has to look like a slab.
 */
export function photoPicks(info: FinishInfo): Array<{ url: string; limit: number }> {
  const whole = WHOLE_SLABS.has(info.id);
  const order = info.kind === "stone" && !whole ? [info.thumb, info.image] : [info.image, info.thumb];
  const urls = [...new Set(order.filter(Boolean))] as string[];
  return urls.map((url, i) => ({ url, limit: info.kind !== "stone" ? 0.14 : i === 0 || whole ? 1 : 0.11 }));
}

/** The first of these photos that looks like the material itself. */
export async function pickPhoto(picks: Array<{ url: string; limit: number }>, maxSide: number): Promise<HTMLCanvasElement> {
  for (const p of picks) {
    const cv = await firstMaterialPhoto([p.url], maxSide, p.limit).catch(() => null);
    if (cv) return cv;
  }
  throw new Error("no material photo");
}

function avgColor(src: HTMLCanvasElement): { hex: string; lum: number } {
  const c = canvas(16, 16);
  const x = c.getContext("2d", { willReadFrequently: true })!;
  x.drawImage(src, 0, 0, 16, 16);
  const d = x.getImageData(0, 0, 16, 16).data;
  let r = 0,
    g = 0,
    b = 0;
  for (let i = 0; i < d.length; i += 4) {
    r += d[i];
    g += d[i + 1];
    b += d[i + 2];
  }
  const n = d.length / 4;
  const h = (v: number) => Math.round(v / n).toString(16).padStart(2, "0");
  return { hex: `#${h(r)}${h(g)}${h(b)}`, lum: (0.299 * r + 0.587 * g + 0.114 * b) / n / 255 };
}

/** Tangent-space normal map from the photo's luminance (dark grain = grooves). */
export function reliefCanvas(src: HTMLCanvasElement, strength: number, maxSide = 512): HTMLCanvasElement {
  const s = Math.min(1, maxSide / Math.max(src.width, src.height));
  const W = Math.max(2, Math.round(src.width * s));
  const H = Math.max(2, Math.round(src.height * s));
  const c = canvas(W, H);
  const x = c.getContext("2d", { willReadFrequently: true })!;
  x.drawImage(src, 0, 0, W, H);
  try {
    const img = x.getImageData(0, 0, W, H);
    const d = img.data;
    const lum = new Float32Array(W * H);
    for (let i = 0, j = 0; i < d.length; i += 4, j++) lum[j] = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) / 255;
    for (let y = 0; y < H; y++) {
      for (let xx = 0; xx < W; xx++) {
        const l = lum[y * W + ((xx - 1 + W) % W)];
        const r = lum[y * W + ((xx + 1) % W)];
        const u = lum[((y - 1 + H) % H) * W + xx];
        const dn = lum[((y + 1) % H) * W + xx];
        const nx = (l - r) * strength;
        const ny = (dn - u) * strength;
        const len = Math.hypot(nx, ny, 1);
        const i = (y * W + xx) * 4;
        d[i] = (nx / len) * 127.5 + 127.5;
        d[i + 1] = (ny / len) * 127.5 + 127.5;
        d[i + 2] = (1 / len) * 127.5 + 127.5;
        d[i + 3] = 255;
      }
    }
    x.putImageData(img, 0, 0);
  } catch {
    x.fillStyle = "#8080ff";
    x.fillRect(0, 0, W, H);
  }
  return c;
}

/** Roughness that breathes with the grain: darker valleys a little glossier. */
export function roughnessCanvas(src: HTMLCanvasElement, base: number, span: number, maxSide = 256): HTMLCanvasElement {
  const s = Math.min(1, maxSide / Math.max(src.width, src.height));
  const W = Math.max(2, Math.round(src.width * s));
  const H = Math.max(2, Math.round(src.height * s));
  const c = canvas(W, H);
  const x = c.getContext("2d", { willReadFrequently: true })!;
  x.drawImage(src, 0, 0, W, H);
  const lo = Math.max(0.02, base - span * 0.35);
  const hi = Math.min(1, base + span * 0.65);
  try {
    const img = x.getImageData(0, 0, W, H);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const l = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) / 255;
      const r = Math.round((hi - (hi - lo) * (1 - l)) * 255);
      d[i] = d[i + 1] = d[i + 2] = r;
      d[i + 3] = 255;
    }
    x.putImageData(img, 0, 0);
  } catch {
    const v = Math.round(base * 255);
    x.fillStyle = `rgb(${v},${v},${v})`;
    x.fillRect(0, 0, W, H);
  }
  return c;
}

function shade(hex: string, amt: number) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.max(0, Math.min(255, v + amt));
  return `#${((1 << 24) + (c((n >> 16) & 255) << 16) + (c((n >> 8) & 255) << 8) + c(n & 255)).toString(16).slice(1)}`;
}

/** Fallback wood: vertical grain bands around the finish's own color. */
export function woodCanvas(hex: string, seed: number): HTMLCanvasElement {
  const S = 512;
  const c = canvas(S, S);
  const x = c.getContext("2d")!;
  const rnd = seeded(seed);
  x.fillStyle = hex;
  x.fillRect(0, 0, S, S);
  const grain = shade(hex, -30);
  for (let i = 0; i < 70; i++) {
    const px = (i / 70) * S + Math.sin(i * 1.7) * 5;
    x.strokeStyle = grain;
    x.globalAlpha = 0.12 + ((i * 37) % 17) / 110;
    x.lineWidth = 0.6 + ((i * 13) % 5) * 0.35;
    x.beginPath();
    x.moveTo(px, 0);
    x.bezierCurveTo(px + Math.sin(i) * 7, S * 0.33, px - Math.cos(i) * 6, S * 0.66, px + 2, S);
    x.stroke();
  }
  for (let i = 0; i < 12; i++) {
    x.globalAlpha = 0.18;
    x.lineWidth = 1.4;
    const px = rnd() * S;
    x.beginPath();
    x.moveTo(px, rnd() * S);
    x.lineTo(px + (rnd() - 0.5) * 4, rnd() * S);
    x.stroke();
  }
  x.globalAlpha = 1;
  return c;
}

/** Fallback stone: soft clouds and meandering veins on the slab's own color. */
export function stoneCanvas(hex: string, seed: number): HTMLCanvasElement {
  const S = 512;
  const c = canvas(S * 2, S);
  const x = c.getContext("2d")!;
  const rnd = seeded(seed);
  x.fillStyle = hex;
  x.fillRect(0, 0, c.width, c.height);
  const lum = parseInt(hex.slice(1, 3), 16);
  const vein = lum > 128 ? shade(hex, -70) : shade(hex, 70);
  for (let i = 0; i < 16; i++) {
    const cx = rnd() * c.width;
    const cy = rnd() * c.height;
    const r = 60 + rnd() * 160;
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, vein + "18");
    g.addColorStop(1, vein + "00");
    x.fillStyle = g;
    x.fillRect(0, 0, c.width, c.height);
  }
  for (let v = 0; v < 9; v++) {
    let vx = -20;
    let vy = rnd() * c.height;
    x.beginPath();
    x.moveTo(vx, vy);
    while (vx < c.width + 20) {
      const nx = vx + 30 + rnd() * 50;
      const ny = vy + (rnd() - 0.5) * 46;
      x.quadraticCurveTo(vx + 15, vy + (rnd() - 0.5) * 30, nx, ny);
      vx = nx;
      vy = ny;
    }
    x.strokeStyle = vein;
    x.globalAlpha = 0.55;
    x.lineWidth = 1 + rnd() * 1.6;
    x.stroke();
    x.globalAlpha = 0.14;
    x.lineWidth = 6 + rnd() * 6;
    x.stroke();
  }
  x.globalAlpha = 1;
  return c;
}

/** Pale, calm oak floor: wide boards close in tone, fine straight grain, thin seams. */
function oakFloorCanvas(S: number): { color: HTMLCanvasElement; tileIn: number } {
  const tileIn = 112;
  const ppi = S / tileIn;
  const c = canvas(S, S);
  const x = c.getContext("2d")!;
  const rnd = seeded(11);
  const plankW = 8 * ppi;
  const tones = ["#CDB899", "#CAB495", "#D0BC9E", "#C8B293", "#CEB99B", "#CBB697"];
  for (let col = 0; col * plankW < S - 1; col++) {
    const x0 = col * plankW;
    // two boards per tile, so the joints meet when the picture repeats
    const first = rnd() * S;
    const cuts = [first, first + S * (0.42 + rnd() * 0.16)];
    const tone = [tones[Math.floor(rnd() * tones.length)], tones[Math.floor(rnd() * tones.length)]];
    x.save();
    x.beginPath();
    x.rect(x0, 0, plankW, S);
    x.clip();
    for (let b = 0; b < 2; b++) {
      const y0 = cuts[b];
      const len = b === 0 ? cuts[1] - cuts[0] : S - (cuts[1] - cuts[0]);
      for (const y of [y0 - S, y0, y0 - 2 * S]) {
        x.globalAlpha = 1;
        x.fillStyle = tone[b];
        x.fillRect(x0, y, plankW, len + 1);
      }
      for (let k = 0; k < 22; k++) {
        const gx = x0 + rnd() * plankW;
        const [d1, d2, d3, a, w] = [(rnd() - 0.5) * 5, (rnd() - 0.5) * 5, (rnd() - 0.5) * 4, 0.05 + rnd() * 0.1, (0.05 + rnd() * 0.12) * ppi];
        x.strokeStyle = shade(tone[b], rnd() < 0.75 ? -26 : 16);
        x.globalAlpha = a;
        x.lineWidth = w;
        for (const y of [y0 - S, y0, y0 - 2 * S]) {
          x.beginPath();
          x.moveTo(gx, y);
          x.bezierCurveTo(gx + d1, y + len * 0.33, gx + d2, y + len * 0.66, gx + d3, y + len);
          x.stroke();
        }
      }
    }
    x.globalAlpha = 0.4;
    x.fillStyle = "#8E7A5E";
    for (const y of cuts) for (const yy of [y, y - S]) x.fillRect(x0, yy, plankW, 0.11 * ppi);
    x.restore();
    x.globalAlpha = 0.42;
    x.fillStyle = "#8E7A5E";
    x.fillRect(x0, 0, 0.11 * ppi, S);
    x.globalAlpha = 1;
  }
  return { color: c, tileIn };
}

/** Brushed steel: fine straight lines along the photo's height, a hair apart in tone. */
function brushedCanvas(): HTMLCanvasElement {
  const c = canvas(512, 4);
  const x = c.getContext("2d")!;
  const rnd = seeded(5);
  let soft = 0;
  for (let i = 0; i < 512; i++) {
    soft = soft * 0.86 + (rnd() - 0.5) * 0.14;
    const v = Math.round(246 + 24 * soft + (rnd() - 0.5) * 7);
    x.fillStyle = `rgb(${v},${v},${v})`;
    x.fillRect(i, 0, 1, 4);
  }
  return c;
}

/** Light from a hidden strip: full at the strip (the picture's top edge), gone toward the other side and softer at both ends. */
function glowCanvas(): HTMLCanvasElement {
  const [W, H] = [64, 64];
  const c = canvas(W, H);
  const x = c.getContext("2d", { willReadFrequently: true })!;
  const img = x.createImageData(W, H);
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const d = (j + 0.5) / H;
      const e = Math.min(i + 0.5, W - i - 0.5) / W;
      const v = 255 * (Math.exp(-3.1 * d) - Math.exp(-3.1)) * 1.05 * Math.min(1, 0.35 + e * 5);
      const k = (j * W + i) * 4;
      img.data[k] = img.data[k + 1] = img.data[k + 2] = v;
      img.data[k + 3] = 255;
    }
  x.putImageData(img, 0, 0);
  return c;
}

/** Daylight outside a window, far out of focus: pale sky, a soft hint of green below. */
function outsideCanvas(): HTMLCanvasElement {
  const c = canvas(64, 128);
  const x = c.getContext("2d")!;
  const g = x.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, "#F4F8FB");
  g.addColorStop(0.55, "#F6F7F5");
  g.addColorStop(0.8, "#E3E8DC");
  g.addColorStop(1, "#D3DAC9");
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 128);
  return c;
}

/**
 * Walls and the floor take the light but throw no shadow, so the shadows on them can be blurred
 * `by` times wider than on a cabinet without leaks: soft falloff instead of the faint streaks that
 * many averaged shadow edges leave on a large even surface.
 */
function softShadows<M extends THREE.Material>(m: M, by: { value: number }): M {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.shadowBlur = by;
    sh.fragmentShader = `uniform float shadowBlur;\n${sh.fragmentShader.replace("#include <lights_fragment_begin>", THREE.ShaderChunk.lights_fragment_begin.replace(/directionalLightShadow\.shadowRadius/g, "$& * shadowBlur"))}`;
  };
  return m;
}

/**
 * Vertex colors darken a front's edges (see shadeEdges). The shade also dims the specular
 * there: a reveal's edges and eased corners must not glint, or a 1/8 in seam breaks into a
 * dotted line of highlights at phone size.
 */
export function edgeShaded(m: THREE.MeshPhysicalMaterial) {
  m.vertexColors = true;
  m.onBeforeCompile = (sh) => {
    // the supplier photo already holds the panel's own soft sheen: take the sheen we add (about 1%) out of it
    sh.fragmentShader = sh.fragmentShader.replace("#include <color_fragment>", "diffuseColor.rgb = max(vec3(0.0), diffuseColor.rgb - 0.0105);\n#include <color_fragment>").replace(
      "#include <aomap_fragment>",
      `#include <aomap_fragment>
#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
  float edgeShade = vColor.r * vColor.r;
  reflectedLight.directSpecular *= edgeShade;
  reflectedLight.indirectSpecular *= edgeShade;
  #ifdef USE_CLEARCOAT
    clearcoatSpecularDirect *= edgeShade;
    clearcoatSpecularIndirect *= edgeShade;
  #endif
#endif`,
    );
  };
  m.customProgramCacheKey = () => "edge-shaded";
}

// ---------------------------------------------------------------- library

export interface LibOpts {
  /** Longest texture side for photos (1024 on phones). */
  maxTexture: number;
  anisotropy: number;
  /** Show our own small photo first (the website), then the supplier's. */
  firstLooks?: boolean;
}

function tex(src: HTMLCanvasElement, color: boolean, opts: LibOpts, tile: [number, number], mirrored = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(src);
  // wood: mirrored tiling hides the photo's seams like book-matched panels. Stone is never
  // mirrored (a mirrored vein reads fake): each slab takes its own random window of the photo.
  t.wrapS = t.wrapT = mirrored ? THREE.MirroredRepeatWrapping : THREE.RepeatWrapping;
  t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = opts.anisotropy;
  t.repeat.set(1 / tile[0], 1 / tile[1]);
  t.needsUpdate = true;
  return t;
}

/** Physical size of a supplier photo, from its shape. */
export function photoTile(kind: "panel" | "stone" | "mineral" | "paint", w: number, h: number): [number, number] {
  const a = w / Math.max(1, h);
  if (kind === "stone" || kind === "mineral") {
    if (a >= 1.5) return [120, 120 / a]; // a whole slab photo
    // slices of agate and quartz set side by side: 4 to 6 in each, as in the whole slab photos of Grey Agate and Crystal
    if (kind === "mineral") return a <= 0.67 ? [120 * a, 120] : [28, 28 / a]; // a slab photographed standing up is a whole slab too
    return [48, 48 / a]; // a close-up of the slab
  }
  if (a <= 0.62) return [44, 44 / a]; // a full veneer sheet, 44 x 110 in
  if (a >= 1.6) return [48, 48 / a];
  return [24, 24 / a]; // a 24 in chip
}

/**
 * How much of a stone one piece may be cut from. Most photos are one slab, so a longer piece shows
 * the photo enlarged rather than repeated. A close-up of agate or quartz slices is a pattern:
 * it repeats at its real size (see seamless.ts for how the copies meet).
 */
export function stoneSheet(kind: "panel" | "stone" | "mineral" | "paint", tile: [number, number]): [number, number] {
  return repeats(kind, tile) ? [tile[0] * 12, tile[1] * 4] : tile;
}
const repeats = (kind: string, tile: [number, number]) => kind === "mineral" && Math.max(...tile) < 60;

/** A stone's photo and its size in inches; a pattern's copies are made to meet with no line. */
function stonePhoto(kind: "panel" | "stone" | "mineral", cv: HTMLCanvasElement): { cv: HTMLCanvasElement; tile: [number, number] } {
  const tile = photoTile(kind, cv.width, cv.height);
  const g = repeats(kind, tile) ? cv.getContext("2d") : null;
  if (!g) return { cv, tile };
  const { width: w, height: h } = cv;
  const s = seamless(g.getImageData(0, 0, w, h).data, w, h, Math.round(Math.min(w, h) * 0.16));
  const out = document.createElement("canvas");
  out.width = s.w;
  out.height = s.h;
  const o = out.getContext("2d");
  if (!o) return { cv, tile };
  const img = o.createImageData(s.w, s.h);
  img.data.set(s.px);
  o.putImageData(img, 0, 0);
  return { cv: out, tile: [(tile[0] * s.w) / w, (tile[1] * s.h) / h] };
}

export class MaterialLib {
  private surfaces = new Map<string, Surface>();
  private used = new Map<string, number>();
  private shared = new Map<string, THREE.Material>();
  private textures = new Set<THREE.Texture>();
  private tick = 0;
  private room: THREE.Texture | null = null;
  private steel: THREE.Texture | null = null;
  private top = 1.3;
  constructor(private opts: LibOpts) {}

  /** Door / panel finish ("tafisa-...", "shinnoki-...", "paint:navy"). */
  front(id: string): Surface {
    return this.surface(`front:${id}`, () => this.makeFront(id));
  }

  /** Countertop ("raphael-...", "none", "own"). */
  stone(id: string): Surface {
    return this.surface(`stone:${id}`, () => this.makeStone(id));
  }

  private surface(key: string, make: () => Surface): Surface {
    this.used.set(key, ++this.tick);
    let s = this.surfaces.get(key);
    if (!s) {
      s = make();
      this.surfaces.set(key, s);
      this.evict();
    }
    return s;
  }

  /** Keep at most 8 finishes in memory; drop the least recently used. */
  private evict() {
    if (this.surfaces.size <= 8) return;
    const oldest = [...this.used.entries()].sort((a, b) => a[1] - b[1]).slice(0, this.surfaces.size - 8);
    for (const [key] of oldest) {
      const s = this.surfaces.get(key);
      if (!s) continue;
      for (const t of [s.mat.map, s.mat.normalMap, s.mat.roughnessMap]) if (t) {
        t.dispose();
        this.textures.delete(t);
      }
      this.drop(s);
      this.surfaces.delete(key);
      this.used.delete(key);
    }
  }

  private physical(p: Preset, color: string): THREE.MeshPhysicalMaterial {
    const m = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(color),
      roughness: p.roughness,
      metalness: p.metalness,
      clearcoat: p.clearcoat,
      clearcoatRoughness: p.clearcoatRoughness,
      specularIntensity: p.specular ?? 0.3,
    });
    return m;
  }

  private applyPhoto(s: Surface, p: Preset, src: HTMLCanvasElement, tile: [number, number], kind: "panel" | "stone" | "mineral" = "panel") {
    const m = s.mat;
    const old = [m.map, m.normalMap, m.roughnessMap];
    const mirrored = !s.stone;
    const map = tex(src, true, this.opts, tile, mirrored);
    this.textures.add(map);
    m.map = map;
    m.color.set(0xffffff);
    if (p.normalScale > 0) {
      const n = tex(reliefCanvas(src, p.normalStrength), false, this.opts, tile, mirrored);
      this.textures.add(n);
      m.normalMap = n;
      m.normalScale.set(p.normalScale, p.normalScale);
    }
    if (p.span && p.span > 0) {
      const r = tex(roughnessCanvas(src, p.roughness, p.span), false, this.opts, tile, mirrored);
      this.textures.add(r);
      m.roughnessMap = r;
      m.roughness = 1;
    }
    s.tile = stoneSheet(kind, tile);
    if (s.stone) this.settle(s, p);
    m.needsUpdate = true;
    for (const t of old) if (t) {
      t.dispose();
      this.textures.delete(t);
    }
  }

  /** Puts a finish's photo on: our own small one at once, then the supplier's. */
  private dress(s: Surface, p: Preset, info: FinishInfo, fallback: () => void) {
    const kind = !s.stone ? "panel" : info.category === "Mineral Stone" ? "mineral" : "stone";
    const wear = (cv: HTMLCanvasElement) => {
      const a = avgColor(cv);
      s.avg = a.hex;
      s.luminance = a.lum;
      const photo = info.size ? { cv, tile: info.size } : stonePhoto(kind, cv);
      this.applyPhoto(s, p, photo.cv, photo.tile, kind);
      s.source = "photo";
    };
    const first = this.opts.firstLooks ? firstLookUrl(info) : undefined;
    const quick = first ? firstMaterialPhoto([first], this.opts.maxTexture, 1).then((cv) => (wear(cv), true)).catch(() => false) : Promise.resolve(false);
    const full = pickPhoto(photoPicks(info).map((x) => ({ ...x, url: this.photoUrl(x.url) })), this.opts.maxTexture);
    full.catch(() => undefined); // it is waited for below
    s.sharp = quick.then(async (small) => {
      const cv = await full.catch(() => null);
      if (this.surfaces.get(`${s.stone ? "stone" : "front"}:${s.id}`) !== s) return false;
      if (cv) wear(cv);
      else if (!small) fallback();
      return small && !!cv;
    });
    s.ready = quick.then((small) => (small ? undefined : s.sharp.then(() => undefined)));
  }

  /** A stone's color and sheen once it is known (its photo is in, or it is one plain color). */
  private settle(s: Surface, p: Preset) {
    s.base = s.mat.color.clone();
    s.mat.specularIntensity = stoneSheen(p.specular ?? 0.45, s.luminance);
    for (const m of Object.values(s.shaded ?? {})) m.copy(s.mat);
    this.lightStone(s);
  }

  /**
   * Countertops and the floor face the ceiling and catch more light than doors (`top` times as
   * much, see light.ts): a stone's color gives that back, so the top shows the color of its slab.
   * `sheltered`: the wall cabinets hang over the counters (the plan view leaves them out).
   */
  lightTops(top: number, sheltered: boolean) {
    this.top = top;
    this.sheltered = sheltered;
    for (const s of this.surfaces.values()) if (s.stone) this.lightStone(s);
  }
  private sheltered = true;
  private lightStone(s: Surface) {
    if (!s.base) return;
    const open = TOP_MATCH / this.top;
    s.mat.color.copy(s.base).multiplyScalar(open);
    s.shaded?.under?.color.copy(s.base).multiplyScalar(this.sheltered ? open * UNDER_MATCH : open);
    s.shaded?.splash?.color.copy(s.base).multiplyScalar(SPLASH_MATCH);
  }

  /** The chosen stone in the shade of wall cabinets: the counter under them, the splash between. Same photo, same maps. */
  shaded(s: Surface, where: "under" | "splash"): THREE.MeshPhysicalMaterial {
    const all = (s.shaded ??= {});
    let m = all[where];
    if (!m) {
      m = all[where] = s.mat.clone();
      m.name = `${s.mat.name}:${where}`;
      this.lightStone(s);
    }
    return m;
  }

  /** Our own copy of a supplier photo. A phone (1024 px photos) never takes one too big to open: it gets the small one then. */
  private photoUrl(u: string): string {
    const url = swatchUrl(u, this.opts.maxTexture)!;
    return this.opts.maxTexture < 2048 && url.startsWith("/swatch?") ? `${url}&max=5000` : url;
  }

  private makeFront(id: string): Surface {
    const info = lookupFinish(id);
    const p = panelPreset(info);
    const hex = info?.hex || (info?.kind === "paint" ? "#EEEAE2" : "#C9B79C");
    const s: Surface = {
      id,
      mat: this.physical(p, hex),
      tile: [24, 24],
      ready: Promise.resolve(),
      sharp: Promise.resolve(false),
      source: "color",
      info,
      avg: hex,
      woodgrain: !!info?.woodgrain,
      luminance: lumOf(hex),
    };
    s.mat.name = `front:${id}`;
    // fronts darken their own edges (the shadow inside a reveal) through vertex colors
    edgeShaded(s.mat);
    if (!info || info.kind === "paint") return s;
    const fallback = () => {
      if (info.woodgrain) {
        const cv = woodCanvas(hex, hashString(id));
        this.applyPhoto(s, { ...p, normalStrength: 1.2 }, cv, [24, 24]);
        s.source = "procedural";
      }
    };
    if (info.realPhoto) this.dress(s, p, info, fallback);
    else fallback();
    return s;
  }

  private makeStone(id: string): Surface {
    const plain = id === "none" || id === "own" || !id;
    const info = plain ? undefined : lookupFinish(id);
    const p = info ? stonePreset(info) : STONE.solid;
    const hex = info?.hex || (plain ? "#E4E0D8" : "#E8E6E1");
    const s: Surface = {
      id,
      mat: this.physical(p, hex),
      tile: [120, 60],
      ready: Promise.resolve(),
      sharp: Promise.resolve(false),
      source: "color",
      info,
      avg: hex,
      woodgrain: false,
      luminance: lumOf(hex),
      stone: true,
    };
    s.mat.name = `stone:${id}`;
    this.settle(s, p);
    if (!info) return s;
    const fallback = () => {
      const cv = stoneCanvas(hex, hashString(id));
      this.applyPhoto(s, p, cv, [120, 60]);
      s.source = "procedural";
    };
    if (info.realPhoto) this.dress(s, p, info, fallback);
    else fallback();
    return s;
  }

  /** Handle metal. Push to open returns null (no handles). */
  hardware(style: HardwareStyle): THREE.Material | null {
    if (style === "push") return null;
    return this.common(`hw:${style}`);
  }

  /** Faucet finish: follows the handles; steel when there are none. */
  faucet(style: HardwareStyle): THREE.Material {
    return this.common(`hw:${style === "push" ? "steel" : style}`);
  }

  /** How much softer shadows are on walls and the floor: less in a single picture, where the blur shows as grain. */
  softFor(average: boolean) {
    this.shadowBlur.value = average ? 9 : 2;
  }
  private shadowBlur = { value: 9 };

  /** Metal and glass mirror their own picture of the room at their own strength; everything else takes the scene's soft one. */
  setRoom(room: THREE.Texture, steel: THREE.Texture) {
    this.room = room;
    this.steel = steel;
    for (const [name, m] of this.shared) this.mirrorRoom(name, m);
  }
  /** No picture of the room to mirror: metal is painted instead of black. */
  noMirrors() {
    this.plainMetal = true;
  }
  private plainMetal = false;
  private mirrorRoom(name: string, m: THREE.Material) {
    const p = m as THREE.MeshPhysicalMaterial;
    if (this.plainMetal && p.isMeshStandardMaterial) p.metalness = Math.min(p.metalness, 0.25);
    if (this.plainMetal) return;
    if (!p.isMeshStandardMaterial || (p.metalness < 0.3 && !(p.clearcoat > 0.9))) return;
    p.envMap = name.startsWith("stainless") || name === "floor" ? this.steel : this.room;
    p.needsUpdate = true;
  }

  /**
   * Light from a hidden strip on the surface behind it: added light in that surface's own color,
   * so wood stays wood. The plane it goes on sits a hair in front, its top edge at the strip.
   */
  glow(name: "counter" | "front", s: Surface, strength: number): THREE.Material {
    const m = this.common(`glow:${name}`) as THREE.MeshBasicMaterial;
    m.color.set(s.avg).multiply(new THREE.Color().setRGB(1, 0.93, 0.82)).multiplyScalar(strength);
    return m;
  }

  /** Shared materials by name. */
  common(name: string): THREE.Material {
    let m = this.shared.get(name);
    if (m) return m;
    m = this.makeCommon(name);
    m.name = name;
    this.mirrorRoom(name, m);
    this.shared.set(name, m);
    return m;
  }

  private texture(src: HTMLCanvasElement, tile: [number, number] = [1, 1]): THREE.CanvasTexture {
    const t = tex(src, true, this.opts, tile);
    this.textures.add(t);
    return t;
  }

  private makeCommon(name: string): THREE.Material {
    const P = (o: THREE.MeshPhysicalMaterialParameters) => new THREE.MeshPhysicalMaterial(o);
    switch (name) {
      // on metal, envMapIntensity is how bright its mirrored room is (see setRoom)
      case "hw:brass":
        return P({ color: "#B99A69", metalness: 1, roughness: 0.24, envMapIntensity: 0.72 });
      case "hw:black":
        return P({ color: "#181818", metalness: 0.2, roughness: 0.46, specularIntensity: 0.6 });
      case "hw:steel":
        return P({ color: "#CFCFCD", metalness: 1, roughness: 0.28, envMapIntensity: 0.85 });
      case "reveal":
        // the carcass face behind the fronts: the 1/8 in reveals read as shadow lines
        return P({ color: "#2A2520", roughness: 0.92, specularIntensity: 0.1 });
      case "toe":
        return P({ color: "#2E2B28", roughness: 0.85, specularIntensity: 0.2 });
      case "stainless":
        return P({ color: "#CDCDCB", map: this.texture(brushedCanvas(), [14, 14]), metalness: 1, roughness: 0.36, envMapIntensity: 0.72 });
      case "stainless-dark":
        return P({ color: "#8E9092", metalness: 1, roughness: 0.42, envMapIntensity: 0.6 });
      case "black-glass":
        return P({ color: "#0B0C0D", metalness: 0, roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 0.55 });
      case "cast-iron":
        return P({ color: "#1A1A1A", roughness: 0.62, specularIntensity: 0.5 });
      case "porcelain":
        return P({ color: "#F4F3F0", roughness: 0.18, clearcoat: 0.6, clearcoatRoughness: 0.06 });
      case "mirror":
        return P({ color: "#DCE2E0", metalness: 1, roughness: 0.02, envMapIntensity: 0.9 });
      case "wall":
        // a white room lights its own shaded walls: part of the light is the same on every wall
        return softShadows(new THREE.MeshStandardMaterial({ color: "#C9C6C0", roughness: 0.95, emissive: new THREE.Color("#8F8D88"), emissiveIntensity: 1, vertexColors: true }), this.shadowBlur);
      case "trim":
        return new THREE.MeshStandardMaterial({ color: "#D6D4CF", roughness: 0.6, emissive: new THREE.Color("#7F7D79"), emissiveIntensity: 1 });
      case "ceiling":
        // faces down, away from every light: what it shows is the light bounced off the floor
        return new THREE.MeshStandardMaterial({ color: "#B9B7B2", roughness: 0.95, emissive: new THREE.Color("#DAD8D3"), emissiveIntensity: 1 });
      case "wall-cap":
        return new THREE.MeshStandardMaterial({ color: "#6F6A62", roughness: 0.95 });
      case "surround":
        // the plan view's paper around the room (unlit, so it matches the studio backdrop)
        return new THREE.MeshBasicMaterial({ color: "#E7E3DC", fog: false, toneMapped: false });
      case "floor": {
        const f = oakFloorCanvas(Math.min(2048, this.opts.maxTexture * 2));
        const map = this.texture(f.color, [f.tileIn, f.tileIn]);
        map.wrapS = map.wrapT = THREE.RepeatWrapping;
        return softShadows(P({ map, roughness: 0.5, specularIntensity: 0.45 }), this.shadowBlur);
      }
      case "outside":
        return new THREE.MeshBasicMaterial({ map: this.texture(outsideCanvas()), color: new THREE.Color().setRGB(1.25, 1.25, 1.25), fog: false });
      case "glow:counter":
      case "glow:front":
        return new THREE.MeshBasicMaterial({ map: this.texture(glowCanvas()), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false });
      case "lamp":
        // a lit bulb or LED strip, seen directly
        return new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(1.9, 1.72, 1.42), fog: false });
      case "drain":
        return P({ color: "#3A3B3C", metalness: 1, roughness: 0.4 });
      case "ceramic":
        return P({ color: "#F1EDE6", roughness: 0.32, clearcoat: 0.6, clearcoatRoughness: 0.2 });
      case "ceramic-dark":
        return P({ color: "#4A4642", roughness: 0.4, clearcoat: 0.5, clearcoatRoughness: 0.25 });
      case "oak-prop":
        return P({ color: "#B98F62", roughness: 0.55, specularIntensity: 0.5 });
      case "stool-seat":
        return P({ color: "#4A3F36", roughness: 0.55, sheen: 0.25, sheenRoughness: 0.6, sheenColor: new THREE.Color("#7A6A5C"), clearcoat: 0.15, clearcoatRoughness: 0.45 });
      case "leather":
        return P({ color: "#4A3224", roughness: 0.5, sheen: 0.3, sheenRoughness: 0.6, sheenColor: new THREE.Color("#8C6A52"), clearcoat: 0.25, clearcoatRoughness: 0.4 });
      case "glass":
        return P({ color: "#DDE6E4", roughness: 0.05, metalness: 0, transmission: 0, transparent: true, opacity: 0.35, depthWrite: false });
      case "bottle-green":
        return P({ color: "#2E3B2F", roughness: 0.08, clearcoat: 1, envMapIntensity: 0.6 });
      case "bottle-amber":
        return P({ color: "#6B3F1D", roughness: 0.08, clearcoat: 1, envMapIntensity: 0.6 });
      case "bottle-clear":
        return P({ color: "#8E9B93", roughness: 0.05, clearcoat: 1, envMapIntensity: 0.6 });
      case "tv":
        return P({ color: "#0A0A0B", roughness: 0.3, specularIntensity: 0.5 });
      case "cushion":
        return P({ color: "#BFB4A2", roughness: 0.95, specularIntensity: 0.2 });
      case "plant":
        return P({ color: "#5E6B4E", roughness: 0.7 });
      default:
        if (name.startsWith("fabric:")) {
          const c = name.slice(7);
          return P({ color: c, roughness: 0.92, sheen: 0.7, sheenRoughness: 0.65, sheenColor: new THREE.Color(c).lerp(new THREE.Color("#ffffff"), 0.4) });
        }
        if (name.startsWith("matte:")) return P({ color: name.slice(6), roughness: 0.8 });
        return P({ color: "#cccccc", roughness: 0.6 });
    }
  }

  private drop(s: Surface) {
    for (const m of [s.mat, ...Object.values(s.shaded ?? {})]) m.dispose();
  }

  dispose() {
    for (const s of this.surfaces.values()) this.drop(s);
    for (const m of this.shared.values()) m.dispose();
    for (const t of this.textures) t.dispose();
    this.surfaces.clear();
    this.shared.clear();
    this.textures.clear();
    this.used.clear();
  }
}

function lumOf(hex: string) {
  const n = parseInt(hex.replace("#", "").slice(0, 6), 16);
  if (Number.isNaN(n)) return 0.5;
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
}
