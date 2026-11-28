// Price my plans 3D: the exact-materials view.
//
//   const scene = createPlanScene(el, { interactive: true });
//   await scene.show(layoutArea(area), resolveMaterials(spec, area));
//   scene.setView("front");
//   const png = await scene.capture({ width: 1600, height: 1000, view: "angle" });
//   scene.dispose();
//
// World units are inches; plan (x, y) maps to world (x, z) with y up.
// Load this module on demand (import("@/lib/plans/render3d")) so three.js
// stays out of the first download.

import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import type { AreaLayout, Materials } from "@plans/types.ts";
import { hasCounter } from "@plans/catalog.ts";
import { buildArea, buildRoom } from "./build";
import { MaterialLib } from "./materials";
import { makeEnvironment, makeLights, aimLights, underCabinetLights, LIGHT, type Rig } from "./env";
import { frameView, easeInOut, angleDirection, frontDirection, orthoFit, lensFor, type View, type Framing } from "./frame";
import { mergeByMaterial, disposeGeometries, seeded, hashString, projectUVs } from "./geom";
import type { Ctx } from "./parts";

export type { View } from "./frame";

export interface PlanSceneOptions {
  /** Orbit, zoom and pan with mouse or touch (default true). */
  interactive?: boolean;
  /** Background color behind the room (default warm studio grey). */
  background?: string;
  /** "auto" picks "low" on phones (no ambient occlusion, smaller shadow map). */
  quality?: "auto" | "high" | "low";
  /** Called when the GPU drops the context (the view comes back by itself when it can). */
  onContextLost?: () => void;
  /** Shadow filter: wide soft PCF (default, tuned) or variance shadows (dev comparison). */
  shadows?: "pcf" | "vsm";
}

export interface CaptureOptions {
  width: number;
  height: number;
  view?: View;
  /** Picture format (default PNG). JPEG is a fraction of the size for photos. */
  type?: "image/png" | "image/jpeg";
  /** JPEG quality 0..1 (default 0.9). */
  quality?: number;
  /**
   * "cabinets" frames the cabinetry and lets wall decor (a vanity's mirrors) run off the
   * top, with room left at the bottom for a caption over the picture. Default "all".
   */
  frame?: "all" | "cabinets";
}

export interface PlanSceneStats {
  /** Milliseconds for the last show(): textures (wait) and geometry build. */
  textureMs: number;
  buildMs: number;
  /** Draw calls and triangles of the last frame. */
  calls: number;
  triangles: number;
  /** "photo" when the supplier photo is on the material. */
  sources: Record<string, string>;
}

export interface PlanScene {
  show(layout: AreaLayout, materials: Materials): Promise<void>;
  setView(view: View): void;
  capture(opts: CaptureOptions): Promise<Blob>;
  resize(): void;
  dispose(): void;
  readonly stats: PlanSceneStats;
}

const TEXTURE_WAIT_MS = 12000;
/** The three-quarter view sits closer than the default fit: the cabinets fill the picture, stools may crop. */
const ANGLE_MARGIN = 1.035;
const STUDIO = new THREE.Color("#E7E3DC");

function isPhone() {
  if (typeof window === "undefined") return false;
  const coarse = window.matchMedia?.("(pointer: coarse)").matches;
  const small = Math.min(window.screen?.width || 9999, window.screen?.height || 9999) < 820;
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return (coarse && small) || (mem !== undefined && mem < 4);
}

