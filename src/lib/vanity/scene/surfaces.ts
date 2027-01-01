// Materials of the bathroom. Wood, stone and wall photos are used at their true size.
import * as THREE from "three";
import { finishOf, photoOf, stoneOf, stonePhoto } from "../catalog";
import { firstMaterialPhoto, reliefCanvas, roughnessCanvas, stoneCanvas, woodCanvas } from "@/lib/plans/render3d/materials";
import { hashString, seeded } from "@/lib/plans/render3d/geom";
import { grainShader, type GrainPlan } from "./grain";
import type { MetalId, WallLook } from "../types";

export interface PhotoSurface {
  id: string;
  mat: THREE.MeshPhysicalMaterial;
  /** Inches the maker's photo shows: across it, and along its height (the grain). */
  size: [number, number];
  /** It shows wood grain. */
  wood: boolean;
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

const SHADOW_FROM = "vec2 texelSize = vec2( 1.0 ) / shadowMapSize;";
const SHADOW_TO = ") * 0.2;";
/** Looks at the shadow picture while the vanity turns: the window, and the fainter sky. */
const LOOKS = { high: [9, 4], low: [6, 3] } as const;

/** three's own soft shadow takes 5 looks at the shadow picture, close together. While the vanity turns there
 *  is only one picture, so the blur has to be as wide as the finished shadow: then it also follows the slope
 *  of the surface, and stays clean on a wall that the light only brushes. */
export function wideShadow([many, few]: readonly [number, number]): string {
  const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
  const a = chunk.indexOf(SHADOW_FROM);
  const b = chunk.indexOf(SHADOW_TO, a);
  if (a < 0 || b < 0) return chunk;
  // loops with a fixed length: graphics chips run those twice as fast as counted ones
  const looks = (n: number) => `for ( int i = 0; i < ${n}; i ++ ) {
							vec2 o = vogelDiskSample( i, ${n}, phi ) * radius;
							sum += texture( shadowMap, vec3( shadowCoord.xy + o, shadowCoord.z + dot( o, slope ) ) );
						}
						shadow = sum / ${n}.0;`;
  return `${chunk.slice(0, a)}
				vec2 texelSize = vec2( 1.0 ) / shadowMapSize;
				float radius = shadowRadius * texelSize.x;
				float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;
				float sum = 0.0;
				if ( shadowRadius > 4.0 ) {
					vec3 sx = dFdx( shadowCoord.xyz );
					vec3 sy = dFdy( shadowCoord.xyz );
					float det = sx.x * sy.y - sx.y * sy.x;
					vec2 slope = abs( det ) > 1e-12 ? vec2( sy.y * sx.z - sx.y * sy.z, sx.x * sy.z - sy.x * sx.z ) / det : vec2( 0.0 );
					slope = clamp( slope, vec2( -3.0 ), vec2( 3.0 ) );
					// a faint shadow needs fewer looks
					if ( shadowIntensity < 0.75 ) {
						${looks(few)}
					} else {
						${looks(many)}
					}
				} else {
					for ( int i = 0; i < 5; i ++ ) sum += texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( i, 5, phi ) * radius, shadowCoord.z ) );
					shadow = sum * 0.2;
				}
${chunk.slice(b + SHADOW_TO.length)}`;
}

export function roomLit<T extends THREE.MeshPhysicalMaterial>(m: T, env: THREE.Texture, mirror = 1, more?: { key: string; uniforms: Record<string, THREE.IUniform>; shader: (frag: string) => string }, looks: readonly [number, number] = LOOKS.high): T {
  m.envMap = env;
  m.envMapIntensity = mirror;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.bounce = BOUNCE;
    if (more) Object.assign(sh.uniforms, more.uniforms);
    const frag = more ? more.shader(sh.fragmentShader) : sh.fragmentShader;
    sh.fragmentShader = `uniform float bounce;\n${frag
      .replace("#include <shadowmap_pars_fragment>", wideShadow(looks))
      .replace("#include <lights_fragment_maps>", THREE.ShaderChunk.lights_fragment_maps.replace("iblIrradiance += getIBLIrradiance( geometryNormal );", "iblIrradiance += getIBLIrradiance( geometryNormal ) * bounce / max( envMapIntensity, 0.001 );"))}`;
  };
  m.customProgramCacheKey = () => `room-lit${looks[0]}${more ? `-${more.key}` : ""}`;
  return m;
}

