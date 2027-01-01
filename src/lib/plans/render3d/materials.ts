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
import { lookupFinish, swatchUrl, type FinishInfo } from "@/lib/plans/finishLookup";
import type { HardwareStyle } from "@plans/types.ts";
import { seeded, hashString } from "./geom";

export interface Surface {
  id: string;
  mat: THREE.MeshPhysicalMaterial;
  /** Photo size in inches (u, v). */
  tile: [number, number];
  /** Resolves when the photo is on the material (or the fallback is in place). */
  ready: Promise<void>;
  /** "photo" when the supplier photo loaded. */
  source: "photo" | "procedural" | "color";
  info?: FinishInfo;
  /** Average color, "#rrggbb". */
  avg: string;
  /** Wood look: grain direction matters. */
  woodgrain: boolean;
  /** Light or dark (drives the reveal color). */
  luminance: number;
  /** A countertop (stone photos repeat without mirroring). */
  stone?: boolean;
}

interface Preset {
  roughness: number;
  clearcoat: number;
  clearcoatRoughness: number;
  normalScale: number;
  normalStrength: number;
  envMapIntensity: number;
  metalness: number;
  sheen?: number;
  /** Roughness map window (0 = flat roughness). */
  span?: number;
}

const PANEL: Record<string, Preset> = {
  // Tafisa / Egger melamine: low sheen with a fine embossed texture
  tfl: { roughness: 0.56, clearcoat: 0.12, clearcoatRoughness: 0.5, normalScale: 0.18, normalStrength: 1.6, envMapIntensity: 0.75, metalness: 0, span: 0.1 },
  egger: { roughness: 0.56, clearcoat: 0.12, clearcoatRoughness: 0.5, normalScale: 0.2, normalStrength: 1.7, envMapIntensity: 0.75, metalness: 0, span: 0.1 },
  hpl: { roughness: 0.6, clearcoat: 0.08, clearcoatRoughness: 0.55, normalScale: 0.14, normalStrength: 1.5, envMapIntensity: 0.7, metalness: 0, span: 0.08 },
  // AGT acrylic: high gloss
  acrylic: { roughness: 0.07, clearcoat: 1, clearcoatRoughness: 0.04, normalScale: 0.02, normalStrength: 1.1, envMapIntensity: 1.3, metalness: 0, span: 0 },
  // Shinnoki veneer: matte lacquer, open pores
  veneer: { roughness: 0.5, clearcoat: 0.3, clearcoatRoughness: 0.42, normalScale: 0.38, normalStrength: 2.6, envMapIntensity: 0.85, metalness: 0, sheen: 0.22, span: 0.16 },
  // satin paint
  paint: { roughness: 0.42, clearcoat: 0.18, clearcoatRoughness: 0.35, normalScale: 0, normalStrength: 0, envMapIntensity: 0.85, metalness: 0 },
  super_matte: { roughness: 0.78, clearcoat: 0, clearcoatRoughness: 0.8, normalScale: 0.08, normalStrength: 1.2, envMapIntensity: 0.55, metalness: 0, span: 0.06 },
  high_gloss: { roughness: 0.07, clearcoat: 1, clearcoatRoughness: 0.04, normalScale: 0.02, normalStrength: 1.1, envMapIntensity: 1.3, metalness: 0, span: 0 },
};

const STONE: Record<string, Preset> = {
  quartz: { roughness: 0.2, clearcoat: 0.45, clearcoatRoughness: 0.08, normalScale: 0.05, normalStrength: 1.6, envMapIntensity: 0.85, metalness: 0, span: 0.04 },
  honed: { roughness: 0.55, clearcoat: 0.1, clearcoatRoughness: 0.5, normalScale: 0.12, normalStrength: 1.8, envMapIntensity: 0.7, metalness: 0, span: 0.06 },
  solid: { roughness: 0.45, clearcoat: 0.2, clearcoatRoughness: 0.4, normalScale: 0, normalStrength: 0, envMapIntensity: 0.8, metalness: 0 },
};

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
      const img = await loadImage(u);
      const cv = fitCanvas(img, maxSide);
      if (blockSpread(cv) <= limit) return cv;
    } catch {
      // try the next one
    }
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

