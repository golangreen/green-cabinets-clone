// Materials of the bathroom. Wood, stone and wall photos are used at their true size.
import * as THREE from "three";
import { finishOf, photoOf, stoneOf, stonePhoto } from "../catalog";
import { firstMaterialPhoto, reliefCanvas, roughnessCanvas, stoneCanvas, woodCanvas } from "@/lib/plans/render3d/materials";
import { hashString, seeded } from "@/lib/plans/render3d/geom";
import type { MetalId, WallLook } from "../types";

export interface PhotoSurface {
  id: string;
  mat: THREE.MeshPhysicalMaterial;
  /** Inches the picture covers: across it, and along its height (the grain). */
  size: [number, number];
  ready: Promise<void>;
  source: "photo" | "drawn" | "color";
  avg: THREE.Color;
}

export interface SurfaceOpts {
  maxTexture: number;
  anisotropy: number;
}

/**
 * Light bounced around the room reaches a surface evenly (BOUNCE), while shiny surfaces mirror the
 * room at full strength. Three ties the two together, so the even part is scaled in the shader.
 */
export const BOUNCE = { value: 0.25 };
export function roomLit<T extends THREE.MeshPhysicalMaterial>(m: T, env: THREE.Texture, mirror = 1): T {
  m.envMap = env;
  m.envMapIntensity = mirror;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.bounce = BOUNCE;
    sh.fragmentShader = `uniform float bounce;\n${sh.fragmentShader.replace("#include <lights_fragment_maps>", THREE.ShaderChunk.lights_fragment_maps.replace("iblIrradiance += getIBLIrradiance( geometryNormal );", "iblIrradiance += getIBLIrradiance( geometryNormal ) * bounce / max( envMapIntensity, 0.001 );"))}`;
  };
  m.customProgramCacheKey = () => "room-lit";
  return m;
}

/** Grain is stretched along its length: a 24 in chip then runs 48 in before it repeats, which no eye can tell. */
const GRAIN_STRETCH = 2;

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

function averageLinear(src: HTMLCanvasElement): THREE.Color {
  const c = canvas(64, 64);
  const x = c.getContext("2d", { willReadFrequently: true })!;
  x.imageSmoothingQuality = "high";
  x.drawImage(src, 0, 0, 64, 64);
  const d = x.getImageData(0, 0, 64, 64).data;
  const sum = [0, 0, 0];
  const lin = (v: number) => (v <= 10.31 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
  for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) sum[k] += lin(d[i + k]);
  const n = d.length / 4;
  return new THREE.Color().setRGB(sum[0] / n, sum[1] / n, sum[2] / n, THREE.LinearSRGBColorSpace);
}

export class Surfaces {
  private finishes = new Map<string, PhotoSurface>();
  private stones = new Map<string, PhotoSurface>();
  private plain = new Map<string, THREE.Material>();
  private textures = new Set<THREE.Texture>();

  constructor(private opts: SurfaceOpts, private env: THREE.Texture, private changed: () => void) {}

  /** The reflection map was rebuilt (the GPU came back): hang it on every material again. */
  setEnv(env: THREE.Texture) {
    this.env = env;
    const all = [...[...this.finishes.values(), ...this.stones.values()].map((s) => s.mat), ...this.plain.values()];
    for (const m of all) if ((m as THREE.MeshPhysicalMaterial).envMap) (m as THREE.MeshPhysicalMaterial).envMap = env;
  }

  private tex(src: HTMLCanvasElement, color: boolean, mirrored: boolean) {
    const t = new THREE.CanvasTexture(src);
    t.wrapS = t.wrapT = mirrored ? THREE.MirroredRepeatWrapping : THREE.RepeatWrapping;
    t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = this.opts.anisotropy;
    this.textures.add(t);
    return t;
  }