/** What a wood photo needs besides its color: how it is cut, and its even light. */
interface Cut {
  leaf: { value: THREE.Vector3 };
  evenMap: { value: THREE.Texture | null };
  tone: { value: THREE.Color };
  sheenCut: { value: THREE.Color };
  depth: { value: number };
}

export const breathe = () => new Promise<void>((r) => setTimeout(r, 0));
const shiny = (f: { name: string; code: string }) => /\bHG|gloss/i.test(`${f.name} ${f.code}`);
const honed = (stone: string) => /travertine|cement/i.test(stone);

/** Read a photo finer than the screen asks, by this many steps. */
const finerMap = (frag: string) => `uniform float finer;\n${frag.replace("#include <map_fragment>", THREE.ShaderChunk.map_fragment.replace("texture2D( map, vMapUv )", "texture2D( map, vMapUv, finer )"))}`;

/** The light a matte front gives back besides its own color, per unit of specularIntensity. Measured on the even colors. */
const SHEEN = 0.043;

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

const lin = (v: number) => (v <= 10.31 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);

/** Blur a small square picture (3 numbers a point) along one direction. */
function blur(src: Float32Array, N: number, sigma: number, down: boolean): Float32Array {
  const out = new Float32Array(src.length);
  const r = Math.ceil(sigma * 2.5);
  const w = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma)));
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      let [sum, a, b, c] = [0, 0, 0, 0];
      for (let i = -r; i <= r; i++) {
        const q = (down ? y : x) + i;
        if (q < 0 || q >= N) continue;
        const k = (down ? q * N + x : y * N + q) * 3;
        const f = w[i + r];
        sum += f;
        a += f * src[k];
        b += f * src[k + 1];
        c += f * src[k + 2];
      }
      const o = (y * N + x) * 3;
      out[o] = a / sum;
      out[o + 1] = b / sum;
      out[o + 2] = c / sum;
    }
  return out;
}

/**
 * The photo's average color, and how much to lift or lower each part of it so its light is even.
 * A maker's photo is often darker at one end: that is the lamp, not the wood, and it would show where
 * two leaves meet. The change along the grain is evened fully, stripes across the grain (planks) mostly stay.
 */
function readPhoto(src: HTMLCanvasElement, even: boolean): { avg: THREE.Color; even: THREE.DataTexture | null } {
  const N = 64;
  const c = canvas(N, N);
  const x = c.getContext("2d", { willReadFrequently: true })!;
  x.imageSmoothingQuality = "high";
  x.drawImage(src, 0, 0, N, N);
  const d = x.getImageData(0, 0, N, N).data;
  const px = new Float32Array(N * N * 3);
  const sum = [0, 0, 0];
  for (let i = 0; i < N * N; i++) for (let k = 0; k < 3; k++) sum[k] += px[i * 3 + k] = lin(d[i * 4 + k]);
  const mean = sum.map((v) => v / (N * N));
  const avg = new THREE.Color().setRGB(mean[0], mean[1], mean[2], THREE.LinearSRGBColorSpace);
  if (!even) return { avg, even: null };
  const rows = new Float32Array(N * N * 3);
  for (let y = 0; y < N; y++)
    for (let k = 0; k < 3; k++) {
      let a = 0;
      for (let i = 0; i < N; i++) a += px[(y * N + i) * 3 + k];
      for (let i = 0; i < N; i++) rows[(y * N + i) * 3 + k] = a / N;
    }
  const along = blur(rows, N, 3, true);
  const gain = new Float32Array(px.length);
  for (let i = 0; i < px.length; i++) gain[i] = mean[i % 3] / Math.max(1e-4, along[i]);
  const flat = px.map((v, i) => v * gain[i]);
  const low = blur(blur(flat, N, 11, true), N, 11, false);
  const total = [0, 0, 0];
  for (let i = 0; i < px.length; i++) {
    gain[i] = Math.min(2.4, Math.max(0.5, gain[i] * (mean[i % 3] / Math.max(1e-4, low[i])) ** 0.45));
    total[i % 3] += gain[i] * px[i];
  }
  const S = 32;
  const data = new Uint16Array(S * S * 4);
  for (let y = 0; y < S; y++)
    for (let i = 0; i < S; i++)
      for (let k = 0; k < 4; k++) {
        // a canvas starts at the top, a texture at the bottom
        const from = ((N - 2 - y * 2) * N + i * 2) * 3 + k;
        data[(y * S + i) * 4 + k] = THREE.DataUtils.toHalfFloat(k === 3 ? 1 : ((gain[from] + gain[from + 3]) / 2) * ((mean[k] * N * N) / total[k]));
      }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat, THREE.HalfFloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return { avg, even: t };
}