/** Mid oak plank floor (about #9C7A55), 96 in square per tile. */
function oakFloorCanvas(): { color: HTMLCanvasElement; tileIn: number } {
  const S = 1024;
  const tileIn = 96;
  const ppi = S / tileIn;
  const c = canvas(S, S);
  const x = c.getContext("2d")!;
  const rnd = seeded(7);
  x.fillStyle = "#9C7A55";
  x.fillRect(0, 0, S, S);
  const plankW = 7.5 * ppi;
  const tones = ["#A3825C", "#987551", "#A88A63", "#8F6E4A", "#9D7B56", "#A4855F"];
  for (let col = 0; col * plankW < S; col++) {
    let y = -rnd() * 60 * ppi;
    while (y < S) {
      const len = (40 + rnd() * 50) * ppi;
      const tone = tones[Math.floor(rnd() * tones.length)];
      const x0 = col * plankW;
      x.fillStyle = tone;
      x.fillRect(x0, y, plankW, len);
      // grain
      for (let k = 0; k < 14; k++) {
        const gx = x0 + rnd() * plankW;
        x.strokeStyle = shade(tone, -26);
        x.globalAlpha = 0.18 + rnd() * 0.2;
        x.lineWidth = 0.6 + rnd() * 1.1;
        x.beginPath();
        x.moveTo(gx, y);
        x.bezierCurveTo(gx + (rnd() - 0.5) * 6, y + len * 0.33, gx + (rnd() - 0.5) * 6, y + len * 0.66, gx + (rnd() - 0.5) * 4, y + len);
        x.stroke();
      }
      x.globalAlpha = 0.5;
      x.fillStyle = "#7A5F42";
      x.fillRect(x0, y, plankW, 1.2); // butt joint
      x.globalAlpha = 1;
      y += len;
    }
    x.globalAlpha = 0.45;
    x.fillStyle = "#765C40";
    x.fillRect(col * plankW, 0, 1.2, S); // long seam
    x.globalAlpha = 1;
  }
  return { color: c, tileIn };
}

/**
 * Vertex colors darken a front's edges (see shadeEdges). The shade also dims the specular
 * there: a reveal's edges and eased corners must not glint, or a 1/8 in seam breaks into a
 * dotted line of highlights at phone size.
 */