  private put(s: PhotoSurface, src: HTMLCanvasElement, o: { relief: number; rough: number; span: number; mirrored: boolean }) {
    const m = s.mat;
    for (const t of [m.map, m.normalMap, m.roughnessMap]) if (t) (t.dispose(), this.textures.delete(t));
    m.map = this.tex(src, true, o.mirrored);
    m.color.set(0xffffff);
    if (o.relief > 0) {
      m.normalMap = this.tex(reliefCanvas(src, 2, 1024), false, o.mirrored);
      m.normalScale.set(o.relief, o.relief);
    }
    m.roughnessMap = this.tex(roughnessCanvas(src, o.rough, o.span, 512), false, o.mirrored);
    m.roughness = 1;
    s.avg = averageLinear(src);
    if (m.name.startsWith("finish:")) this.sheen(s);
    m.needsUpdate = true;
  }

  /** The cabinet finish: the maker's photo at its true size, or one even color. */
  finish(id: string): PhotoSurface {
    let s = this.finishes.get(id);
    if (s) return s;
    const f = finishOf(id);
    const hex = f?.hex ?? "#C9B79C";
    const text = `${f?.name ?? ""} ${f?.code ?? ""}`;
    const gloss = /\bHG|gloss/i.test(text);
    const wood = !!f?.wood;
    const mat = new THREE.MeshPhysicalMaterial({ color: hex, roughness: gloss ? 0.12 : 0.58, clearcoat: gloss ? 0.9 : 0, clearcoatRoughness: 0.08, specularIntensity: gloss ? 1 : 0.38 });
    roomLit(mat, this.env);
    mat.name = `finish:${id}`;
    const [w, h] = f?.size ?? [24, 24];
    s = { id, mat, size: [w, h * (wood && h < 40 ? GRAIN_STRETCH : 1)], ready: Promise.resolve(), source: "color", avg: new THREE.Color(hex) };
    this.finishes.set(id, s);
    this.sheen(s);
    const url = f && photoOf(f);
    if (!url) return s;
    const me = s;
    const look = { relief: f.real ? 0.5 : wood ? 0.3 : 0.06, rough: gloss ? 0.12 : 0.56, span: wood ? 0.16 : 0.04, mirrored: true };
    me.ready = firstMaterialPhoto([url], this.opts.maxTexture * 2, 1)
      .then((cv) => {
        this.put(me, cv, look);
        me.source = "photo";
      })
      .catch(() => {
        // the photo did not load: its measured average color is still right
        if (wood) this.put(me, woodCanvas(hex, hashString(id)), look);
        me.source = "drawn";
        // try again the next time someone taps it
        this.finishes.delete(id);
      });
    return me;
  }

  /** A matte dark panel looks dark: the sheen that suits a light wood would turn it gray. */
  private sheen(s: PhotoSurface) {
    if (s.mat.clearcoat) return;
    const lum = 0.2126 * s.avg.r + 0.7152 * s.avg.g + 0.0722 * s.avg.b;
    s.mat.specularIntensity = 0.14 + 0.24 * Math.min(1, lum / 0.22);
  }

  /** Inside the finger channel: the same wood, deep in shade. */
  channel(id: string): THREE.Material {
    const wood = this.finish(id);
    const m = this.keep(`channel:${id}`, () => new THREE.MeshPhysicalMaterial({ roughness: 0.95, specularIntensity: 0.05 })) as THREE.MeshPhysicalMaterial;
    m.envMapIntensity = 0.2;
    m.color.copy(wood.avg).multiplyScalar(0.2);
    return m;
  }