export class Surfaces {
  private finishes = new Map<string, PhotoSurface>();
  private stones = new Map<string, PhotoSurface>();
  private plain = new Map<string, THREE.Material>();
  private textures = new Set<THREE.Texture>();
  private cuts = new Map<string, Cut>();
  /** Below 1 the photos are read finer than the screen asks. Right for a resting picture, which is the average of many; a moving one would sparkle. */
  readonly sharp = { value: 1 };
  private finer = { value: 0 };
  private looks: readonly [number, number];

  constructor(private opts: SurfaceOpts, private env: THREE.Texture, private changed: () => void) {
    this.looks = opts.maxTexture > 1024 ? LOOKS.high : LOOKS.low;
  }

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

  setSharp(v: number) {
    this.sharp.value = v;
    this.finer.value = Math.log2(v);
  }

  private clamped(src: HTMLCanvasElement) {
    const t = this.tex(src, true, false);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  }

  private async put(s: PhotoSurface, src: HTMLCanvasElement, o: { relief: number; rough: number; span: number; even: boolean }) {
    const m = s.mat;
    const read = readPhoto(src, o.even);
    // one picture at a time: a phone must not stand still while they are made
    const relief = o.relief > 0 ? reliefCanvas(src, 2, 1024) : null;
    await breathe();
    const rough = roughnessCanvas(src, o.rough, o.span, 512);
    await breathe();
    for (const t of [m.map, m.normalMap, m.roughnessMap]) {
      if (!t) continue;
      t.dispose();
      this.textures.delete(t);
    }
    m.map = this.tex(src, true, true);
    m.color.set(0xffffff);
    if (relief) {
      m.normalMap = this.tex(relief, false, true);
      m.normalScale.set(o.relief, o.relief);
    }
    m.roughnessMap = this.tex(rough, false, true);
    m.roughness = 1;
    s.avg = read.avg;
    const cut = this.cuts.get(s.id);
    if (cut && read.even) {
      this.textures.add(read.even);
      cut.evenMap.value = read.even;
    }
    if (m.name.startsWith("finish:")) this.sheen(s);
    else this.polish(s);
    m.needsUpdate = true;
  }

  /** Cut this finish as the plan says. */
  cutAs(id: string, plan: GrainPlan) {
    this.cuts.get(id)?.leaf.value.set(...plan.leaf);
  }

  /** The material of a front. With a photo (or grain) it reads that photo cut into leaves. */
  private front(hex: string, gloss: boolean, photo: boolean): { mat: THREE.MeshPhysicalMaterial; cut: Cut } {
    // a shiny front shows the room, but a customer picks its color: the reflection stays a hint
    const mat = new THREE.MeshPhysicalMaterial({ color: hex, roughness: gloss ? 0.16 : 0.58, clearcoat: gloss ? 0.4 : 0, clearcoatRoughness: 0.1, specularIntensity: gloss ? 0.3 : 0.38 });
    const cut: Cut = { leaf: { value: new THREE.Vector3(0.03, 0.03, 0) }, evenMap: { value: null }, tone: { value: new THREE.Color(hex) }, sheenCut: { value: new THREE.Color(0, 0, 0) }, depth: { value: 1.12 } };
    roomLit(mat, this.env, gloss ? 0.35 : 1, photo ? { key: "wood", uniforms: { ...cut, sharp: this.sharp }, shader: (frag) => grainShader(frag, THREE.ShaderChunk) } : undefined, this.looks);
    return { mat, cut };
  }

  private slab(hex: string, honed: boolean) {
    const mat = new THREE.MeshPhysicalMaterial({ color: hex, roughness: honed ? 0.5 : 0.16, specularIntensity: 0.8, clearcoat: honed ? 0 : 0.25, clearcoatRoughness: 0.06 });
    // the shade in a stone sink and on its upright faces is painted on the corners
    mat.vertexColors = true;
    return roomLit(mat, this.env, 1, { key: "stone", uniforms: { finer: this.finer }, shader: finerMap }, this.looks);
  }

