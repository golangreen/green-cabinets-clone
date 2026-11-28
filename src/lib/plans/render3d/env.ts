// Price my plans 3D: showroom environment and lights.
//
// Ported from public/vanity-designer.html (envFace, makeEnv, the "overhead"
// LIGHTING_PRESET). three 0.186 lights are physical: directional and
// hemisphere intensities are the old r128 numbers times PI.

import * as THREE from "three";
import { RectAreaLightUniformsLib } from "three/examples/jsm/lights/RectAreaLightUniformsLib.js";
import type { AreaLayout } from "@plans/types.ts";

type Face = [top: string, bottom: string, softbox: boolean];

/** Neutral, white-balanced so a panel's rendered color matches its swatch photo. */
const STUDIO: { px: Face; nx: Face; py: Face; ny: Face; pz: Face; nz: Face } = {
  px: ["#F3EFE7", "#D3CCBF", true],
  nx: ["#EEE8DC", "#CAC3B4", true],
  py: ["#FFFFFF", "#F6F1E7", true],
  ny: ["#9A9286", "#7A7369", false],
  pz: ["#F3EEE4", "#D1CABB", true],
  nz: ["#ECE6DA", "#C9C1B0", false],
};

function envFace([top, bottom, softbox]: Face): HTMLCanvasElement {
  const S = 128;
  const cv = document.createElement("canvas");
  cv.width = cv.height = S;
  const x = cv.getContext("2d")!;
  const g = x.createLinearGradient(0, 0, 0, S);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  x.fillStyle = g;
  x.fillRect(0, 0, S, S);
  if (softbox) {
    // soft bright rectangles like studio lights: what reflects in stone, steel and brass
    x.globalAlpha = 0.85;
    const rg = x.createRadialGradient(S * 0.5, S * 0.32, 4, S * 0.5, S * 0.32, S * 0.42);
    rg.addColorStop(0, "#FFFFFF");
    rg.addColorStop(1, "rgba(255,255,255,0)");
    x.fillStyle = rg;
    x.fillRect(0, 0, S, S);
    x.globalAlpha = 0.55;
    x.fillStyle = "#FFFFFF";
    x.fillRect(S * 0.18, S * 0.12, S * 0.64, S * 0.1);
    x.globalAlpha = 1;
  }
  return cv;
}

/** Prefiltered (PMREM) studio environment. Caller disposes the returned target. */
export function makeEnvironment(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const faces = [STUDIO.px, STUDIO.nx, STUDIO.py, STUDIO.ny, STUDIO.pz, STUDIO.nz].map(envFace);
  const cube = new THREE.CubeTexture(faces);
  cube.colorSpace = THREE.SRGBColorSpace;
  cube.needsUpdate = true;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromCubemap(cube);
  cube.dispose();
  pmrem.dispose();
  return target;
}

export interface Rig {
  hemi: THREE.HemisphereLight;
  key: THREE.DirectionalLight;
  fill: THREE.DirectionalLight;
  rim: THREE.DirectionalLight;
  group: THREE.Group;
}

/**
 * Soft daylight interior: a big sky (hemisphere + studio environment) does most
 * of the work; a high, gentle key gives soft contact shadows (no sun wedges on
 * the floor); fill and rim keep the shaded faces readable.
 */
export const LIGHT = {
  key: 1.2,
  keyElevation: 1.15,
  hemi: 0.55,
  fill: 0.3,
  rim: 0.2,
  environment: 0.85,
  /** Shadow blur in shadow-map texels (about 2 in on the floor) and VSM blur samples: soft, window-light shadows. */
  shadowRadius: 24,
  shadowSamples: 20,
  shadowIntensity: 0.78,
  /**
   * The plan (top) view: a high key and light shadows, so islands and runs leave no stains on
   * the floor. Not straight down: the plan camera looks straight down, and a key right behind it
   * would put its glare on every countertop.
   */
  planElevation: 1.3,
  planShadowIntensity: 0.3,
  exposure: 0.66,
};

export function makeLights(shadowSize: number): Rig {
  const group = new THREE.Group();
  const P = Math.PI;
  const hemi = new THREE.HemisphereLight(0xfffbf2, 0xb3aa9c, LIGHT.hemi * P);
  const key = new THREE.DirectionalLight(0xfff1de, LIGHT.key * P);
  key.castShadow = true;
  key.shadow.mapSize.set(shadowSize, shadowSize);
  key.shadow.bias = -0.0002;
  key.shadow.normalBias = 0.02;
  key.shadow.radius = LIGHT.shadowRadius;
  key.shadow.blurSamples = LIGHT.shadowSamples;
  key.shadow.intensity = LIGHT.shadowIntensity;
  const fill = new THREE.DirectionalLight(0xe8edf0, LIGHT.fill * P);
  const rim = new THREE.DirectionalLight(0xffffff, LIGHT.rim * P);
  group.add(hemi, key, key.target, fill, fill.target, rim, rim.target);
  return { hemi, key, fill, rim, group };
}