  stone(id: string): PhotoSurface {
    let s = this.stones.get(id);
    if (s) return s;
    const f = stoneOf(id);
    const hex = f?.hex ?? "#EFEDE8";
    const honed = /travertine|cement/i.test(id);
    const mat = new THREE.MeshPhysicalMaterial({ color: hex, roughness: honed ? 0.5 : 0.16, specularIntensity: 0.8, clearcoat: honed ? 0 : 0.25, clearcoatRoughness: 0.06 });
    roomLit(mat, this.env);
    mat.name = `stone:${id}`;
    s = { id, mat, size: f?.size ?? [84, 42], ready: Promise.resolve(), source: "color", avg: new THREE.Color(hex) };
    this.stones.set(id, s);
    const url = f && stonePhoto(f, this.opts.maxTexture > 1024);
    if (!url) return s;
    const me = s;
    me.ready = firstMaterialPhoto([url], 2048, 1)
      .catch(() => stoneCanvas(hex, hashString(id)))
      .then((cv) => {
        this.put(me, cv, { relief: 0, rough: honed ? 0.5 : 0.16, span: 0.03, mirrored: true });
        me.source = "photo";
      });
    return me;
  }

  metal(id: MetalId): THREE.Material {
    return this.keep(`metal:${id}`, () => {
      const c = { brass: "#A58250", black: "#191919", nickel: "#B9B3AA", chrome: "#DADCDE" }[id];
      return new THREE.MeshPhysicalMaterial({ color: c, metalness: id === "black" ? 0.2 : 1, roughness: { brass: 0.3, black: 0.46, nickel: 0.3, chrome: 0.07 }[id] });
    });
  }