  /** Stand-ins with the same make-up as this front and stone, with an empty photo: the graphics chip gets ready while the real photos travel. */
  standIns(finish: string, stone: string): THREE.Material[] {
    const empty = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
    empty.needsUpdate = true;
    this.textures.add(empty);
    const f = finishOf(finish);
    const out: THREE.MeshPhysicalMaterial[] = [];
    if (f?.photo || f?.wood) {
      const m = this.front("#888888", shiny(f), true).mat;
      m.map = m.normalMap = m.roughnessMap = empty;
      out.push(m);
    }
    const top = this.slab("#888888", honed(stone));
    top.map = top.roughnessMap = empty;
    out.push(top);
    return out;
  }

  /** The cabinet finish: the maker's photo at its true size, or one even color. */
  finish(id: string): PhotoSurface {
    let s = this.finishes.get(id);
    if (s) return s;
    const f = finishOf(id);
    const hex = f?.hex ?? "#C9B79C";
    const gloss = !!f && shiny(f);
    const wood = !!f?.wood;
    const { mat, cut } = this.front(hex, gloss, !!f?.photo || wood);
    if (cut) this.cuts.set(id, cut);
    mat.name = `finish:${id}`;
    s = { id, mat, size: f?.size ?? [24, 24], wood, ready: Promise.resolve(), source: "color", avg: new THREE.Color(hex) };
    this.finishes.set(id, s);
    this.sheen(s);
    const url = f && photoOf(f);
    if (!url) return s;
    const me = s;
    const look = { relief: f.real ? 0.5 : wood ? 0.3 : 0.06, rough: gloss ? 0.16 : 0.56, span: wood ? 0.16 : 0.04, even: true };
    me.ready = firstMaterialPhoto([url], this.opts.maxTexture * 2, 1)
      .then(async (cv) => {
        await this.put(me, cv, look);
        me.source = "photo";
      })
      .catch(async () => {
        // the photo did not load: its measured average color is still right
        if (wood) await this.put(me, woodCanvas(hex, hashString(id)), look);
        me.source = "drawn";
        // try again the next time someone taps it
        this.finishes.delete(id);
      });
    return me;
  }

  /**
   * A matte dark panel looks dark: the sheen that suits a light wood would turn it gray. What sheen
   * is left is light on top of the color, so the color gives up as much: the front in the room then
   * measures the same as the maker's photo.
   */
  private sheen(s: PhotoSurface) {
    const m = s.mat;
    const lum = 0.2126 * s.avg.r + 0.7152 * s.avg.g + 0.0722 * s.avg.b;
    const shiny = m.clearcoat > 0;
    const k = Math.min(1, lum / 0.22);
    m.specularIntensity = shiny ? 0.1 + 0.2 * k : 0.14 + 0.24 * k;
    if (shiny) m.clearcoat = 0.12 + 0.28 * k;
    const back = shiny ? 0.006 + 0.014 * k : SHEEN * m.specularIntensity;
    const cut = this.cuts.get(s.id);
    if (!cut) return;
    cut.tone.value.copy(s.avg);
    cut.sheenCut.value.setRGB(back, back, back, THREE.LinearSRGBColorSpace);
    // one even color: no photo to read, so the color itself gives it up
    if (!m.map) m.color.setRGB(...([s.avg.r, s.avg.g, s.avg.b].map((v) => Math.max(v - back, v * 0.3)) as [number, number, number]), THREE.LinearSRGBColorSpace);
  }

  /** Polished black stone mirrors a dark room, not a white one: full gloss would make it gray. */
  private polish(s: PhotoSurface) {
    const lum = 0.2126 * s.avg.r + 0.7152 * s.avg.g + 0.0722 * s.avg.b;
    const k = THREE.MathUtils.smoothstep(lum, 0.03, 0.4);
    s.mat.specularIntensity = 0.09 + 0.71 * k;
    if (s.mat.clearcoat) s.mat.clearcoat = 0.02 + 0.23 * k;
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
    const dull = honed(id);
    const mat = this.slab(hex, dull);
    mat.name = `stone:${id}`;
    s = { id, mat, size: f?.size ?? [84, 42], wood: false, ready: Promise.resolve(), source: "color", avg: new THREE.Color(hex) };
    this.stones.set(id, s);
    this.polish(s);
    const url = f && stonePhoto(f, this.opts.maxTexture > 1024);
    if (!url) return s;
    const me = s;
    me.ready = firstMaterialPhoto([url], 2048, 1)
      .catch(() => stoneCanvas(hex, hashString(id)))
      .then(async (cv) => {
        await this.put(me, cv, { relief: 0, rough: dull ? 0.5 : 0.16, span: 0.03, even: false });
        me.source = "photo";
      });
    return me;
  }