export function edgeShaded(m: THREE.MeshPhysicalMaterial) {
  m.vertexColors = true;
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace(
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

/** The glass sheen laid over a mirror (white light in the alpha, a cool tint on the edges). */
function sheenCanvas(): HTMLCanvasElement {
  const S = 256;
  const c = canvas(S, S);
  const x = c.getContext("2d")!;
  // soft sky: brighter toward the top of the glass, a cool shade toward the bottom
  const sky = x.createLinearGradient(0, 0, 0, S);
  sky.addColorStop(0, "rgba(255,255,255,0.3)");
  sky.addColorStop(0.45, "rgba(236,244,244,0.08)");
  sky.addColorStop(1, "rgba(84,104,104,0.2)");
  x.fillStyle = sky;
  x.fillRect(0, 0, S, S);
  // two diagonal streaks of light across the glass
  const streak = (at: number, width: number, alpha: number) => {
    x.save();
    x.translate(S / 2, S / 2);
    x.rotate(-Math.PI / 5);
    const g = x.createLinearGradient(at - width, 0, at + width, 0);
    g.addColorStop(0, "rgba(255,255,255,0)");
    g.addColorStop(0.5, `rgba(255,255,255,${alpha})`);
    g.addColorStop(1, "rgba(255,255,255,0)");
    x.fillStyle = g;
    x.fillRect(-S, -S, 2 * S, 2 * S);
    x.restore();
  };
  streak(-S * 0.2, S * 0.17, 0.34);
  streak(S * 0.02, S * 0.03, 0.22);
  streak(S * 0.32, S * 0.1, 0.14);
  // the cut edge of the glass: a thin cool line just inside the frame
  x.strokeStyle = "rgba(214,232,228,0.55)";
  x.lineWidth = 3;
  x.strokeRect(1.5, 1.5, S - 3, S - 3);
  return c;
}

// ---------------------------------------------------------------- library

export interface LibOpts {
  /** Longest texture side for photos (1024 on phones). */
  maxTexture: number;
  anisotropy: number;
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
export function photoTile(kind: "panel" | "stone" | "paint", w: number, h: number): [number, number] {
  const a = w / Math.max(1, h);
  if (kind === "stone") {
    if (a >= 1.5) return [120, 120 / a]; // a whole slab photo
    return [48, 48 / a]; // a close-up of the slab
  }
  if (a <= 0.62) return [48, 48 / a]; // a full veneer leaf / sheet
  if (a >= 1.6) return [48, 48 / a];
  return [24, 24 / a]; // a 24 in chip
}

export class MaterialLib {
  private surfaces = new Map<string, Surface>();
  private used = new Map<string, number>();
  private shared = new Map<string, THREE.Material>();
  private textures = new Set<THREE.Texture>();
  private tick = 0;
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
      s.mat.dispose();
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
      envMapIntensity: p.envMapIntensity,
    });
    if (p.sheen) {
      m.sheen = p.sheen;
      m.sheenRoughness = 0.75;
      m.sheenColor = new THREE.Color(color);
    }
    return m;
  }

  private applyPhoto(s: Surface, p: Preset, src: HTMLCanvasElement, tile: [number, number]) {
    const m = s.mat;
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
    if (m.sheen) m.sheenColor = new THREE.Color(s.avg);
    s.tile = tile;
    m.needsUpdate = true;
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
    const urls = [...new Set([info.image, info.thumb].filter(Boolean))].map((u) => swatchUrl(u, this.opts.maxTexture));
    const fallback = () => {
      if (info.woodgrain) {
        const cv = woodCanvas(hex, hashString(id));
        this.applyPhoto(s, { ...p, normalStrength: 1.2 }, cv, [24, 24]);
        s.source = "procedural";
      }
    };
    s.ready = !urls.length
      ? Promise.resolve(fallback())
      : firstMaterialPhoto(urls, this.opts.maxTexture, 0.14)
          .then((cv) => {
            const a = avgColor(cv);
            s.avg = a.hex;
            s.luminance = a.lum;
            this.applyPhoto(s, p, cv, photoTile("panel", cv.width, cv.height));
            s.source = "photo";
          })
          .catch(fallback);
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
      source: "color",
      info,
      avg: hex,
      woodgrain: false,
      luminance: lumOf(hex),
      stone: true,
    };
    s.mat.name = `stone:${id}`;
    if (!info) return s;
    // Supplier "hiRes" stone images are sometimes room photos; the thumb is a close-up of the stone.
    const urls = [...new Set([info.thumb, info.image].filter(Boolean))].map((u) => swatchUrl(u, this.opts.maxTexture));
    const fallback = () => {
      const cv = stoneCanvas(hex, hashString(id));
      this.applyPhoto(s, p, cv, [120, 60]);
      s.source = "procedural";
    };
    s.ready = !urls.length
      ? Promise.resolve(fallback())
      : firstMaterialPhoto(urls, this.opts.maxTexture, 0.11)
          .then((cv) => {
            const a = avgColor(cv);
            s.avg = a.hex;
            s.luminance = a.lum;
            this.applyPhoto(s, p, cv, photoTile("stone", cv.width, cv.height));
            s.source = "photo";
          })
          .catch(fallback);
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

  /** Shared materials by name. */
  common(name: string): THREE.Material {
    let m = this.shared.get(name);
    if (m) return m;
    m = this.makeCommon(name);
    m.name = name;
    this.shared.set(name, m);
    return m;
  }

  private makeCommon(name: string): THREE.Material {
    const P = (o: THREE.MeshPhysicalMaterialParameters) => new THREE.MeshPhysicalMaterial(o);
    switch (name) {
      case "hw:brass":
        return P({ color: "#D4AF72", metalness: 1, roughness: 0.3, envMapIntensity: 1.25 });
      case "hw:black":
        return P({ color: "#1B1B1B", metalness: 0.35, roughness: 0.42, envMapIntensity: 0.9, clearcoat: 0.2, clearcoatRoughness: 0.4 });
      case "hw:steel":
        return P({ color: "#D2D4D6", metalness: 1, roughness: 0.26, envMapIntensity: 1.2 });
      case "reveal":
        // the carcass face behind the fronts: the 1/8 in reveals read as shadow lines
        return P({ color: "#2A2520", roughness: 0.92, envMapIntensity: 0.2 });
      case "toe":
        return P({ color: "#3A3632", roughness: 0.85, envMapIntensity: 0.3 });
      case "stainless":
        return P({ color: "#D9DBDD", metalness: 1, roughness: 0.3, envMapIntensity: 1.15 });
      case "stainless-dark":
        return P({ color: "#8E9194", metalness: 1, roughness: 0.42, envMapIntensity: 0.8 });
      case "black-glass":
        return P({ color: "#0C0D0E", metalness: 0, roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.1 });
      case "cast-iron":
        return P({ color: "#1A1A1A", metalness: 0.4, roughness: 0.62, envMapIntensity: 0.6 });
      case "porcelain":
        return P({ color: "#F6F4F0", roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 0.9 });
      case "mirror":
        return P({ color: "#EEF1F3", metalness: 1, roughness: 0.02, envMapIntensity: 1.25 });
      case "mirror-sheen": {
        // a faint sheen over the live reflection: brighter toward the top, two soft diagonal
        // streaks and a cool glint along the edges, so the glass reads as glass
        const map = new THREE.CanvasTexture(sheenCanvas());
        map.colorSpace = THREE.SRGBColorSpace;
        this.textures.add(map);
        return new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, fog: false, toneMapped: false });
      }
      case "wall":
        return new THREE.MeshStandardMaterial({ color: "#E6E1D8", roughness: 0.94, envMapIntensity: 0.45 });
      case "ceiling":
        // faces down, away from the key light: a little glow stands in for the light bounced off the floor
        return new THREE.MeshStandardMaterial({ color: "#F2EEE7", roughness: 0.9, envMapIntensity: 0.4, emissive: new THREE.Color("#F2EEE7"), emissiveIntensity: 0.32 });
      case "wall-cap":
        return new THREE.MeshStandardMaterial({ color: "#6F6A62", roughness: 0.95, envMapIntensity: 0.3 });
      case "surround":
        // the plan view's paper around the room (unlit, so it matches the studio backdrop)
        return new THREE.MeshBasicMaterial({ color: "#E7E3DC", fog: false, toneMapped: false });
      case "floor": {
        const f = oakFloorCanvas();
        const map = tex(f.color, true, this.opts, [f.tileIn, f.tileIn]);
        const n = tex(reliefCanvas(f.color, 1.4, 1024), false, this.opts, [f.tileIn, f.tileIn]);
        this.textures.add(map);
        this.textures.add(n);
        return new THREE.MeshPhysicalMaterial({
          map,
          normalMap: n,
          normalScale: new THREE.Vector2(0.25, 0.25),
          roughness: 0.55,
          clearcoat: 0.15,
          clearcoatRoughness: 0.4,
          envMapIntensity: 0.4,
        });
      }
      case "drain":
        return P({ color: "#3A3B3C", metalness: 1, roughness: 0.4 });
      case "ceramic":
        return P({ color: "#F1EDE6", roughness: 0.32, clearcoat: 0.6, clearcoatRoughness: 0.2, envMapIntensity: 0.8 });
      case "ceramic-dark":
        return P({ color: "#4A4642", roughness: 0.4, clearcoat: 0.5, clearcoatRoughness: 0.25 });
      case "oak-prop":
        return P({ color: "#C49A6C", roughness: 0.55, clearcoat: 0.2, envMapIntensity: 0.6 });
      case "stool-seat":
        return P({ color: "#4A3F36", roughness: 0.55, sheen: 0.25, sheenRoughness: 0.6, sheenColor: new THREE.Color("#7A6A5C"), clearcoat: 0.15, clearcoatRoughness: 0.45, envMapIntensity: 0.6 });
      case "leather":
        return P({ color: "#4A3224", roughness: 0.5, sheen: 0.3, sheenRoughness: 0.6, sheenColor: new THREE.Color("#8C6A52"), clearcoat: 0.25, clearcoatRoughness: 0.4, envMapIntensity: 0.7 });
      case "glass":
        return P({ color: "#DDE6E4", roughness: 0.05, metalness: 0, transmission: 0, transparent: true, opacity: 0.35, envMapIntensity: 1.2, depthWrite: false });
      case "bottle-green":
        return P({ color: "#2E3B2F", roughness: 0.08, clearcoat: 1, envMapIntensity: 1.1 });
      case "bottle-amber":
        return P({ color: "#6B3F1D", roughness: 0.08, clearcoat: 1, envMapIntensity: 1.1 });
      case "bottle-clear":
        return P({ color: "#8E9B93", roughness: 0.05, clearcoat: 1, envMapIntensity: 1.3 });
      case "tv":
        return P({ color: "#0A0A0B", roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 0.9 });
      case "cushion":
        return P({ color: "#D9D1C3", roughness: 0.9, sheen: 0.6, sheenRoughness: 0.7, sheenColor: new THREE.Color("#FFFFFF"), envMapIntensity: 0.5 });
      case "plant":
        return P({ color: "#5E6B4E", roughness: 0.7, envMapIntensity: 0.5 });
      default:
        if (name.startsWith("fabric:")) {
          const c = name.slice(7);
          return P({ color: c, roughness: 0.92, sheen: 0.7, sheenRoughness: 0.65, sheenColor: new THREE.Color(c).lerp(new THREE.Color("#ffffff"), 0.4), envMapIntensity: 0.45 });
        }
        if (name.startsWith("matte:")) return P({ color: name.slice(6), roughness: 0.8, envMapIntensity: 0.5 });
        return P({ color: "#cccccc", roughness: 0.6 });
    }
  }

  dispose() {
    for (const s of this.surfaces.values()) s.mat.dispose();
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