  private keep(name: string, make: () => THREE.Material) {
    let m = this.plain.get(name);
    if (!m) {
      m = make();
      m.name = name;
      if ((m as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial) roomLit(m as THREE.MeshPhysicalMaterial, this.env, name === "gap" ? 0.2 : name.startsWith("metal") ? 1.05 : 1);
      this.plain.set(name, m);
    }
    return m;
  }

  common(name: "gap" | "porcelain" | "drain" | "drawer" | "drawer-bottom" | "pipe" | "glass" | "leaf" | "towel" | "soap" | "pot" | "lamp" | "shade" | "ceiling" | "twig" | "far" | "far-ceiling" | "shadow" | "falloff"): THREE.Material {
    const P = (o: THREE.MeshPhysicalMaterialParameters) => new THREE.MeshPhysicalMaterial(o);
    return this.keep(name, () => {
      switch (name) {
        case "gap":
          return P({ color: "#1C1815", roughness: 0.9, specularIntensity: 0.1 });
        case "porcelain":
          return P({ color: "#F1F0EC", roughness: 0.12, clearcoat: 0.6, clearcoatRoughness: 0.04 });
        case "drain":
          return P({ color: "#B8B8B6", metalness: 1, roughness: 0.22 });
        case "pipe":
          return P({ color: "#CFD1D2", metalness: 1, roughness: 0.14 });
        case "drawer":
          return P({ color: "#D9C6A3", roughness: 0.6, specularIntensity: 0.4 });
        case "drawer-bottom":
          return P({ color: "#CDB892", roughness: 0.65, specularIntensity: 0.3 });
        case "glass":
          return P({ color: "#DCE6E2", roughness: 0.02, transparent: true, opacity: 0.12, depthWrite: false });
        case "leaf":
          return P({ color: "#4C5F3C", roughness: 0.55, specularIntensity: 0.5, side: THREE.DoubleSide });
        case "twig":
          return P({ color: "#5B4A36", roughness: 0.8 });
        case "towel":
          return P({ color: "#E9E3D7", roughness: 1, sheen: 0.5, sheenRoughness: 0.8, sheenColor: new THREE.Color("#ffffff"), specularIntensity: 0.1 });
        case "soap":
          return P({ color: "#3A2414", roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.03 });
        case "pot":
          return P({ color: "#D8D0C2", roughness: 0.75, specularIntensity: 0.3 });
        case "lamp":
          return new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(2.1, 1.85, 1.5) });
        case "far":
          // the side of the room only the mirror sees; lit on its own, since the lights stand in front of it
          return new THREE.MeshBasicMaterial({ map: this.tex(farWall(), true, false) });
        case "far-ceiling":
          return new THREE.MeshBasicMaterial({ color: "#E3DED5" });
        case "falloff":
          return new THREE.MeshBasicMaterial({ map: this.tex(falloff(), true, false), blending: THREE.MultiplyBlending, premultipliedAlpha: true, transparent: true, depthWrite: false });
        case "shadow":
          return new THREE.MeshBasicMaterial({ map: this.tex(softShadow(), true, false), blending: THREE.MultiplyBlending, premultipliedAlpha: true, transparent: true, depthWrite: false });
        case "shade":
          return P({ color: "#F4EFE4", roughness: 0.5, emissive: new THREE.Color("#FFE6BF"), emissiveIntensity: 0.9 });
        default:
          return P({ color: "#EFEBE3", roughness: 0.95, specularIntensity: 0.1 });
      }
    });
  }

  /** The wall behind the vanity, with the inches one picture covers. */
  wall(look: WallLook): { mat: THREE.MeshPhysicalMaterial; size: [number, number]; ready: Promise<void> } {
    const mat = this.keep(`wall:${look}`, () => {
      const t = look === "tile" ? tileCanvas() : plasterCanvas(look === "dark" ? ["#4A4640", "62,58,52", "86,81,74"] : ["#D9D1C4", "200,191,176", "230,224,214"]);
      const m = new THREE.MeshPhysicalMaterial({
        map: this.tex(t.color, true, false),
        normalMap: this.tex(reliefCanvas(t.height, look === "tile" ? 2.2 : 1.1, 1024), false, false),
        roughnessMap: this.tex(t.rough, false, false),
        roughness: 1,
        specularIntensity: look === "tile" ? 0.9 : 0.25,
      });
      m.normalScale.set(look === "tile" ? 0.5 : 0.22, look === "tile" ? 0.5 : 0.22);
      return m;
    }) as THREE.MeshPhysicalMaterial;
    return { mat, size: [48, 48], ready: Promise.resolve() };
  }

  floor(): { mat: THREE.MeshPhysicalMaterial; size: [number, number] } {
    const mat = this.keep("floor", () => {
      const t = floorCanvas();
      const m = new THREE.MeshPhysicalMaterial({
        map: this.tex(t.color, true, false),
        normalMap: this.tex(reliefCanvas(t.height, 1.4, 1024), false, false),
        roughnessMap: this.tex(t.rough, false, false),
        roughness: 1,
        specularIntensity: 0.7,
      });
      m.normalScale.set(0.3, 0.3);
      return m;
    }) as THREE.MeshPhysicalMaterial;
    return { mat, size: [72, 72] };
  }

  dispose() {
    for (const s of [...this.finishes.values(), ...this.stones.values()]) s.mat.dispose();
    for (const m of this.plain.values()) m.dispose();
    for (const t of this.textures) t.dispose();
  }
}

interface Drawn {
  color: HTMLCanvasElement;
  height: HTMLCanvasElement;
  rough: HTMLCanvasElement;
}

/** Soft cloudy tone changes, like hand-troweled plaster. */
function clouds(x: CanvasRenderingContext2D, S: number, rnd: () => number, n: number, dark: string, light: string, alpha: number, rMin: number, rMax: number) {
  for (let i = 0; i < n; i++) {
    const [cx, cy, r] = [rnd() * S, rnd() * S, rMin + rnd() * (rMax - rMin)];
    const c = rnd() < 0.5 ? dark : light;
    // draw wrapped copies so the picture repeats without a seam
    for (const dx of [-S, 0, S])
      for (const dy of [-S, 0, S]) {
        if (cx + dx + r < 0 || cx + dx - r > S || cy + dy + r < 0 || cy + dy - r > S) continue;
        const g = x.createRadialGradient(cx + dx, cy + dy, 0, cx + dx, cy + dy, r);
        g.addColorStop(0, `rgba(${c},${alpha})`);
        g.addColorStop(1, `rgba(${c},0)`);
        x.fillStyle = g;
        x.fillRect(cx + dx - r, cy + dy - r, r * 2, r * 2);
      }
  }
}