  metal(id: MetalId): THREE.Material {
    return this.keep(`metal:${id}`, () => {
      const c = { brass: "#B69D73", black: "#191919", nickel: "#B9B3AA", chrome: "#DADCDE" }[id];
      return new THREE.MeshPhysicalMaterial({ color: c, metalness: id === "black" ? 0.2 : 1, roughness: { brass: 0.3, black: 0.46, nickel: 0.3, chrome: 0.07 }[id] });
    });
  }

  private keep(name: string, make: () => THREE.Material) {
    let m = this.plain.get(name);
    if (!m) {
      m = make();
      m.name = name;
      if ((m as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial) roomLit(m as THREE.MeshPhysicalMaterial, this.env, name === "gap" ? 0.2 : name.startsWith("metal") ? 1.05 : 1, undefined, this.looks);
      this.plain.set(name, m);
    }
    return m;
  }

  common(name: "gap" | "porcelain" | "bowl" | "caulk" | "edge" | "glow" | "drain" | "drawer" | "drawer-bottom" | "pipe" | "glass" | "leaf" | "towel" | "soap" | "pot" | "lamp" | "shade" | "ceiling" | "twig" | "far" | "far-ceiling" | "shadow" | "falloff"): THREE.Material {
    const P = (o: THREE.MeshPhysicalMaterialParameters) => new THREE.MeshPhysicalMaterial(o);
    return this.keep(name, () => {
      switch (name) {
        case "gap":
          return P({ color: "#1C1815", roughness: 0.9, specularIntensity: 0.1 });
        case "porcelain":
          return P({ color: "#F1F0EC", roughness: 0.12, clearcoat: 0.6, clearcoatRoughness: 0.04 });
        case "bowl":
          return P({ color: "#F1F0EC", roughness: 0.12, clearcoat: 0.6, clearcoatRoughness: 0.04, vertexColors: true, side: THREE.DoubleSide });
        case "caulk":
          return P({ color: "#A9A59D", roughness: 0.8, specularIntensity: 0.2 });
        case "edge":
          return P({ color: "#8E9E97", roughness: 0.18 });
        case "glow":
          return new THREE.MeshBasicMaterial({ vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false });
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
          // light shines through a leaf and comes back from the wall: its far side, in the mirror, is never black
          return P({ color: "#4C5F3C", roughness: 0.55, specularIntensity: 0.5, side: THREE.DoubleSide, emissive: new THREE.Color("#4C5F3C"), emissiveIntensity: 0.22 });
        case "twig":
          return P({ color: "#5B4A36", roughness: 0.8 });
        case "towel":
          return P({ color: "#E9E3D7", roughness: 1, sheen: 0.5, sheenRoughness: 0.8, sheenColor: new THREE.Color("#ffffff"), specularIntensity: 0.1 });
        case "soap":
          return P({ color: "#3A2414", roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.03 });
        case "pot":
          return P({ color: "#D8D0C2", roughness: 0.75, specularIntensity: 0.3, emissive: new THREE.Color("#D8D0C2"), emissiveIntensity: 0.1 });
        case "lamp":
          return new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(2.1, 1.85, 1.5) });
        case "far":
          // the side of the room only the mirror sees; lit on its own, since the lights stand in front of it
          return new THREE.MeshBasicMaterial({ map: this.tex(farWall(), true, false) });
        case "far-ceiling":
          return new THREE.MeshBasicMaterial({ color: "#E3DED5" });
        case "falloff":
          return new THREE.MeshBasicMaterial({ map: this.clamped(falloff()), blending: THREE.MultiplyBlending, premultipliedAlpha: true, transparent: true, depthWrite: false });
        case "shadow":
          return new THREE.MeshBasicMaterial({ map: this.tex(softShadow(), true, false), blending: THREE.MultiplyBlending, premultipliedAlpha: true, transparent: true, depthWrite: false });
        case "shade":
          return P({ color: "#F4EFE4", roughness: 0.5, emissive: new THREE.Color("#FFE6BF"), emissiveIntensity: 0.9 });
        default:
          return P({ color: "#EFEBE3", roughness: 0.95, specularIntensity: 0.1 });
      }
    });
  }

  /** The wall behind the vanity, with the inches one picture covers. lift: light a side wall gets from the rest of the room. */
  wall(look: WallLook, lift = 0): { mat: THREE.MeshPhysicalMaterial; size: [number, number]; ready: Promise<void> } {
    const mat = this.keep(`wall:${look}`, () => {
      const m = new THREE.MeshPhysicalMaterial({ roughness: 1, specularIntensity: look === "tile" ? 0.9 : 0.25 });
      if (look === "tile") {
        const t = tileCanvas();
        m.map = this.tex(t.color, true, false);
        m.normalMap = this.tex(reliefCanvas(t.height, 2.2, 1024), false, false);
        m.roughnessMap = this.tex(t.rough, false, false);
      } else {
        const t = plaster(look === "dark" ? [74, 70, 64] : [217, 209, 196]);
        m.map = this.data(t.color, t.size, true);
        m.normalMap = this.data(t.relief, t.size, false);
        m.roughness = 0.88;
      }
      m.normalScale.setScalar(look === "tile" ? 0.5 : 0.16);
      return m;
    }) as THREE.MeshPhysicalMaterial;
    if (!lift) return { mat, size: [48, 48], ready: Promise.resolve() };
    // seen along the wall, trowel marks pull out into streaks: a side wall gets fewer
    const side = this.keep(`wall:${look}:side`, () => new THREE.MeshPhysicalMaterial({ map: mat.map, normalMap: mat.normalMap, normalScale: mat.normalScale.clone().multiplyScalar(look === "tile" ? 1 : 0.35), roughnessMap: mat.roughnessMap, roughness: mat.roughness, specularIntensity: mat.specularIntensity, emissive: 0xffffff, emissiveMap: mat.map })) as THREE.MeshPhysicalMaterial;
    side.emissiveIntensity = lift;
    return { mat: side, size: [48, 48], ready: Promise.resolve() };
  }

  private data(px: Uint8Array, size: number, color: boolean) {
    const t = new THREE.DataTexture(px, size, size, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true;
    t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = this.opts.anisotropy;
    t.needsUpdate = true;
    this.textures.add(t);
    return t;
  }

  floor(): { mat: THREE.MeshPhysicalMaterial; size: [number, number] } {
    const mat = this.keep("floor", () => {
      const t = floorCanvas();
      const m = new THREE.MeshPhysicalMaterial({
        map: this.tex(t.color, true, false),
        normalMap: this.tex(reliefCanvas(t.height, 1.4, 512), false, false),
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

/**
 * The wall across from the mirror, out of focus, half an inch a point: daylight from a window with linen on the
 * left, a white door on the right. Calm on purpose, nobody should look at it. x in inches as in the room.
 */
function farWall(): HTMLCanvasElement {
  const [W, H, S] = [560, 104, 2];
  const big = canvas(W * S, H * S);
  const x = big.getContext("2d")!;
  x.scale(S, S);
  const box = (x0: number, x1: number, y0: number, y1: number, fill: string | CanvasGradient) => {
    x.fillStyle = fill;
    x.fillRect(W / 2 - x1, H - y1, x1 - x0, y1 - y0);
  };
  const across = (stops: Array<[number, string]>) => {
    const g = x.createLinearGradient(W, 0, 0, 0);
    for (const [at, c] of stops) g.addColorStop((at + W / 2) / W, c);
    return g;
  };
  // the wall, brighter toward the window
  box(-280, 280, 0, H, across([[-280, "#C3BBAE"], [-60, "#E0D9CE"], [0, "#D5CEC2"], [70, "#C4BCAF"], [280, "#AFA79B"]]));
  const down = x.createLinearGradient(0, 0, 0, H);
  down.addColorStop(0, "rgba(255,252,246,.16)");
  down.addColorStop(0.5, "rgba(120,110,96,0)");
  down.addColorStop(1, "rgba(92,83,70,.22)");
  box(-280, 280, 0, H, down);
  // the window and its curtains
  box(-104, -56, 12, 92, "#FAF8F3");
  box(-80.8, -79.2, 12, 92, "#DCD8CE");
  for (const [a, b] of [[-116, -94], [-66, -44]]) for (let i = 0; i < 11; i++) {
    const w = (b - a) / 11;
    box(a + i * w, a + (i + 1) * w + 0.3, 3, 97, across([[a + i * w, "#E9E3D8"], [a + (i + 0.5) * w, "#F6F2EA"], [a + (i + 1) * w, "#D8D0C2"]]));
  }
  // the door: frame, leaf, two sunk panels, a dark handle
  box(32, 72, 0, 86, "#E6E1D7");
  box(35.5, 68.5, 0, 82.5, "#989184");
  box(36, 68, 0, 82, across([[36, "#E4DFD5"], [68, "#D4CDC1"]]));
  for (const [y0, y1] of [[8, 36], [43, 75]]) {
    box(42, 62, y0, y1, "#C0B8AB");
    box(42.9, 61.1, y0 + 0.9, y1 - 0.4, "#DCD6CB");
  }
  box(38, 39.2, 34, 41, "#4B453C");
  // a robe hook with a towel, between the door and the corner
  box(88, 100, 30, 62, across([[88, "#EAE4D9"], [94, "#F4F0E8"], [100, "#D8D1C4"]]));
  box(-280, 280, 0, 4.5, "rgba(232,227,217,.75)");
  // out of focus: shrunk, and drawn large again by the graphics chip
  const c = canvas(280, 52);
  const s = c.getContext("2d")!;
  s.imageSmoothingQuality = "high";
  s.drawImage(big, 0, 0, 280, 52);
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

/**
 * Painted plaster, 48 x 48 in: soft tone changes and a faint hand-troweled relief. Made of numbers, not
 * of hundreds of see-through circles: some browsers add a fine screen pattern to each of those, and it piles up.
 */
function plaster(base: [number, number, number]): { size: number; color: Uint8Array; relief: Uint8Array } {
  const S = 512;
  const rnd = seeded(11);
  /** Smooth waves of n hills each way that repeat without a seam, added to out. */
  const wave = (out: Float32Array, n: number, size: number) => {
    const grid = Array.from({ length: n * n }, () => rnd() * 2 - 1);
    const at = Array.from({ length: S }, (_, i) => {
      const f = (i / S) * n;
      const k = Math.floor(f);
      const t = f - k;
      return [k % n, (k + 1) % n, t * t * t * (t * (t * 6 - 15) + 10)];
    });
    for (let y = 0; y < S; y++) {
      const [a, b, t] = at[y];
      for (let x = 0; x < S; x++) {
        const [c, d, u] = at[x];
        const top = grid[a * n + c] + (grid[a * n + d] - grid[a * n + c]) * u;
        const low = grid[b * n + c] + (grid[b * n + d] - grid[b * n + c]) * u;
        out[y * S + x] += (top + (low - top) * t) * size;
      }
    }
  };
  const tone = new Float32Array(S * S);
  wave(tone, 2, 1.6);
  wave(tone, 5, 1.2);
  wave(tone, 13, 0.5);
  const height = new Float32Array(S * S);
  wave(height, 5, 1.6);
  wave(height, 11, 0.7);
  wave(height, 61, 0.1);
  const color = new Uint8Array(S * S * 4);
  const relief = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      const o = i * 4;
      // half a step of noise, so a slow change never shows as a line
      const n = tone[i] + rnd() - 0.5;
      for (let k = 0; k < 3; k++) color[o + k] = Math.round(base[k] + n * (1 - k * 0.06));
      const dx = height[y * S + ((x + S - 1) % S)] - height[y * S + ((x + 1) % S)];
      const dy = height[((y + S - 1) % S) * S + x] - height[((y + 1) % S) * S + x];
      relief[o] = Math.round(127.5 + dx * 90 + rnd() - 0.5);
      relief[o + 1] = Math.round(127.5 + dy * 90 + rnd() - 0.5);
      relief[o + 2] = 255;
      color[o + 3] = relief[o + 3] = 255;
    }
  return { size: S, color, relief };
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