function reducedMotion() {
  return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

export function createPlanScene(container: HTMLElement, opts: PlanSceneOptions = {}): PlanScene {
  const interactive = opts.interactive !== false;
  const low = opts.quality === "low" || (opts.quality !== "high" && isPhone());
  const bg = opts.background ? new THREE.Color(opts.background) : STUDIO.clone();

  const canvas = document.createElement("canvas");
  canvas.style.cssText = "display:block;width:100%;height:100%;outline:none;";
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "3D view of your design");
  container.appendChild(canvas);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance", preserveDrawingBuffer: false });
  // phones keep full sharpness: thin reveals and frame profiles break up below 2x
  const maxPR = 2;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxPR));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.82;
  renderer.shadowMap.enabled = true;
  // a wide PCF kernel (LIGHT.shadowRadius) gives the soft, window-light shadows of an interior photo
  renderer.shadowMap.type = opts.shadows === "vsm" ? THREE.VSMShadowMap : THREE.PCFShadowMap;
  // the scene is static: shadows are re-rendered only when it changes
  renderer.shadowMap.autoUpdate = false;
  const invalidateShadows = () => {
    renderer.shadowMap.needsUpdate = true;
  };
  invalidateShadows();

  const lib = new MaterialLib({ maxTexture: low ? 1024 : 2048, anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()) });

  const scene = new THREE.Scene();
  scene.background = bg;
  scene.fog = new THREE.Fog(bg, 2000, 4000);
  let envTarget = makeEnvironment(renderer);
  scene.environment = envTarget.texture;
  scene.environmentIntensity = LIGHT.environment;

  const rig: Rig = makeLights(low ? 2048 : 4096);
  scene.add(rig.group);

  const persp = new THREE.PerspectiveCamera(40, 1, 2, 20000);
  persp.position.set(200, 120, 300);
  // the plan view is a true orthographic plan (no leaning walls)
  const ortho = new THREE.OrthographicCamera(-100, 100, 100, -100, 1, 20000);
  ortho.up.set(0, 0, -1);
  let camera: THREE.PerspectiveCamera | THREE.OrthographicCamera = persp;
  /** The picture's own aspect (the perspective camera's aspect also carries the lens shift). */
  let viewAspect = 1;
  let lens = { fov: 40, shift: 0 };

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(4800, 4800), lib.common("floor"));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  projectUVs(floor.geometry, { vAxis: "y" }); // plane local y becomes world -z after the rotation: planks run toward the camera
  scene.add(floor);

  let room: THREE.Group | null = null;
  let underLights: THREE.Group | null = null;
  let content: THREE.Group | null = null;
  let live: THREE.Object3D[] = [];
  let facings: Array<{ n: [number, number]; dir: [number, number]; length: number; island?: boolean }> = [];
  let away: [number, number] | null = null;
  const box = new THREE.Box3(new THREE.Vector3(-50, 0, -10), new THREE.Vector3(50, 90, 30));
  let view: View = "angle";
  /** How the key light is aimed for the current content (set by show). */
  let aim: { c: THREE.Vector3; r: number; cam: [number, number]; front: [number, number]; opts: { rake: number; elevation: number } } | null = null;
  let disposed = false;
  let lost = false;

  // ---- post: ambient occlusion on capable devices
  let composer: EffectComposer | null = null;
  let gtao: GTAOPass | null = null;
  let renderPass: RenderPass | null = null;
  const makeComposer = () => {
    if (low) return;
    try {
      const size = renderer.getDrawingBufferSize(new THREE.Vector2());
      const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
      composer = new EffectComposer(renderer, rt);
      renderPass = new RenderPass(scene, camera);
      composer.addPass(renderPass);
      gtao = new GTAOPass(scene, camera, size.x, size.y);
      gtao.output = GTAOPass.OUTPUT.Default;
      gtao.blendIntensity = 1;
      gtao.updateGtaoMaterial({ radius: 16, distanceExponent: 1.6, thickness: 30, distanceFallOff: 1, scale: 1.25, samples: 16 });
      gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
      composer.addPass(gtao);
      composer.addPass(new OutputPass());
    } catch {
      composer = null;
      gtao = null;
      renderPass = null;
    }
  };
  makeComposer();

  /** Render with the perspective or the orthographic camera (post passes follow). */
  function switchCamera(c: THREE.PerspectiveCamera | THREE.OrthographicCamera) {
    if (camera === c) return;
    camera = c;
    if (renderPass) renderPass.camera = c;
    if (gtao) {
      gtao.camera = c;
      const p = (c as THREE.PerspectiveCamera).isPerspectiveCamera ? 1 : 0;
      for (const m of [gtao.gtaoMaterial, (gtao as unknown as { depthRenderMaterial: THREE.ShaderMaterial }).depthRenderMaterial]) {
        if (!m) continue;
        m.defines.PERSPECTIVE_CAMERA = p;
        if (m.uniforms.cameraNear) m.uniforms.cameraNear.value = c.near;
        if (m.uniforms.cameraFar) m.uniforms.cameraFar.value = c.far;
        m.needsUpdate = true;
      }
    }
    if (controls) {
      controls.object = c;
      controls.enableRotate = c === persp;
    }
  }

  // ---- controls
  let controls: OrbitControls | null = null;
  const motionOK = !reducedMotion();
  if (interactive) {
    controls = new OrbitControls(persp, canvas);
    controls.enableDamping = motionOK;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI / 2; // level at most: never under the floor
    controls.minZoom = 0.6;
    controls.maxZoom = 8;
    controls.minPolarAngle = 0.001;
    controls.screenSpacePanning = true;
    controls.zoomSpeed = 0.8;
    controls.rotateSpeed = 0.7;
    controls.addEventListener("change", () => request());
    controls.addEventListener("start", () => {
      anim = null;
    });
    // phones: one finger turns the model sideways, vertical swipes still scroll the page
    if (window.matchMedia?.("(pointer: coarse)").matches) canvas.style.touchAction = "pan-y";
  }

  const stats: PlanSceneStats = { textureMs: 0, buildMs: 0, calls: 0, triangles: 0, sources: {} };

  // ---- rendering on demand
  let raf = 0;
  let anim: { from: Framing; to: Framing; t0: number; ms: number } | null = null;
  renderer.info.autoReset = false;
  const draw = () => {
    if (lost || disposed) return;
    updateFog();
    renderer.info.reset();
    if (composer) composer.render();
    else renderer.render(scene, camera);
    stats.calls = renderer.info.render.calls;
    stats.triangles = renderer.info.render.triangles;
  };
  const frame = () => {
    raf = 0;
    if (disposed) return;
    let again = false;
    if (anim) {
      const t = Math.min(1, (performance.now() - anim.t0) / anim.ms);
      applyFraming(lerpFraming(anim.from, anim.to, easeInOut(t)));
      if (t >= 1) {
        anim = null;
        if (view === "top") enterOrtho(viewAspect);
      } else again = true;
    }
    if (controls && controls.update()) again = true;
    draw();
    if (again) request();
  };
  function request() {
    if (!raf && !disposed) raf = requestAnimationFrame(frame);
  }

  function updateFog() {
    const fog = scene.fog as THREE.Fog;
    const c = box.getCenter(new THREE.Vector3());
    const r = box.getSize(new THREE.Vector3()).length() / 2;
    const d = camera.position.distanceTo(c);
    fog.near = d + r * 1.4 + 240;
    fog.far = fog.near + 2400;
  }

  // ---- framing
  const currentFraming = (): Framing => {
    // without controls, the target is wherever the camera looks
    const t = controls ? controls.target.clone() : persp.position.clone().add(persp.getWorldDirection(new THREE.Vector3()).multiplyScalar(Math.max(1, persp.position.distanceTo(target))));
    return {
      position: persp.position.toArray() as Framing["position"],
      target: t.toArray() as Framing["target"],
      fov: lens.fov,
      up: [0, 1, 0],
      shift: lens.shift,
    };
  };
  const target = new THREE.Vector3();
  /** Perspective lens for the picture size: fov of the window plus the vertical shift (verticals stay vertical). */
  function applyLens() {
    const [w, h] = [Math.max(1, viewW), Math.max(1, viewH)];
    const l = lensFor(lens.fov, lens.shift, w, h);
    persp.fov = l.fov;
    persp.aspect = l.aspect;
    if (l.fullH !== h) persp.setViewOffset(w, l.fullH, 0, l.offsetY, w, h);
    else persp.clearViewOffset();
    persp.updateProjectionMatrix();
  }
  function applyFraming(f: Framing) {
    switchCamera(persp);
    persp.position.set(...f.position);
    persp.up.set(0, 1, 0);
    lens = { fov: f.fov, shift: f.shift || 0 };
    applyLens();
    target.set(...f.target);
    if (controls) controls.target.copy(target);
    persp.lookAt(target);
    if (controls) controls.update();
  }
  /** Switch to the orthographic plan camera, fitted to the visible content at `aspect`. */
  function enterOrtho(aspect: number) {
    const o = orthoFit(contentPoints(), aspect, 1.08);
    const top = Math.max(box.max.y, 100) + 400;
    ortho.left = -o.halfH * aspect;
    ortho.right = o.halfH * aspect;
    ortho.top = o.halfH;
    ortho.bottom = -o.halfH;
    ortho.near = 10;
    ortho.far = top + 200;
    ortho.zoom = 1;
    ortho.position.set(o.cx, top, o.cz);
    ortho.up.set(0, 0, -1);
    ortho.lookAt(o.cx, 0, o.cz);
    ortho.updateProjectionMatrix();
    switchCamera(ortho);
    target.set(o.cx, 0, o.cz);
    if (controls) {
      controls.target.copy(target);
      controls.update();
    }
  }
  function lerpFraming(a: Framing, b: Framing, t: number): Framing {
    const l = (x: number, y: number) => x + (y - x) * t;
    return {
      position: [l(a.position[0], b.position[0]), l(a.position[1], b.position[1]), l(a.position[2], b.position[2])],
      target: [l(a.target[0], b.target[0]), l(a.target[1], b.target[1]), l(a.target[2], b.target[2])],
      fov: l(a.fov, b.fov),
      up: b.up,
      shift: l(a.shift || 0, b.shift || 0),
    };
  }
  /**
   * The corners of each visible run's own box: an L kitchen's empty front corner is not content.
   * "cabinets": wall decor (a vanity's mirrors) counts only up to a hand above the cabinetry, and
   * floor points below the cabinets leave the bottom of the picture for a caption.
   */
  const contentPoints = (focus: "all" | "cabinets" = "all", v: View | null = null): Framing["position"][] => {
    const points: Framing["position"][] = [];
    const decor: Framing["position"][] = [];
    const b = new THREE.Box3();
    content?.children.forEach((o) => {
      if (!o.visible) return;
      // the three-quarter view frames the cabinetry: stools in front may run off the bottom
      if (v === "angle" && o.userData.prop) return;
      b.setFromObject(o);
      if (b.isEmpty()) return;
      const into = focus === "cabinets" && o.userData.decor ? decor : points;
      for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) into.push([x, y, z]);
    });
    if (focus !== "cabinets" || !points.length) return [...points, ...decor];
    const ys = points.map((p) => p[1]);
    const lo = Math.min(...ys);
    const hi = Math.max(...ys);
    // the lower part of a mirror over the counter stays in the picture
    const cap = hi + Math.max(10, (hi - lo) * 0.3);
    for (const p of decor) points.push([p[0], Math.min(p[1], cap), p[2]]);
    // room under the cabinets (floor, or wall under a floating vanity) for a caption over the picture's bottom
    const pad = lo - (cap - lo) * 0.42;
    for (const p of points.slice()) if (p[1] <= lo + 0.01) points.push([p[0], pad, p[2]]);
    return points;
  };
  const framingFor = (v: View, aspect: number, focus: "all" | "cabinets" = "all"): Framing =>
    frameView(v, { min: box.min.toArray() as Framing["position"], max: box.max.toArray() as Framing["position"] }, { aspect, facings, away, points: contentPoints(focus, v), margin: v === "angle" ? ANGLE_MARGIN : undefined });

  function limits() {
    if (!controls) return;
    const r = Math.max(40, box.getSize(new THREE.Vector3()).length() / 2);
    controls.minDistance = Math.max(18, r * 0.25);
    controls.maxDistance = r * 6;
    // keep the camera on the room side of the walls (free in the plan view)
    const walls = facings.filter((f) => !f.island);
    if (view === "top" || !walls.length) {
      controls.minAzimuthAngle = -Infinity;
      controls.maxAzimuthAngle = Infinity;
      return;
    }
    const az = (d: [number, number]) => Math.atan2(d[0], d[1]);
    const a1 = az(angleDirection(facings, away));
    let a2 = az(frontDirection(facings));
    if (a2 - a1 > Math.PI) a2 -= 2 * Math.PI;
    if (a1 - a2 > Math.PI) a2 += 2 * Math.PI;
    const mid = (a1 + a2) / 2;
    const half = Math.min(Math.PI * 0.95, Math.abs(a1 - a2) / 2 + 0.7);
    controls.minAzimuthAngle = mid - half;
    controls.maxAzimuthAngle = mid + half;
  }

  // ---- sizing
  function size(): [number, number] {
    const w = Math.max(1, container.clientWidth || canvas.clientWidth || 640);
    const h = Math.max(1, container.clientHeight || canvas.clientHeight || 400);
    return [w, h];
  }
  let viewW = 1;
  let viewH = 1;
  function setViewSize(w: number, h: number) {
    viewW = w;
    viewH = h;
    const was = viewAspect;
    viewAspect = w / h;
    applyLens();
    if (camera === ortho && Math.abs(was - viewAspect) > 1e-6) {
      const half = (ortho.top - ortho.bottom) / 2;
      ortho.left = -half * viewAspect;
      ortho.right = half * viewAspect;
      ortho.updateProjectionMatrix();
    }
  }
  function resize() {
    if (disposed) return;
    const [w, h] = size();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxPR));
    renderer.setSize(w, h, false);
    composer?.setPixelRatio(renderer.getPixelRatio());
    composer?.setSize(w, h);
    setViewSize(w, h);
    request();
  }
  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => resize()) : null;
  ro?.observe(container);
  resize();

  // ---- context loss
  const onLost = (e: Event) => {
    e.preventDefault();
    lost = true;
    opts.onContextLost?.();
  };
  const onRestored = () => {
    lost = false;
    envTarget.dispose();
    envTarget = makeEnvironment(renderer);
    scene.environment = envTarget.texture;
    invalidateShadows();
    request();
  };
  canvas.addEventListener("webglcontextlost", onLost, false);
  canvas.addEventListener("webglcontextrestored", onRestored, false);

  // ---- show
  let showSeq = 0;
  async function show(layout: AreaLayout, materials: Materials) {
    const seq = ++showSeq;
    const t0 = performance.now();
    const front = lib.front(materials.finish);
    const stone = hasCounter(layout.kind) && layout.runs.some((r) => r.counter) ? lib.stone(materials.counter) : null;
    const wait = Promise.all([front.ready, stone?.ready]);
    await Promise.race([wait, new Promise((r) => setTimeout(r, TEXTURE_WAIT_MS))]);
    if (seq !== showSeq || disposed) return;
    const t1 = performance.now();
    const ctx: Ctx = {
      lib,
      front,
      stone,
      hw: lib.hardware(materials.hardware),
      hwStyle: materials.hardware,
      faucet: lib.faucet(materials.hardware),
      door: materials.door,
      layout,
      rand: seeded(hashString(`${layout.areaId}|${materials.finish}`)),
      mirror: (w, h) => {
        const m = new Reflector(new THREE.PlaneGeometry(w, h), {
          color: 0x87928f,
          textureWidth: low ? 512 : 1024,
          textureHeight: Math.round((low ? 512 : 1024) * (h / w)),
          clipBias: 0.003,
          multisample: 4,
        });
        // the mirror sees a soft studio backdrop, not the page color behind the canvas
        const reflect = m.onBeforeRender.bind(m);
        m.onBeforeRender = (...args: Parameters<THREE.Object3D["onBeforeRender"]>) => {
          const bgWas = scene.background;
          const fogWas = (scene.fog as THREE.Fog).color.clone();
          scene.background = STUDIO;
          (scene.fog as THREE.Fog).color.copy(STUDIO);
          reflect(...args);
          scene.background = bgWas;
          (scene.fog as THREE.Fog).color.copy(fogWas);
        };
        return m;
      },
    };
    const built = buildArea(ctx);
    // one merged group per run (and one for its wall cabinets), so a run can be cut away
    // for the elevation view and the wall cabinets hidden in the plan view
    const merged = new THREE.Group();
    for (const runGroup of [...built.content.children]) {
      const wrap = new THREE.Group();
      wrap.add(runGroup);
      const m = mergeByMaterial(wrap);
      m.userData.run = runGroup.userData.run;
      m.userData.upper = !!runGroup.userData.upper;
      m.userData.decor = !!runGroup.userData.decor;
      m.userData.prop = !!runGroup.userData.prop;
      merged.add(m);
    }
    const strips = low ? null : underCabinetLights(layout);
    // swap in
    if (content) {
      scene.remove(content);
      disposeGeometries(content);
    }
    if (room) {
      scene.remove(room);
      disposeGeometries(room);
      room = null;
    }
    disposeLights();
    disposeLive();
    content = merged;
    underLights = strips;
    live = built.live;
    scene.add(content, ...live);
    if (underLights) scene.add(underLights);
    // mid oak; light finishes sit on a deeper floor, dark ones on a lighter one, so the cabinets never melt into it
    const floorTone = 0.64 - 0.24 * Math.min(1, Math.max(0, (front.luminance - 0.3) / 0.45));
    (floor.material as THREE.MeshPhysicalMaterial).color.setScalar(floorTone);
    // a bar with no back bar is seen from the guest side (the bar die and stools)
    facings = layout.kind === "bar" && built.facings.every((f) => f.island) ? built.facings.map((f) => ({ ...f, n: [-f.n[0], -f.n[1]] as [number, number] })) : built.facings;
    cutaway(null);
    const c = box.getCenter(new THREE.Vector3());
    const r = Math.max(40, box.getSize(new THREE.Vector3()).length() / 2);
    away = null;
    if (built.talls.length) {
      const tx = built.talls.reduce((s, t) => s + t[0], 0) / built.talls.length - c.x;
      const tz = built.talls.reduce((s, t) => s + t[1], 0) / built.talls.length - c.z;
      const l = Math.hypot(tx, tz);
      if (l > 6) away = [tx / l, tz / l];
    }
    // the room: walls, ceiling and end walls, grown so every picture is taken from inside it
    const spots: Array<[number, number]> = [];
    for (const v of ["angle", "front"] as const)
      for (const a of [0.75, 4 / 3, 1.6, 21 / 9, viewAspect]) {
        const f = framingFor(v, a);
        spots.push([f.position[0], f.position[2]]);
      }
    const rm = buildRoom(layout, lib.common("wall"), lib.common("ceiling"), lib.common("wall-cap"), spots, lib.common("surround"));
    room = rm.group;
    scene.add(room);
    const flat = layout.kind === "paneling" || layout.kind === "builtin";
    aim = { c, r, cam: angleDirection(facings, away), front: frontDirection(facings), opts: flat ? { rake: 1.0, elevation: 0.85 } : { rake: 0.62, elevation: LIGHT.keyElevation } };
    lightFor(view);
    // ambient occlusion reach follows the size of the space (small pieces need tight contact shadows)
    gtao?.updateGtaoMaterial({ radius: Math.min(16, Math.max(5, r * 0.09)), thickness: Math.min(30, Math.max(10, r * 0.2)) });
    limits();
    // expose for the whites: very light finishes would otherwise clip and lose their profiles
    const lum = Math.min(1, Math.max(0, (front.luminance - 0.62) / 0.3));
    renderer.toneMappingExposure = LIGHT.exposure - 0.12 * lum;
    stats.textureMs = Math.round(t1 - t0);
    stats.buildMs = Math.round(performance.now() - t1);
    stats.sources = { finish: front.source, ...(stone ? { counter: stone.source } : {}) };
    anim = null;
    cutaway(view);
    applyFraming(framingFor(view, viewAspect));
    if (view === "top") enterOrtho(viewAspect);
    invalidateShadows();
    request();
  }

  /**
   * The elevation view cuts away wall runs whose backs face the camera (the
   * far side of a galley), like an architect's elevation. Also refreshes the
   * content box used for framing.
   */
  function cutaway(v: View | null) {
    const hidden = new Set<number>();
    if (v === "front" && facings.length) {
      const n = frontDirection(facings);
      facings.forEach((f, i) => {
        if (!f.island && f.n[0] * n[0] + f.n[1] * n[1] < -0.5) hidden.add(i);
      });
    }
    const plan = v === "top";
    // the plan shows what stands on the floor: wall cabinets and wall decor (mirrors) are left out
    content?.children.forEach((o) => (o.visible = !hidden.has(o.userData.run) && !(plan && (o.userData.upper || o.userData.decor))));
    // the strips light the counters under the wall cabinets; the plan has no wall cabinets
    underLights?.children.forEach((o) => (o.visible = !plan && !hidden.has(o.userData.run)));
    room?.children.forEach((o) => {
      // wall tops show only in the plan view, the ceiling everywhere else
      if (o.userData.cap) o.visible = plan;
      else if (o.userData.ceiling) o.visible = !plan;
    });
    box.makeEmpty();
    content?.children.forEach((o) => {
      if (o.visible) box.expandByObject(o);
    });
    if (box.isEmpty()) box.set(new THREE.Vector3(-50, 0, -10), new THREE.Vector3(50, 90, 30));
    lightFor(v);
    invalidateShadows();
  }

  /**
   * The plan view lights from almost straight above with light shadows (no dark stains
   * beside islands and runs on the floor); the other views keep the raking key.
   */
  function lightFor(v: View | null) {
    if (!aim) return;
    const plan = v === "top";
    aimLights(rig, aim.c, aim.r, aim.cam, aim.front, plan ? { ...aim.opts, elevation: LIGHT.planElevation } : aim.opts);
    rig.key.shadow.intensity = plan ? LIGHT.planShadowIntensity : LIGHT.shadowIntensity;
  }

  function setView(v: View) {
    view = v;
    cutaway(v);
    limits();
    const to = framingFor(v, viewAspect);
    if (!motionOK || !content) {
      anim = null;
      applyFraming(to);
      if (v === "top") enterOrtho(viewAspect);
      request();
      return;
    }
    // leaving the plan: pick up from the perspective camera's plan position
    anim = { from: currentFraming(), to, t0: performance.now(), ms: 650 };
    request();
  }

  async function capture(o: CaptureOptions): Promise<Blob> {
    if (disposed) throw new Error("scene disposed");
    const maxDim = renderer.capabilities.maxTextureSize || 4096;
    const sc = Math.min(1, maxDim / Math.max(o.width, o.height));
    const W = Math.max(16, Math.round(o.width * sc));
    const H = Math.max(16, Math.round(o.height * sc));
    const saved = { framing: currentFraming(), pr: renderer.getPixelRatio(), w: viewW, h: viewH, plan: camera === ortho };
    const savedAnim = anim;
    anim = null;
    renderer.setPixelRatio(1);
    renderer.setSize(W, H, false);
    composer?.setPixelRatio(1);
    composer?.setSize(W, H);
    setViewSize(W, H);
    const v = o.view ?? (saved.plan ? "top" : null);
    if (o.view && o.view !== view) cutaway(o.view);
    if (v) {
      applyFraming(framingFor(v, W / H, o.frame === "cabinets" && v !== "top" ? "cabinets" : "all"));
      if (v === "top") enterOrtho(W / H);
    } else applyFraming({ ...saved.framing });
    invalidateShadows();
    draw();
    const type = o.type || "image/png";
    // read the frame in the same task it was drawn (no preserveDrawingBuffer needed)
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("capture failed"))), type, type === "image/jpeg" ? o.quality ?? 0.9 : undefined);
      // restore right away; toBlob has already copied the pixels
      renderer.setPixelRatio(saved.pr);
      renderer.setSize(saved.w, saved.h, false);
      composer?.setPixelRatio(saved.pr);
      composer?.setSize(saved.w, saved.h);
      setViewSize(saved.w, saved.h);
      if (o.view && o.view !== view) cutaway(view);
      applyFraming(saved.framing);
      if (saved.plan) enterOrtho(viewAspect);
      anim = savedAnim;
      invalidateShadows();
      draw();
    });
    return blob;
  }

  function disposeLights() {
    underLights?.traverse((c) => {
      const l = c as THREE.RectAreaLight;
      if (l.isRectAreaLight) l.dispose();
    });
    if (underLights) scene.remove(underLights);
    underLights = null;
  }

  function disposeLive() {
    for (const o of live) {
      scene.remove(o);
      o.traverse((c) => {
        const m = c as THREE.Mesh & { dispose?: () => void };
        if (typeof m.dispose === "function") m.dispose();
        else if (m.isMesh) m.geometry.dispose();
      });
    }
    live = [];
  }

  function dispose() {
    if (disposed) return;
    disposeLive();
    disposeLights();
    disposed = true;
    if (raf) cancelAnimationFrame(raf);
    ro?.disconnect();
    canvas.removeEventListener("webglcontextlost", onLost);
    canvas.removeEventListener("webglcontextrestored", onRestored);
    controls?.dispose();
    for (const o of [content, room]) if (o) disposeGeometries(o);
    floor.geometry.dispose();
    lib.dispose();
    envTarget.dispose();
    composer?.dispose();
    gtao?.dispose();
    rig.key.shadow.map?.dispose();
    renderer.renderLists.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    canvas.remove();
  }

  return {
    show,
    setView,
    capture,
    resize,
    dispose,
    get stats() {
      return stats;
    },
    // dev hook for render-lab.html (not part of the public API)
    get __debug() {
      return {
        renderer,
        scene,
        floor,
        camera: persp,
        gtao,
        rig,
        request,
        /** A fixed close-up (world inches), level lens. */
        look: (position: Framing["position"], tgt: Framing["target"], fov: number) => {
          view = "angle";
          cutaway("angle");
          applyFraming({ position, target: tgt, fov, up: [0, 1, 0], shift: 0 });
          request();
        },
      };
    },
  } as PlanScene;
}