/** The wall across from the mirror: a window with linen curtains and a pale door, out of focus. 2 in per pixel. */
function farWall(): HTMLCanvasElement {
  const c = canvas(280, 95);
  const x = c.getContext("2d")!;
  const bg = x.createLinearGradient(0, 0, 0, 95);
  bg.addColorStop(0, "#CFC8BC");
  bg.addColorStop(1, "#B9B1A4");
  x.fillStyle = bg;
  x.fillRect(0, 0, 280, 95);
  const soft = (X: number, Y: number, W: number, H: number, rgb: string, a: number) => {
    for (let i = 4; i >= 0; i--) {
      x.fillStyle = `rgba(${rgb},${a / 5})`;
      x.fillRect(X - i, Y - i, W + 2 * i, H + 2 * i);
    }
  };
  for (const cx of [92, 190]) {
    soft(cx - 15, 12, 30, 62, "250,250,248", 1); // the window
    for (const s of [-1, 1]) for (let i = 0; i < 5; i++) soft(cx + s * (19 - i * 2.2) - 1, 8, 1.4, 78, i % 2 ? "236,230,219" : "212,204,191", 0.8);
  }
  soft(131, 50, 18, 45, "192,184,171", 0.5);
  return c;
}

/** Daylight on a wall: brightest near the window, softer toward the far side, the floor and the ceiling. */
function falloff(): HTMLCanvasElement {
  const [W, H] = [128, 64];
  const c = canvas(W, H);
  const x = c.getContext("2d")!;
  const im = x.createImageData(W, H);
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const u = i / (W - 1);
      const v = j / (H - 1);
      const k = Math.exp(-(((u - 0.4) / 0.24) ** 2)) * Math.exp(-(((v - 0.5) / 0.5) ** 2));
      const l = 255 * (0.7 + 0.3 * k);
      im.data.set([l, l * (0.985 + 0.015 * k), l * (0.965 + 0.035 * k), 255], (j * W + i) * 4);
    }
  x.putImageData(im, 0, 0);
  return c;
}

/** Where little light gets in: white at the rim, darker toward the middle. */
function softShadow(): HTMLCanvasElement {
  const S = 128;
  const c = canvas(S, S);
  const x = c.getContext("2d")!;
  const im = x.createImageData(S, S);
  for (let j = 0; j < S; j++)
    for (let i = 0; i < S; i++) {
      const f = (t: number) => Math.min(1, Math.min(t, S - 1 - t) / (S * 0.3));
      const ease = (k: number) => k * k * (3 - 2 * k);
      const v = 255 * (1 - 0.34 * ease(f(i)) * ease(f(j)));
      im.data.set([v, v, v * 0.995, 255], (j * S + i) * 4);
    }
  x.putImageData(im, 0, 0);
  return c;
}

function plasterCanvas([base, dark, light]: [string, string, string]): Drawn {
  const S = 1024;
  const rnd = seeded(11);
  const [color, height, rough] = [canvas(S, S), canvas(S, S), canvas(S, S)];
  const c = color.getContext("2d")!;
  c.fillStyle = base;
  c.fillRect(0, 0, S, S);
  clouds(c, S, rnd, 260, dark, light, 0.028, 80, 340);
  const h = height.getContext("2d")!;
  h.fillStyle = "#808080";
  h.fillRect(0, 0, S, S);
  clouds(h, S, rnd, 700, "70,70,70", "190,190,190", 0.1, 14, 90);
  const r = rough.getContext("2d")!;
  r.fillStyle = "#E2E2E2";
  r.fillRect(0, 0, S, S);
  return { color, height, rough };
}