/**
 * Aim the rig at the content. The key light comes from the side opposite the
 * camera at `rake` from the main wall's normal and `elevation` above the
 * floor, so profiles cast shadow lines toward the viewer; the fill comes from
 * the camera side; the rim from behind and above.
 */
export function aimLights(
  rig: Rig,
  center: THREE.Vector3,
  radius: number,
  camDir: [number, number],
  wallNormal: [number, number],
  opts: { rake?: number; elevation?: number } = {},
) {
  const R = Math.max(60, radius);
  const n = new THREE.Vector2(wallNormal[0], wallNormal[1]).normalize();
  const left = new THREE.Vector2(-n.y, n.x);
  const cam = new THREE.Vector2(camDir[0], camDir[1]).normalize();
  const side = Math.sign(cam.dot(left)) || 1;
  const rake = opts.rake ?? 0.62;
  const elev = opts.elevation ?? LIGHT.keyElevation;
  const keyH = n.clone().multiplyScalar(Math.cos(rake)).addScaledVector(left, -side * Math.sin(rake));
  const put = (l: THREE.DirectionalLight, h: THREE.Vector2, e: number, dist: number) => {
    l.position.set(center.x + h.x * Math.cos(e) * dist, center.y + Math.sin(e) * dist, center.z + h.y * Math.cos(e) * dist);
    l.target.position.copy(center);
    l.target.updateMatrixWorld();
  };
  put(rig.key, keyH, elev, R * 2.5);
  put(rig.fill, cam.clone().addScaledVector(left, side * 0.6).normalize(), 0.45, R * 2.5);
  put(rig.rim, n.clone().multiplyScalar(-1).addScaledVector(left, side * 0.3).normalize(), 1.0, R * 2.5);
  const camShadow = rig.key.shadow.camera as THREE.OrthographicCamera;
  const s = R * 1.2;
  camShadow.left = -s;
  camShadow.right = s;
  camShadow.top = s;
  camShadow.bottom = -s;
  camShadow.near = R * 0.8;
  camShadow.far = R * 4.5;
  camShadow.updateProjectionMatrix();
}

/** Spans [x0, x1] of wall cabinets along a run (neighbors within 1.5 in join; hoods and gaps split). */
export function wallCabinetSpans(pieces: Array<{ kind: string; x: number; width: number; elevation: number; depth: number }>): Array<{ x0: number; x1: number; y: number; depth: number }> {
  const walls = pieces.filter((p) => (p.kind === "wall" || p.kind === "corner-wall" || p.kind === "filler") && p.elevation >= 40 && p.elevation <= 66).sort((a, b) => a.x - b.x);
  const out: Array<{ x0: number; x1: number; y: number; depth: number }> = [];
  for (const p of walls) {
    const last = out[out.length - 1];
    if (last && p.x <= last.x1 + 1.5 && Math.abs(p.elevation - last.y) < 1) {
      last.x1 = Math.max(last.x1, p.x + p.width);
      last.depth = Math.min(last.depth, p.depth);
    } else out.push({ x0: p.x, x1: p.x + p.width, y: p.elevation, depth: p.depth });
  }
  // a lone filler is not a cabinet run
  return out.filter((s) => s.x1 - s.x0 >= 9);
}

let rectLib = false;

/**
 * Warm LED strips under every run of wall cabinets (2 in wide, facing down,
 * near the cabinet front), so the backsplash gets the soft wash real kitchens
 * have. Returns one group per run, placed in the run's frame.
 */
export function underCabinetLights(layout: AreaLayout, intensity = 9): THREE.Group {
  if (!rectLib) {
    RectAreaLightUniformsLib.init();
    rectLib = true;
  }
  const out = new THREE.Group();
  layout.runs.forEach((run, ri) => {
    if (run.island) return;
    const spans = wallCabinetSpans(run.pieces);
    if (!spans.length) return;
    const g = new THREE.Group();
    g.position.set(run.origin[0], 0, run.origin[1]);
    g.rotation.y = (-run.angle * Math.PI) / 180;
    g.userData.run = ri;
    for (const s of spans) {
      const w = Math.max(6, s.x1 - s.x0 - 3);
      const light = new THREE.RectAreaLight(0xfff1de, intensity, w, 2);
      // a strip near the front edge of the cabinet bottoms, facing the counter
      light.position.set((s.x0 + s.x1) / 2, s.y - 0.4, Math.max(2, s.depth - 2.5));
      light.rotation.x = -Math.PI / 2;
      g.add(light);
    }
    out.add(g);
  });
  return out;
}
