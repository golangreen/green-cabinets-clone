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
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import type { AreaLayout, Materials } from "@plans/types.ts";
import { hasCounter } from "@plans/catalog.ts";
import { splashShown } from "@plans/splash.ts";
import { softShadowsWork } from "@/lib/softShadows";
import { buildArea, buildRoom } from "./build";
import { MIRROR_LAYER } from "./dressing";
import { knownWalls } from "./room";
import { MaterialLib } from "./materials";
import { makeSoftRig, makeRoomEnvironment, makeSteelEnvironment } from "./light";
import { Progressive, gpuDone, spread } from "./progressive";
import { frameView, easeInOut, angleDirection, frontDirection, orthoFit, lensFor, type View, type Framing, type RunSpace } from "./frame";
import { mergeByMaterial, disposeGeometries, seeded, hashString, projectUVs } from "./geom";
import type { Ctx } from "./parts";

export type { View } from "./frame";

export interface PlanSceneOptions {
  /** Orbit, zoom and pan with mouse or touch (default true). */
  interactive?: boolean;
  /** Background color behind the room (default warm studio grey). */
  background?: string;
  /** "auto" picks "low" on phones (fewer averaged pictures, smaller photos and shadow maps). */
  quality?: "auto" | "high" | "low";
  /** Show our own small photos at once and the supplier's when they arrive (default true; an app without those files says false). */
  firstLooks?: boolean;
  /** Called when the GPU drops the context (the view comes back by itself when it can). */
  onContextLost?: () => void;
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
/** A saved picture waits this long for the suppliers' full photos, then is made from our small ones. */
const SHARP_WAIT_MS = 6000;
/** The three-quarter view sits closer than the default fit: the cabinets fill the picture, stools may crop. */
const ANGLE_MARGIN = 1.035;
const STUDIO = new THREE.Color("#E7E3DC");
/** Averaged pictures for a finished view: the live one, and a saved one. */
const LIVE = { high: 96, low: 32 };
const SAVED = { high: 72, low: 28 };
/** Enough for soft shadows and smooth edges on a slow GPU, and on a very slow one. */
const ENOUGH = 24;
const FEW = 12;
/** A saved picture stops early (at ENOUGH, or at FEW after twice this) when it has taken this long, ms. */
const SAVED_MS = 2400;
/** One go at the GPU, ms: the page can draw and scroll between them. */
const BATCH_MS = 45;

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
  // object-fit: if the box changes before the next picture is drawn, the old one is cropped, never stretched
  canvas.style.cssText = "display:block;width:100%;height:100%;object-fit:cover;outline:none;";
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "3D view of your design");
  container.appendChild(canvas);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", preserveDrawingBuffer: false });
  /** Phones keep full sharpness (thin reveals break up below 2x) up to a whole unfolded screen's worth of pixels. */
  const pixelRatio = (w: number, h: number) => Math.min(window.devicePixelRatio || 1, 2, Math.sqrt((low ? 2.4e6 : 6e6) / (w * h)));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // color leaves the scene untouched; only light above the knee is rolled off (Progressive's SHOW pass)
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = softShadowsWork(renderer) ? THREE.PCFShadowMap : THREE.BasicShadowMap;
  // the averaged pictures smooth a still view by themselves; a moving one needs the GPU's own smoothing
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const progressive = new Progressive(renderer, interactive ? 4 : 0);
  const tier = low ? "low" : "high";

  const lib = new MaterialLib({ maxTexture: low ? 1024 : 2048, anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()), firstLooks: opts.firstLooks !== false });

  const scene = new THREE.Scene();
  scene.background = bg;
  scene.fog = new THREE.Fog(bg, 2000, 4000);
  let roomEnv: THREE.WebGLRenderTarget | null = null;
  let steelEnv: THREE.WebGLRenderTarget | null = null;
  const mirrorRoom = async (rest?: () => Promise<void>) => {
    roomEnv ??= makeRoomEnvironment(renderer);
    if (!steelEnv) {
      await rest?.();
      if (disposed || lost) return;
      steelEnv ??= makeSteelEnvironment(renderer);
    }
    scene.environment = roomEnv.texture;
    lib.setRoom(roomEnv.texture, steelEnv.texture);
  };
  const rig = makeSoftRig(low ? 1024 : 2048);
  scene.add(rig.group);
  // the room's reflections are made with the first room (show), not while the page opens
  // the rare GPU that cannot hold a picture of the room either: its light comes evenly from everywhere, and metal is plain gray or gold
  if (!progressive.averages) {
    scene.add(new THREE.AmbientLight(0xffffff, 0.16 * Math.PI));
    lib.noMirrors();
  }
  scene.environmentIntensity = 0.3;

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
  /** Mirrors look at the room once per picture, not once per averaged picture. */
  let mirrorsStale = true;
  let content: THREE.Group | null = null;
  let live: THREE.Object3D[] = [];
  let facings: Array<{ n: [number, number]; dir: [number, number]; length: number; island?: boolean }> = [];
  let away: [number, number] | null = null;
  /** A kitchen: when its runs face each other the picture is taken from between them. */
  let between = false;
  let sides: ReturnType<typeof knownWalls> = {};
  /** Tall things stand at both ends of one run. */
  let flanked = false;
  const box = new THREE.Box3(new THREE.Vector3(-50, 0, -10), new THREE.Vector3(50, 90, 30));
  let view: View = "angle";
  /** What the light is aimed at for the current content (set by show). */
  let aim: { c: THREE.Vector3; r: number; cam: [number, number]; front: [number, number] } | null = null;
  let floorTone = 1;
  let disposed = false;
  let lost = false;

  /** Render with the perspective or the orthographic camera (post passes follow). */
  function switchCamera(c: THREE.PerspectiveCamera | THREE.OrthographicCamera) {
    if (camera === c) return;
    camera = c;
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
    controls.addEventListener("change", () => restart());
    controls.addEventListener("start", () => {
      anim = null;
      held ??= { ...lens, aspect: viewAspect, half: ortho.top };
    });
    // phones: one finger turns the model sideways, vertical swipes still scroll the page
    if (window.matchMedia?.("(pointer: coarse)").matches) canvas.style.touchAction = "pan-y";
  }

  const stats: PlanSceneStats = { textureMs: 0, buildMs: 0, calls: 0, triangles: 0, sources: {} };

  // ---- rendering on demand
  let raf = 0;
  let anim: { from: Framing; to: Framing; t0: number; ms: number } | null = null;
  renderer.info.autoReset = false;
  /** Pictures averaged so far; the camera is resting while it grows. */
  let n = 0;
  let lastMove = 0;
  let resting = false;
  /** What one averaged picture takes the GPU, ms (a running mean). */
  let cost = 0;
  /** The GPU still has the last picture to draw: the next one waits, so slow phones never fall behind. */
  let drawing = false;
  /** True while a saved picture is drawn on the same canvas. */
  let capturing = false;
  /** Shaders being prepared: nothing is drawn, so the page does not wait for them. */
  let preparing = 0;
  /** Off screen nothing is drawn (the view catches up when it scrolls back; a hidden one only makes pictures to save). */
  let onScreen = interactive;
  /** Part of a pixel the picture is moved by, for smooth edges. */
  let jitter: [number, number] = [0, 0];

  function restart() {
    lastMove = performance.now();
    resting = false;
    request();
  }
  function aimLens() {
    if (camera === persp) applyLens();
    else if (jitter[0] || jitter[1]) ortho.setViewOffset(renderer.domElement.width, renderer.domElement.height, jitter[0], jitter[1], renderer.domElement.width, renderer.domElement.height);
    else ortho.clearViewOffset();
  }
  /** One picture that stands in for the average: soft but noisier shadows. */
  function single() {
    rig.place("rest");
    lib.softFor(false);
    aimLens();
    mirrorsStale = true;
    progressive.reset();
    progressive.add(scene, camera);
    mirrorsStale = false;
  }
  function sample(i: number) {
    renderer.info.reset();
    rig.place(i);
    lib.softFor(true);
    const [a, b] = spread(i * 3 + 7);
    jitter = [a - 0.5, b - 0.5];
    aimLens();
    progressive.add(scene, camera);
    jitter = [0, 0];
  }
  const frame = () => {
    raf = 0;
    if (disposed || lost || capturing || preparing || !content || !onScreen) return;
    let moving = false;
    if (anim) {
      const t = Math.min(1, (performance.now() - anim.t0) / anim.ms);
      applyFraming(lerpFraming(anim.from, anim.to, easeInOut(t)));
      if (t >= 1) {
        anim = null;
        if (view === "top") enterOrtho(viewAspect);
      }
      moving = true;
    }
    if (controls && controls.update()) moving = true;
    updateFog();
    renderer.info.reset();
    if (moving) lastMove = performance.now();
    if (!resting) {
      single();
      if (performance.now() - lastMove > 90) {
        resting = true;
        // the single picture is a good guess: let the average start from it
        progressive.count = 5;
        n = 0;
      }
    } else sample(n++);
    progressive.present();
    stats.calls = renderer.info.render.calls;
    stats.triangles = renderer.info.render.triangles;
    const t0 = performance.now();
    const averaged = resting;
    drawing = true;
    void gpuDone(gl).then(() => {
      drawing = false;
      const ms = performance.now() - t0;
      if (averaged) cost = cost ? cost * 0.7 + ms * 0.3 : ms;
      const goal = cost > 150 ? FEW : cost > BATCH_MS ? ENOUGH : LIVE[tier];
      if (!resting || (progressive.averages && n < goal)) request();
    });
  };
  function request() {
    if (!raf && !disposed && !drawing) raf = requestAnimationFrame(frame);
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
    const k = w / Math.max(1, renderer.domElement.width);
    if (l.fullH !== h || jitter[0] || jitter[1]) persp.setViewOffset(w, l.fullH, jitter[0] * k, l.offsetY + jitter[1] * k, w, h);
    else persp.clearViewOffset();
    persp.updateProjectionMatrix();
  }
  function applyFraming(f: Framing) {
    held = null;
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
      if (!o.visible || o.userData.lamp) return;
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
  /** Each kitchen run with everything on it, for pictures taken from between the runs. */
  const runSpaces = (): RunSpace[] | undefined => {
    if (!between) return undefined;
    const b = new THREE.Box3();
    return facings.flatMap((f, i) => {
      b.makeEmpty();
      content?.children.forEach((o) => {
        if (o.userData.run === i && !o.userData.lamp && !o.userData.prop) b.expandByObject(o);
      });
      return b.isEmpty() ? [] : [{ n: f.n, island: f.island, min: b.min.toArray() as Framing["position"], max: b.max.toArray() as Framing["position"] }];
    });
  };
  const framingFor = (v: View, aspect: number, focus: "all" | "cabinets" = "all", heading?: [number, number]): Framing =>
    frameView(v, { min: box.min.toArray() as Framing["position"], max: box.max.toArray() as Framing["position"] }, { aspect, facings, away, points: contentPoints(focus, v), margin: v === "angle" ? ANGLE_MARGIN : undefined, runs: v === "angle" ? runSpaces() : undefined, sides, heading, flanked });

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
    viewAspect = w / h;
    applyLens();
  }
  /** The user has turned or zoomed the model: the lens it was seen through then (a new shape of box starts from it). */
  let held: { fov: number; shift: number; aspect: number; half: number } | null = null;
  /** The box changed while nothing could be drawn. */
  let stale = false;
  /**
   * The box has a new size (a phone folds, a panel opens). The picture is drawn again before the
   * page is painted, so no blank or stretched frame shows in between.
   */
  function resize() {
    if (disposed) return;
    if (lost || capturing || preparing) {
      stale = true;
      return;
    }
    stale = false;
    // folded away or hidden: keep the picture for when it comes back
    if (viewW > 1 && !container.clientWidth) return;
    const [w, h] = size();
    const pr = pixelRatio(w, h);
    if (w === viewW && h === viewH && pr === renderer.getPixelRatio()) return;
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h, false);
    progressive.setSize(renderer.domElement.width, renderer.domElement.height);
    setViewSize(w, h);
    refit();
    if (content) {
      updateFog();
      single();
      progressive.present();
    }
    restart();
  }
  /** The side the three-quarter view is taken from: a new shape of box never turns the room. */
  let heading: [number, number] | undefined;
  const keepHeading = (v: View, f: Framing) => {
    heading = v === "angle" ? [f.position[0] - f.target[0], f.position[2] - f.target[2]] : undefined;
    return f;
  };
  /** Fit the room to the new shape: the same view framed again, or what the user was looking at, all of it. */
  function refit() {
    if (!content) return;
    if (anim) {
      anim = { ...anim, to: framingFor(view, viewAspect, "all", heading) };
      return;
    }
    if (!held) {
      applyFraming(framingFor(view, viewAspect, "all", heading));
      if (view === "top") enterOrtho(viewAspect);
      return;
    }
    const k = zoomFor(held.aspect, viewAspect);
    if (camera === ortho) {
      ortho.top = held.half * k;
      ortho.bottom = -ortho.top;
      ortho.right = ortho.top * viewAspect;
      ortho.left = -ortho.right;
      ortho.updateProjectionMatrix();
      return;
    }
    const was = Math.tan((held.fov * Math.PI) / 360);
    const tan = Math.min(Math.tan(THREE.MathUtils.degToRad(38)), was * k);
    lens = { fov: THREE.MathUtils.radToDeg(Math.atan(tan)) * 2, shift: (held.shift * was) / tan };
    applyLens();
  }
  /** How much wider to look so the room fills a box of aspect `b` as well as it filled one of aspect `a`, from the same spot. */
  function zoomFor(a: number, b: number) {
    const inv = camera.matrixWorldInverse;
    const flat = camera === ortho;
    const mid = flat ? 0 : held!.shift * Math.tan((held!.fov * Math.PI) / 360);
    const p = new THREE.Vector3();
    let [x, y] = [0, 0];
    for (const c of contentPoints()) {
      p.set(...c).applyMatrix4(inv);
      // part of the room is beside or behind the camera: keep the shorter side of the picture
      if (!flat && p.z > -6) return Math.max(1, a / b);
      const z = flat ? 1 : -p.z;
      x = Math.max(x, Math.abs(p.x / z));
      y = Math.max(y, Math.abs(p.y / z - mid));
    }
    return x && y ? Math.max(x / b, y) / Math.max(x / a, y) : 1;
  }
  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => resize()) : null;
  ro?.observe(container);
  const io =
    typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver(
          (e) => {
            onScreen = e[e.length - 1].isIntersecting;
            if (onScreen) request();
          },
          { rootMargin: "80px" },
        )
      : null;
  io?.observe(container);
  resize();

  // ---- context loss
  const onLost = (e: Event) => {
    e.preventDefault();
    lost = true;
    // an empty canvas is white: show the page's own backdrop until the picture is back
    canvas.style.visibility = "hidden";
    opts.onContextLost?.();
  };
  const onRestored = () => {
    lost = false;
    canvas.style.visibility = "";
    // the old ones went with the old context
    roomEnv = steelEnv = null;
    if (progressive.averages) void mirrorRoom();
    if (stale) resize();
    restart();
  };
  canvas.addEventListener("webglcontextlost", onLost, false);
  canvas.addEventListener("webglcontextrestored", onRestored, false);

  // ---- show
  let showSeq = 0;
  /** Settles when the finishes on show have their best photos. */
  let sharp: Promise<unknown> = Promise.resolve();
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
      splash: splashShown(materials, layout.kind),
      layout,
      rand: seeded(hashString(`${layout.areaId}|${materials.finish}`)),
      mirror: !progressive.averages ? undefined : (w, h) => {
        const m = new Reflector(new THREE.PlaneGeometry(w, h), {
          textureWidth: low ? 512 : 1024,
          textureHeight: Math.round((low ? 512 : 1024) * (h / w)),
          clipBias: 0.003,
          multisample: 4,
        });
        // a touch brighter than the room behind the camera really is, as a photographer would light it (0.5 = as it is)
        ((m.material as THREE.ShaderMaterial).uniforms.color.value as THREE.Color).setRGB(0.56, 0.565, 0.56);
        const reflect = m.onBeforeRender.bind(m);
        const { getReflectionCamera } = m as unknown as { getReflectionCamera(c: THREE.Camera): THREE.Camera };
        m.onBeforeRender = (...args: Parameters<THREE.Object3D["onBeforeRender"]>) => {
          if (!mirrorsStale) return;
          getReflectionCamera.call(m, args[2]).layers.enable(MIRROR_LAYER);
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
    const rest = breaths();
    if (progressive.averages) await mirrorRoom(rest);
    const built = await buildArea(ctx, rest);
    // one merged group per run (and one for its wall cabinets), so a run can be cut away
    // for the elevation view and the wall cabinets hidden in the plan view
    const merged = new THREE.Group();
    for (const runGroup of [...built.content.children]) {
      await rest();
      const wrap = new THREE.Group();
      wrap.add(runGroup);
      const m = mergeByMaterial(wrap);
      m.userData.run = runGroup.userData.run;
      m.userData.upper = !!runGroup.userData.upper;
      m.userData.decor = !!runGroup.userData.decor;
      m.userData.prop = !!runGroup.userData.prop;
      m.userData.lamp = !!runGroup.userData.lamp;
      merged.add(m);
    }
    await rest();
    if (seq !== showSeq || disposed) {
      disposeGeometries(merged);
      return;
    }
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
    disposeLive();
    content = merged;
    live = built.live;
    scene.add(content, ...live);
    // light finishes sit on a slightly deeper floor, dark ones on a lighter one, so the cabinets never melt into it
    floorTone = 1 - 0.14 * Math.min(1, Math.max(0, (front.luminance - 0.3) / 0.45));
    // a bar with no back bar is seen from the guest side (the bar die and stools)
    facings = layout.kind === "bar" && built.facings.every((f) => f.island) ? built.facings.map((f) => ({ ...f, n: [-f.n[0], -f.n[1]] as [number, number] })) : built.facings;
    between = layout.kind === "kitchen";
    sides = knownWalls(layout);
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
    flanked = facings.some((f) => {
      if (f.island) return false;
      const along = built.talls.map((t) => ((t[0] - c.x) * f.dir[0] + (t[1] - c.z) * f.dir[1]) / f.length);
      return along.some((a) => a < -0.25) && along.some((a) => a > 0.25);
    });
    // the room: walls, ceiling and end walls, grown so every picture is taken from inside it
    const spots: Array<[number, number]> = [];
    for (const v of ["angle", "front"] as const)
      for (const a of [0.75, 4 / 3, 1.6, 21 / 9, viewAspect]) {
        const f = framingFor(v, a);
        spots.push([f.position[0], f.position[2]]);
      }
    room = buildRoom(layout, lib, spots).group;
    scene.add(room);
    aim = { c, r, cam: angleDirection(facings, away), front: frontDirection(facings) };
    limits();
    stats.textureMs = Math.round(t1 - t0);
    stats.buildMs = Math.round(performance.now() - t1);
    stats.sources = { finish: front.source, ...(stone ? { counter: stone.source } : {}) };
    anim = null;
    cutaway(view);
    applyFraming(keepHeading(view, framingFor(view, viewAspect)));
    if (view === "top") enterOrtho(viewAspect);
    await prepare(rest);
    restart();
    // the supplier's photos take the place of our small ones when they arrive: same color, finer grain
    sharp = Promise.all([front.sharp, stone?.sharp]).then((better) => {
      if (!better.some(Boolean) || seq !== showSeq || disposed) return;
      stats.sources = { finish: front.source, ...(stone ? { counter: stone.source } : {}) };
      lightFor(view);
      restart();
    });
  }

  /** Pauses for the page between pieces of work, once 20 ms of it have gone by. */
  function breaths() {
    let t = performance.now();
    return async () => {
      if (performance.now() - t < 20) return;
      await new Promise((r) => setTimeout(r, 0));
      t = performance.now();
    };
  }

  /** Let the graphics driver build the shaders beside the page, not in front of it. */
  async function prepare(rest: () => Promise<void>) {
    preparing++;
    try {
      await rest();
      if (disposed || lost) return;
      renderer.setRenderTarget(progressive.sample);
      const ready = renderer.compileAsync(scene, camera);
      renderer.setRenderTarget(null);
      await Promise.race([Promise.all([ready, progressive.prepare()]), new Promise((r) => setTimeout(r, 4000))]);
      // shaders are checked and photos go to the GPU one at a time, not all with the first picture
      for (const p of renderer.info.programs ?? []) {
        await rest();
        if (disposed || lost) return;
        p.getUniforms();
      }
      const maps = new Set<THREE.Texture>();
      scene.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshPhysicalMaterial | undefined;
        for (const t of [m?.map, m?.normalMap, m?.roughnessMap]) if (t) maps.add(t);
      });
      for (const t of maps) {
        await rest();
        if (disposed || lost) return;
        renderer.initTexture(t);
      }
    } catch {
      // the first picture builds them then
    } finally {
      preparing--;
      if (stale) resize();
    }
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
    content?.children.forEach((o) => (o.visible = !hidden.has(o.userData.run) && !(plan && (o.userData.upper || o.userData.decor)) && !(o.userData.lamp && v !== "angle" && v !== null)));
    room?.children.forEach((o) => {
      // wall tops show only in the plan view, the ceiling everywhere else
      if (o.userData.cap) o.visible = plan;
      else if (o.userData.ceiling) o.visible = !plan;
    });
    box.makeEmpty();
    content?.children.forEach((o) => {
      if (o.visible && !o.userData.lamp) box.expandByObject(o);
    });
    if (box.isEmpty()) box.set(new THREE.Vector3(-50, 0, -10), new THREE.Vector3(50, 90, 30));
    lightFor(v);
  }

  /**
   * Aims the light at the walls in view. Countertops and the floor lie in more light than doors
   * do, by an amount that depends on the room: their colors are set against it, so the stone
   * keeps its photo's color in every kitchen.
   */
  function lightFor(v: View | null) {
    if (!aim) return;
    const seen = facings.filter((f) => !f.island && (v !== "front" || f.n[0] * aim!.front[0] + f.n[1] * aim!.front[1] > 0.5));
    const top = rig.aim(aim.c, aim.r, seen.length ? seen : facings, v === "front" ? aim.front : aim.cam, v === "top");
    lib.lightTops(top, v !== "top");
    (floor.material as THREE.MeshPhysicalMaterial).color.setScalar(floorTone / top);
  }

  function setView(v: View) {
    view = v;
    cutaway(v);
    limits();
    const to = keepHeading(v, framingFor(v, viewAspect));
    if (!motionOK || !content) {
      anim = null;
      applyFraming(to);
      if (v === "top") enterOrtho(viewAspect);
      restart();
      return;
    }
    // leaving the plan: pick up from the perspective camera's plan position
    anim = { from: currentFraming(), to, t0: performance.now(), ms: 650 };
    restart();
  }

  async function capture(o: CaptureOptions): Promise<Blob> {
    await Promise.race([sharp, new Promise((r) => setTimeout(r, SHARP_WAIT_MS))]);
    if (disposed) throw new Error("scene disposed");
    const maxDim = renderer.capabilities.maxTextureSize || 4096;
    const sc = Math.min(1, maxDim / Math.max(o.width, o.height));
    const W = Math.max(16, Math.round(o.width * sc));
    const H = Math.max(16, Math.round(o.height * sc));
    const saved = { framing: currentFraming(), pr: renderer.getPixelRatio(), w: viewW, h: viewH, plan: camera === ortho };
    const savedAnim = anim;
    const savedHeld = held;
    anim = null;
    capturing = true;
    renderer.setPixelRatio(1);
    renderer.setSize(W, H, false);
    progressive.setSize(W, H);
    setViewSize(W, H);
    const v = o.view ?? (saved.plan ? "top" : null);
    if (o.view && o.view !== view) cutaway(o.view);
    if (v) {
      applyFraming(framingFor(v, W / H, o.frame === "cabinets" && v !== "top" ? "cabinets" : "all"));
      if (v === "top") enterOrtho(W / H);
    } else applyFraming({ ...saved.framing });
    updateFog();
    try {
      await draw();
      const type = o.type || "image/png";
      return await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("capture failed"))), type, type === "image/jpeg" ? o.quality ?? 0.9 : undefined));
    } finally {
      capturing = false;
      if (!disposed) {
        renderer.setPixelRatio(saved.pr);
        renderer.setSize(saved.w, saved.h, false);
        progressive.setSize(renderer.domElement.width, renderer.domElement.height);
        setViewSize(saved.w, saved.h);
        if (o.view && o.view !== view) cutaway(view);
        applyFraming(saved.framing);
        if (saved.plan) enterOrtho(viewAspect);
        anim = savedAnim;
        held = savedHeld;
        if (stale) resize();
        restart();
      }
    }
  }

  /** The full average for a saved picture, in short goes so the page stays awake between them. */
  async function draw() {
    const mirrors = live.length > 0;
    if (!progressive.averages || mirrors) single();
    if (progressive.averages) {
      progressive.reset();
      const t0 = performance.now();
      let batch = 2;
      const tired = (i: number) => performance.now() - t0 > (i >= ENOUGH ? SAVED_MS : i >= FEW ? 2 * SAVED_MS : Infinity);
      for (let i = 0; i < SAVED[tier] && !tired(i); ) {
        const t = performance.now();
        const end = Math.min(SAVED[tier], i + batch);
        while (i < end) sample(i++);
        await gpuDone(gl);
        if (disposed || lost) throw new Error("the picture was interrupted");
        batch = Math.min(16, Math.max(1, Math.round((batch * BATCH_MS) / Math.max(1, performance.now() - t))));
      }
    }
    progressive.present();
    stats.calls = renderer.info.render.calls;
    stats.triangles = renderer.info.render.triangles;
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
    disposed = true;
    if (raf) cancelAnimationFrame(raf);
    ro?.disconnect();
    io?.disconnect();
    canvas.removeEventListener("webglcontextlost", onLost);
    canvas.removeEventListener("webglcontextrestored", onRestored);
    controls?.dispose();
    for (const o of [content, room]) if (o) disposeGeometries(o);
    floor.geometry.dispose();
    lib.dispose();
    roomEnv?.dispose();
    steelEnv?.dispose();
    progressive.dispose();
    rig.dispose();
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
        progressive,
        rig,
        request,
        /** A fixed close-up (world inches), level lens. */
        look: (position: Framing["position"], tgt: Framing["target"], fov: number) => {
          view = "angle";
          cutaway("angle");
          applyFraming({ position, target: tgt, fov, up: [0, 1, 0], shift: 0 });
          restart();
        },
      };
    },
  } as PlanScene;
}