/** Handmade-looking glazed tile, 2.4 x 8 in, stacked upright. */
function tileCanvas(): Drawn {
  const S = 1536;
  const IN = S / 48;
  const rnd = seeded(23);
  const [color, height, rough] = [canvas(S, S), canvas(S, S), canvas(S, S)];
  const [c, h, r] = [color, height, rough].map((k) => k.getContext("2d")!);
  c.fillStyle = "#CFC8BB";
  c.fillRect(0, 0, S, S);
  h.fillStyle = "#303030";
  h.fillRect(0, 0, S, S);
  r.fillStyle = "#DDDDDD";
  r.fillRect(0, 0, S, S);
  const [w, tall, g] = [2.4 * IN, 8 * IN, 0.1 * IN];
  for (let i = 0; i < 20; i++)
    for (let j = 0; j < 6; j++) {
      const [x, y] = [i * w, j * tall];
      const k = rnd();
      const l = 84 + k * 7;
      c.fillStyle = `hsl(${38 + rnd() * 6}, ${16 + rnd() * 8}%, ${l}%)`;
      c.beginPath();
      c.roundRect(x + g / 2, y + g / 2, w - g, tall - g, 2.5);
      c.fill();
      const gr = c.createLinearGradient(x, y, x + (rnd() - 0.5) * w, y + tall);
      gr.addColorStop(0, `rgba(255,252,244,${rnd() * 0.28})`);
      gr.addColorStop(1, `rgba(170,152,126,${rnd() * 0.18})`);
      c.fillStyle = gr;
      c.fill();
      const t = 180 + rnd() * 40;
      const hg = h.createLinearGradient(x, y, x + w, y + tall);
      hg.addColorStop(0, `rgb(${t},${t},${t})`);
      hg.addColorStop(1, `rgb(${t - 26 + rnd() * 52},${t - 26 + rnd() * 52},${t})`);
      h.fillStyle = hg;
      h.beginPath();
      h.roundRect(x + g / 2, y + g / 2, w - g, tall - g, 4);
      h.fill();
      const q = 30 + rnd() * 26;
      r.fillStyle = `rgb(${q},${q},${q})`;
      r.fillRect(x + g / 2, y + g / 2, w - g, tall - g);
    }
  return { color, height, rough };
}

/** Honed limestone floor tile, 24 x 24 in. */
function floorCanvas(): Drawn {
  const S = 1536;
  const IN = S / 72;
  const rnd = seeded(31);
  const [color, height, rough] = [canvas(S, S), canvas(S, S), canvas(S, S)];
  const [c, h, r] = [color, height, rough].map((k) => k.getContext("2d")!);
  c.fillStyle = "#A79E90";
  c.fillRect(0, 0, S, S);
  h.fillStyle = "#505050";
  h.fillRect(0, 0, S, S);
  r.fillStyle = "#C8C8C8";
  r.fillRect(0, 0, S, S);
  const [T, g] = [24 * IN, 0.13 * IN];
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++) {
      const [x, y] = [i * T + g / 2, j * T + g / 2];
      c.save();
      c.beginPath();
      c.rect(x, y, T - g, T - g);
      c.clip();
      const l = 68 + rnd() * 2;
      c.fillStyle = `hsl(36, 11%, ${l}%)`;
      c.fillRect(x, y, T, T);
      c.translate(x, y);
      clouds(c, T, rnd, 46, "150,139,122", "208,201,188", 0.05, 60, 240);
      for (let k = 0; k < 500; k++) {
        c.fillStyle = rnd() < 0.5 ? "rgba(110,100,84,.10)" : "rgba(228,221,207,.12)";
        c.fillRect(rnd() * T, rnd() * T, 1 + rnd() * 2, 1 + rnd() * 2);
      }
      c.restore();
      h.fillStyle = "#B4B4B4";
      h.fillRect(x, y, T - g, T - g);
      const q = 92 + rnd() * 14;
      r.fillStyle = `rgb(${q},${q},${q})`;
      r.fillRect(x, y, T - g, T - g);
    }
  return { color, height, rough };
}
