// The live 3D bathroom. Load on demand: import("@/lib/vanity/scene").
//
//   const s = createVanityScene(el);
//   await s.show(design);
//   s.setOpen(true);
//   const jpg = await s.capture({ width: 1600, height: 1200 });
import * as THREE from "three";
import { softShadowsWork } from "@/lib/softShadows";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import { disposeGeometries, projectUVs } from "@/lib/plans/render3d/geom";
import { layoutCabinet } from "../cabinet";
import { layoutVanity } from "../layout";
import type { VanityDesign, VanityLayout } from "../types";
import { buildMirror, buildVanity, dressing, mirrorHeight, openOut, type Moving } from "./build";
import { DIRS, FOV, frameShot, sceneAsk, type Shot, type ShotAsk } from "./frame";
import type { GrainPlan } from "./grain";
import { SHARE, makeEnvironment, makeRig } from "./light";
import { Progressive, spread } from "./progressive";
import { Surfaces, breathe } from "./surfaces";

export type VanityView = "angle" | "front" | "close";

export interface VanityScene {
  show(d: VanityDesign): Promise<void>;
  setOpen(open: boolean): void;
  setView(v: VanityView): void;
  /** Back to the opening view, after turning or zooming. */
  reset(): void;
  capture(o: { width: number; height: number; view?: VanityView; tight?: boolean; type?: "image/png" | "image/jpeg"; quality?: number }): Promise<Blob>;
  /** Full screen: pinch and wheel zoom are on. In the page they would fight the scrolling. */
  setFree(on: boolean): void;
  /** Turn by this many degrees (arrow keys). */
  turn(degrees: number): void;
  /** Stop drawing while the 3D is off screen. */
  setActive(on: boolean): void;
  resize(): void;
  dispose(): void;
  readonly canvas: HTMLCanvasElement;
  readonly stats: { samples: number; finish: string; counter: string; calls: number; triangles: number; frameMs: number };
}

export interface VanitySceneOptions {
  quality?: "auto" | "high" | "low";
  interactive?: boolean;
  onLost?: () => void;
  /** The first finished picture is on screen. */
  onFirstPicture?: () => void;
}

const PHOTO_WAIT = 9000;
/** The graphics chip gets this long to prepare in the background; after that the picture is drawn anyway. */
const CHIP_WAIT = 1500;
/** A resting picture is the average of many, each a hair apart: the photos may be read this much finer. */
const SHARP = 0.55;

const MIRROR_SHADER = {
  name: "VanityMirror",
  uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null } },
  vertexShader: `uniform mat4 textureMatrix; varying vec4 vP;
void main() { vP = textureMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  // silvered glass: a touch darker and cooler than the room it shows
  fragmentShader: `uniform vec3 color; uniform sampler2D tDiffuse; varying vec4 vP;
void main() { gl_FragColor = vec4(texture2DProj(tDiffuse, vP).rgb * color, 1.0); }`,
};

function isSmall() {
  if (typeof window === "undefined") return false;
  return !!window.matchMedia?.("(pointer: coarse)").matches && Math.min(screen.width, screen.height) < 820;
}

export function createVanityScene(container: HTMLElement, opts: VanitySceneOptions = {}): VanityScene {
  const low = opts.quality === "low" || (opts.quality !== "high" && isSmall());
  const interactive = opts.interactive !== false;
  const still = typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const SAMPLES = low ? 56 : 96;

  const canvas = document.createElement("canvas");
  canvas.style.cssText = "display:block;width:100%;height:100%;outline:none;";
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "3D picture of your vanity. Drag to turn it.");
  container.appendChild(canvas);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: "high-performance" });
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = true;
  // the average of many pictures softens plain shadows too, so the resting picture is the same either way
  renderer.shadowMap.type = softShadowsWork(renderer) ? THREE.PCFShadowMap : THREE.BasicShadowMap;
  renderer.info.autoReset = false;

  const progressive = new Progressive(renderer, low ? 2 : 4);
  let env = makeEnvironment(renderer);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#CFC8BC");
  const rig = makeRig(low ? 1024 : 2048);
  scene.add(rig.group);
  const surfaces = new Surfaces({ maxTexture: low ? 1024 : 2048, anisotropy: Math.min(low ? 8 : 16, renderer.capabilities.getMaxAnisotropy()) }, env.texture, () => restart());

  const camera = new THREE.PerspectiveCamera(FOV, 1, 4, 2000);
  const target = new THREE.Vector3(0, 40, 8);
  let view: VanityView = "angle";

  // ---- what is in the room
  let content: THREE.Group | null = null;
  let room: THREE.Group | null = null;
  let mirrors: Reflector[] = [];
  /** The vanity, and what hangs over it, for the camera. */
  let body = { min: [-18, 12, 0] as const as readonly [number, number, number], max: [18, 34, 21] as const as readonly [number, number, number] };
  let over: ShotAsk["over"] = null;
  let moving: Moving[] = [];
  let shown: VanityDesign | null = null;
  let frameBox = new THREE.Box3(new THREE.Vector3(-30, 0, 0), new THREE.Vector3(30, 76, 22));
  let closeBox = frameBox.clone();
  let tight = false;
  let half = 18;

  const stats = { samples: 0, finish: "", counter: "", calls: 0, triangles: 0, frameMs: 0 };

  // While a picture is made for the email, the customer keeps seeing the one they had.
  let held: { el: HTMLCanvasElement; until: number } | null = null;

  // ---- camera
  let w = 1;
  let h = 1;
  /** The picture moved like a shift lens: parts of its width and height, right and down. */
  const lens = { x: 0, y: 0 };
  /** Point the lens, and move the picture by a part of a pixel for the average of many. */
  function aimLens(W: number, H: number, ax = 0, ay = 0) {
    camera.setViewOffset(W, H, ax - lens.x * W, ay - lens.y * H, W, H);
  }
  interface Place {
    pos: THREE.Vector3;
    target: THREE.Vector3;
    lens: { x: number; y: number };
  }
  const asPlace = (s: Shot): Place => {
    const t = new THREE.Vector3(...s.target);
    return { pos: t.clone().addScaledVector(new THREE.Vector3(...s.dir), s.dist), target: t, lens: { x: s.lens[0], y: s.lens[1] } };
  };
  /** picture: for a picture to send, not for the page: no buttons lie over it. */
  function fit(v: VanityView, W: number, H: number, picture = busy): Place {
    const [az0, el] = DIRS[v];
    // never look through a side wall
    const [wl, wr] = [!!shown?.wallLeft, !!shown?.wallRight];
    let az = wl && !wr ? -az0 : az0;
    if (v === "close") {
      const b = closeBox;
      const ask: ShotAsk = { W, H, fov: FOV, az, el, body: { min: b.min.toArray(), max: b.max.toArray() }, over: null, fill: 0, close: 0, floor: 0.03 };
      return asPlace(frameShot(ask));
    }
    const ask = (): ShotAsk => sceneAsk({ W, H, az, el, body, over, picture, tight, big: free && !picture ? { pull: openTo ? out : 0 } : undefined });
    let shot = frameShot(ask());
    if (wl && wr && v === "angle")
      // between two walls the camera stays inside them
      for (let i = 0; i < 3; i++) {
        az = -Math.min(0.138, Math.atan(Math.max(0, half - 3) / shot.dist));
        shot = frameShot(ask());
      }
    return asPlace(shot);
  }
  /** How far the vanity turns to each side. Beside a wall the camera stops before it would stand in that wall. */
  function turns(d: number): [number, number] {
    const inside = Math.asin(Math.min(0.84, Math.max(0.05, (half - 2) / d)));
    return [shown?.wallLeft ? -inside : -1, shown?.wallRight ? inside : 1];
  }
  function place(f: Place) {
    camera.position.copy(f.pos);
    target.copy(f.target);
    lens.x = f.lens.x;
    lens.y = f.lens.y;
    if (controls) {
      controls.target.copy(target);
      const d = f.pos.distanceTo(f.target);
      controls.minDistance = d * 0.35;
      controls.maxDistance = d * 1.35;
      const [a, b] = turns(d);
      controls.minAzimuthAngle = a;
      controls.maxAzimuthAngle = b;
    }
    camera.lookAt(target);
  }

  let controls: OrbitControls | null = null;
  let touched = false;
  /** Full screen. */
  let free = false;
  /** How far the open fronts stand out. */
  let out = 0;
  if (interactive) {
    controls = new OrbitControls(camera, canvas);
    controls.enableDamping = !still;
    controls.dampingFactor = 0.1;
    controls.enablePan = false;
    controls.rotateSpeed = 0.55;
    controls.zoomSpeed = 0.7;
    controls.minAzimuthAngle = -1;
    controls.maxAzimuthAngle = 1;
    controls.enableZoom = false;
    controls.minPolarAngle = 0.75;
    controls.maxPolarAngle = Math.PI / 2 + 0.02;
    controls.addEventListener("start", () => {
      if (held && held.until !== Infinity) held.until = 0;
      touched = true;
      anim = null;
    });
    controls.addEventListener("change", () => move());
    // phones: a sideways finger turns the vanity, an up and down finger still scrolls the page
    canvas.style.touchAction = window.matchMedia?.("(pointer: coarse)").matches ? "pan-y" : "none";
  }

  // ---- drawing
  let raf = 0;
  let active = true;
  let disposed = false;
  let lost = false;
  let busy = false;
  let lastMove = 0;
  let mode: "moving" | "resting" | "done" = "moving";
  let anim: { from: Place; to: Place; t0: number; ms: number } | null = null;
  let openNow = 0;
  let openTo = 0;
  let first = true;

  function tick() {
    if (!raf && active && !disposed && !lost && !busy) raf = requestAnimationFrame(frame);
  }
  function move() {
    lastMove = performance.now();
    mode = "moving";
    tick();
  }
  function restart() {
    if (mode === "done") mode = "moving";
    lastMove = performance.now() - 200;
    mode = "moving";
    tick();
  }

  function still1(W: number, H: number) {
    aimLens(W, H);
    rig.place("rest");
    surfaces.setSharp(1);
    progressive.reset();
    progressive.add(scene, camera);
  }
  /** One of the many pictures. fade: the first ones take over softly from the picture of the turning vanity. */
  function sample(i: number, W: number, H: number, fade: boolean) {
    rig.place(i);
    surfaces.setSharp(SHARP);
    const s = spread(i * 3 + 7);
    aimLens(W, H, s[0] - 0.5, s[1] - 0.5);
    progressive.add(scene, camera, fade && i < 24 ? 2 / (i + 8) : 1 / (i + 1));
  }

  function frame(now: number) {
    raf = 0;
    if (!content || disposed || lost) return;
    renderer.info.reset();
    const t0 = performance.now();
    if (Math.abs(openTo - openNow) > 0.0005) {
      openNow = still ? openTo : openNow + (openTo - openNow) * 0.14;
      if (Math.abs(openTo - openNow) < 0.002) openNow = openTo;
      moving.forEach((m) => m.open(openNow));
      lastMove = now;
      mode = "moving";
    }
    if (anim) {
      const k = Math.min(1, (now - anim.t0) / anim.ms);
      const e = 1 - (1 - k) ** 3;
      camera.position.lerpVectors(anim.from.pos, anim.to.pos, e);
      target.lerpVectors(anim.from.target, anim.to.target, e);
      lens.x = anim.from.lens.x + (anim.to.lens.x - anim.from.lens.x) * e;
      lens.y = anim.from.lens.y + (anim.to.lens.y - anim.from.lens.y) * e;
      controls?.target.copy(target);
      camera.lookAt(target);
      if (k >= 1) {
        place(anim.to);
        anim = null;
      }
      lastMove = now;
      mode = "moving";
    }
    controls?.update();
    const dw = renderer.domElement.width;
    const dh = renderer.domElement.height;
    if (mode === "moving") {
      still1(dw, dh);
      progressive.present();
      if (now - lastMove > 90) {
        mode = "resting";
        stats.samples = 0;
      }
    } else if (mode === "resting") {
      const per = stats.frameMs < 7 ? 2 : 1;
      for (let k = 0; k < per && stats.samples < SAMPLES; k++) sample(stats.samples++, dw, dh, true);
      progressive.present();
      if (first && stats.samples > 10) {
        first = false;
        opts.onFirstPicture?.();
      }
      if (stats.samples >= SAMPLES) {
        mode = "done";
        aimLens(dw, dh);
      }
    }
    if (held && held.until !== Infinity && (stats.samples > 10 || now > held.until)) {
      held.el.remove();
      held = null;
    }
    stats.calls = renderer.info.render.calls;
    stats.triangles = renderer.info.render.triangles;
    stats.frameMs = stats.frameMs * 0.8 + (performance.now() - t0) * 0.2;
    if (mode !== "done") tick();
  }

  // ---- size
  /** The averages and the mirrors follow the size of the picture. */
  function sizeAll() {
    const { width, height } = renderer.domElement;
    progressive.setSize(width, height);
    for (const r of mirrors) sizeMirror(r);
  }
  function sizeMirror(r: Reflector) {
    const { width, height } = renderer.domElement;
    const k = Math.min(1, (low ? 1024 : 1536) / Math.max(width, height));
    r.getRenderTarget().setSize(Math.max(2, Math.round(width * k)), Math.max(2, Math.round(height * k)));
  }
  // the mirror draws only the part of its picture that the glass shows
  const corner = new THREE.Vector3();
  function trimMirror(r: Reflector, cam: THREE.Camera) {
    const rt = r.getRenderTarget();
    const b = r.geometry.boundingBox ?? (r.geometry.computeBoundingBox(), r.geometry.boundingBox!);
    let [x0, y0, x1, y1] = [1, 1, -1, -1];
    for (let i = 0; i < 4; i++) {
      corner.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, 0).applyMatrix4(r.matrixWorld).project(cam);
      x0 = Math.min(x0, corner.x);
      x1 = Math.max(x1, corner.x);
      y0 = Math.min(y0, corner.y);
      y1 = Math.max(y1, corner.y);
    }
    // the camera behind the glass sees left and right swapped, around its own (moved) middle
    const off = 2 * cam.projectionMatrix.elements[8];
    const [a, c] = [Math.max(0, Math.floor(((1 - x1 - off) / 2) * rt.width) - 3), Math.min(rt.width, Math.ceil(((1 - x0 - off) / 2) * rt.width) + 3)];
    const [d, e] = [Math.max(0, Math.floor(((y0 + 1) / 2) * rt.height) - 3), Math.min(rt.height, Math.ceil(((y1 + 1) / 2) * rt.height) + 3)];
    rt.scissorTest = true;
    rt.scissor.set(a, d, Math.max(1, c - a), Math.max(1, e - d));
  }

  function resize() {
    if (disposed || busy) return;
    const nw = container.clientWidth;
    const nh = container.clientHeight;
    if (held && held.until !== Infinity) held.until = 0;
    // put away for a moment (the quote step on a phone): keep the picture and the customer's angle
    if (!nw || !nh) return;
    const was = camera.aspect;
    const from = touched ? fit(view, w, h) : null;
    w = nw;
    h = nh;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    sizeAll();
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const to = fit(view, w, h);
    // a move that is still running would end where the old size wanted it
    if (!touched) anim = null;
    if (!from) place(to);
    else if (Math.abs(was - camera.aspect) > 0.05) {
      // the phone folded, unfolded or turned: the customer's own angle stays, only the distance follows the new shape
      const k = to.pos.distanceTo(to.target) / from.pos.distanceTo(from.target);
      const at = to.target.clone().add(target).sub(from.target);
      place({ pos: at.clone().add(camera.position.clone().sub(target).multiplyScalar(k)), target: at, lens: to.lens });
    }
    move();
  }
  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => resize()) : null;
  ro?.observe(container);
  resize();

  const onLost = (e: Event) => {
    e.preventDefault();
    lost = true;
    opts.onLost?.();
  };
  const onBack = () => {
    lost = false;
    env.dispose();
    env = makeEnvironment(renderer);
    surfaces.setEnv(env.texture);
    move();
  };
  canvas.addEventListener("webglcontextlost", onLost);
  canvas.addEventListener("webglcontextrestored", onBack);

  // ---- the room around it
  function buildRoom(d: VanityDesign, half: number, L: VanityLayout | null): THREE.Group {
    const g = new THREE.Group();
    const wall = surfaces.wall(d.wall);
    const fl = surfaces.floor();
    const flat = (W: number, H: number, mat: THREE.Material, size: [number, number], off: [number, number] = [0, 0]) => {
      const geo = new THREE.PlaneGeometry(W, H);
      projectUVs(geo, { vAxis: "y", offset: off });
      const uv = geo.getAttribute("uv") as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / size[0], uv.getY(i) / size[1]);
      const m = new THREE.Mesh(geo, mat);
      m.receiveShadow = true;
      return m;
    };
    // wider than any picture can show, also when the vanity is turned in full screen
    const back = flat(1400, 300, wall.mat, wall.size, [wall.size[0] / 2, wall.size[1] * 0.1]);
    back.position.set(0, 150, 0);
    g.add(back);
    const lightGeo = new THREE.PlaneGeometry(1400, 300);
    const lu = lightGeo.getAttribute("uv") as THREE.BufferAttribute;
    // the picture of the light covers 400 x 190 in around the vanity; past it the last tone goes on
    for (let i = 0; i < lu.count; i++) lu.setXY(i, ((lu.getX(i) - 0.5) * 1400) / 400 + 0.5, ((lu.getY(i) - 0.5) * 300 + 150 - 72) / 190 + 0.5);
    const glow = new THREE.Mesh(lightGeo, surfaces.common("falloff"));
    const both = d.wallLeft && d.wallRight;
    glow.position.set(both ? 40 : 0, 150, 0.02);
    glow.scale.x = d.wallLeft && !d.wallRight ? -1 : 1;
    g.add(glow);
    const ground = flat(1400, 700, fl.mat, fl.size, [half + 9, 5]);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, 0, 350);
    g.add(ground);
    // only the mirror sees the rest of the room
    const far = new THREE.Group();
    const add = (W: number, H: number, mat: THREE.Material, p: [number, number, number], ry: number, rx = 0) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(W, H), mat);
      m.position.set(...p);
      m.rotation.set(rx, ry, 0);
      far.add(m);
    };
    add(560, 104, surfaces.common("far"), [0, 52, 150], Math.PI);
    add(560, 300, surfaces.common("far-ceiling"), [0, 104, 150], 0, Math.PI / 2);
    far.traverse((o) => {
      o.layers.set(1);
      o.castShadow = false;
    });
    g.add(far);
    // the corner under a floating vanity, where little light gets in
    if (L) {
      const pad = 9;
      const shade = (W: number, H: number, p: [number, number, number], rx: number) => {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(W, H), surfaces.common("shadow"));
        m.position.set(...p);
        m.rotation.x = rx;
        m.renderOrder = 1;
        g.add(m);
      };
      shade(L.W + 2 * pad, (L.D + pad) * 2, [0, 0.03, 0], -Math.PI / 2);
      if (L.y0 > 3 && !L.toeKick) shade(L.W + 2 * pad, L.y0 + 14, [0, (L.y0 + 14) / 2 - 2, 0.03], 0);
      // a side wall: seen from inside the room only, so it never hides the vanity
      for (const [on, s] of [[d.wallLeft, -1], [d.wallRight, 1]] as const) {
        if (!on) continue;
        // what this wall gets from the window and the sky, and what it still misses of the light in a real room
        const sun = both ? SHARE.window * 0.12 + SHARE.sky * 0.3 : SHARE.window;
        const sideWall = flat(150, 190, surfaces.wall(d.wall, Math.max(0.02, 0.72 - sun - SHARE.bounce)).mat, wall.size, [wall.size[0] / 2, wall.size[1] * 0.1]);
        sideWall.rotation.y = (-s * Math.PI) / 2;
        sideWall.position.set(s * (L.W / 2 + 0.02), 95, 75);
        g.add(sideWall);
      }
    }
    return g;
  }

  // ---- getting ready without a pause: programs and photos go to the graphics chip piece by piece, before the swap
  const sent = new WeakSet<THREE.Texture>();
  const within = (p: Promise<unknown>) => Promise.race([p, new Promise((r) => setTimeout(r, CHIP_WAIT))]);
  async function getReady(things: THREE.Object3D[], current: () => boolean) {
    // one thing of each material is enough
    const one = new Map<THREE.Material, THREE.Object3D>();
    const fresh: THREE.Texture[] = [];
    for (const t of things)
      t.traverse((o) => {
        const mat = (o as THREE.Mesh).material as THREE.MeshPhysicalMaterial | undefined;
        if (!mat || one.has(mat)) return;
        one.set(mat, o);
        for (const x of [mat.map, mat.normalMap, mat.roughnessMap])
          if (x && !sent.has(x)) {
            sent.add(x);
            fresh.push(x);
          }
      });
    const g = new THREE.Group();
    g.children = [...one.values()];
    const programs = within(progressive.prepare(g, camera, scene));
    let t0 = performance.now();
    for (const x of fresh) {
      if (!current()) return;
      renderer.initTexture(x);
      if (performance.now() - t0 < 12) continue;
      await breathe();
      t0 = performance.now();
    }
    await programs;
  }
  /** While the first photos travel: the programs they will need, and the room around the vanity. */
  const standIns: THREE.Material[] = [];
  async function warmUp(d: VanityDesign) {
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(12).fill(1), 3));
    const ask = (mats: THREE.Material[]) => {
      const g = new THREE.Group();
      for (const m of mats) g.add(new THREE.Mesh(geo, m));
      // only a head start: what fails here is done again with the picture
      getReady([g], () => !disposed).catch(() => undefined);
    };
    standIns.push(...surfaces.standIns(d.finish, d.counter));
    ask([...standIns, surfaces.metal(d.metal), surfaces.common("gap"), surfaces.common("bowl"), surfaces.common("leaf"), surfaces.common("towel"), surfaces.common("soap")]);
    for (const make of [() => surfaces.wall(d.wall).mat, () => surfaces.floor().mat, () => surfaces.common("far"), () => surfaces.common("falloff")]) {
      await breathe();
      if (disposed) return;
      ask([make()]);
    }
  }

  // ---- show
  function throwAway(groups: Array<THREE.Group | null>, glass: Reflector[]) {
    for (const o of groups) {
      if (!o) continue;
      scene.remove(o);
      disposeGeometries(o);
    }
    for (const r of glass) {
      scene.remove(r);
      r.dispose();
      r.geometry.dispose();
    }
  }
  let seq = 0;
  async function show(d: VanityDesign) {
    const me = ++seq;
    if (me === 1) void warmUp(d);
    const wood = surfaces.finish(d.finish);
    const withVanity = d.piece !== "cabinet";
    const stone = surfaces.stone(d.counter);
    const wall = surfaces.wall(d.wall);
    await Promise.race([Promise.all([wood.ready, stone.ready, wall.ready]), new Promise((r) => setTimeout(r, PHOTO_WAIT))]);
    if (me !== seq || disposed) return;

    const L = layoutVanity(d);
    const C = d.piece === "vanity" ? null : layoutCabinet(d.cabinet);
    const g = new THREE.Group();
    const parts: Moving[] = [];
    const top = withVanity ? L.counterTop : 34;
    let plan: GrainPlan | undefined;
    if (withVanity) {
      const v = buildVanity(d, L, surfaces);
      g.add(v.fixed, ...v.moving.map((m) => m.group));
      parts.push(...v.moving);
      plan = v.plan;
      g.add(dressing(surfaces, L, { left: d.wallLeft, right: d.wallRight }));
    }
    // the mirror starts above the faucet
    const clear = d.sink === "vessel" ? (d.faucet === "wall" ? 13 : 14) : d.faucet === "wall" ? 9.5 : C ? 8 : 9;
    const baseY = withVanity ? top + clear : 44;
    const m = buildMirror(d, C, { cx: 0, y0: baseY, W: withVanity ? L.W : d.cabinet.width }, surfaces, plan);
    g.add(m.fixed);
    const live = m.mirrors.map((src) => {
      const r = new Reflector(src.geometry, { color: 0xffffff, textureWidth: 64, textureHeight: 64, clipBias: 0.002, multisample: low ? 2 : 4, shader: MIRROR_SHADER });
      ((r.material as THREE.ShaderMaterial).uniforms.color.value as THREE.Color).setRGB(0.86, 0.885, 0.88);
      r.position.copy(src.position);
      (r as unknown as { getReflectionCamera: (c: THREE.Camera) => THREE.Camera }).getReflectionCamera(camera).layers.enable(1);
      const draw = r.onBeforeRender;
      r.onBeforeRender = function (this: Reflector, ...a: Parameters<typeof draw>) {
        trimMirror(r, a[2]);
        draw.apply(this, a);
      };
      sizeMirror(r);
      return r;
    });
    const mh = C ? C.H : mirrorHeight(withVanity ? L.W : d.cabinet.width);
    const halfNow = (withVanity ? L.W : d.cabinet.width) / 2;
    const around = buildRoom(d, halfNow, withVanity ? L : null);
    await getReady([g, around], () => me === seq && !disposed);
    if (me !== seq || disposed) {
      throwAway([g, around], live);
      return;
    }

    // swap in one go
    throwAway([content, room], mirrors);
    content = g;
    out = withVanity ? openOut(L) : 0;
    mirrors = live;
    half = halfNow;
    moving = parts;
    room = around;
    // the real wood and stone hold the programs now
    for (const m of standIns.splice(0)) m.dispose();
    scene.add(room, content, ...live);
    moving.forEach((p) => p.open(openNow));

    const was = frameBox.clone();
    const ow = (C ? d.cabinet.width : d.sinks === 2 && L.W >= 60 ? L.W * 0.86 : Math.max(18, Math.min(L.W * 0.72, 44))) / 2;
    if (withVanity) {
      body = { min: [-L.W / 2 - L.overLeft, L.y0 > 3 && !L.toeKick ? L.y0 : 0, 0], max: [L.W / 2 + L.overRight, L.counterTop + (d.sink === "vessel" && !L.apron ? 5 : 0), L.D + L.overFront] };
      // a mirror cabinet is part of the order: always whole. A plain mirror may run off the top.
      over = { half: ow, top: baseY + mh, least: C ? baseY + mh : L.counterTop + 18, out: C ? C.proud : 1 };
    } else {
      body = { min: [-half, baseY, 0], max: [half, baseY + mh, C?.proud ?? 1] };
      over = null;
    }
    frameBox = new THREE.Box3(new THREE.Vector3(...body.min), new THREE.Vector3(Math.max(half, ow), baseY + mh, body.max[2]));
    closeBox = withVanity ? new THREE.Box3(new THREE.Vector3(-L.W / 2 - 0.3, L.y0 + 1, L.D - 4), new THREE.Vector3(half * 0.35, L.counterTop + 3, L.D)) : frameBox.clone();
    const c = new THREE.Vector3(0, (L.y0 + baseY + mh) / 2, 12);
    rig.from(d.wallLeft && d.wallRight ? 0 : d.wallLeft ? 1 : -1);
    rig.aim(c, Math.max(52, half + 26));
    const moved = !was.equals(frameBox);
    const before = shown;
    shown = d;
    if (!before || (moved && !touched)) place(fit(view, w, h));
    else if (moved) {
      // keep the customer's own angle; step back or in to fit the new size
      const k = frameBox.getSize(new THREE.Vector3()).length() / was.getSize(new THREE.Vector3()).length();
      const to = fit(view, w, h);
      const dir = camera.position.clone().sub(target).multiplyScalar(k);
      place({ pos: to.target.clone().add(dir), target: to.target, lens: to.lens });
    }
    stats.finish = wood.source;
    stats.counter = stone.source;
    move();
    lastMove = performance.now() - 80;
  }

  function setView(v: VanityView) {
    view = v;
    touched = false;
    const to = fit(v, w, h);
    if (still) place(to);
    else anim = { from: { pos: camera.position.clone(), target: target.clone(), lens: { ...lens } }, to, t0: performance.now(), ms: 700 };
    move();
  }

  function holdPicture() {
    if (held || !container.clientWidth || !progressive.count) return;
    const el = document.createElement("canvas");
    el.width = canvas.width;
    el.height = canvas.height;
    el.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none;";
    progressive.present();
    el.getContext("2d")?.drawImage(canvas, 0, 0);
    container.appendChild(el);
    held = { el, until: Infinity };
  }

  // one picture at a time: two at once would change each other's size
  let line: Promise<unknown> = Promise.resolve();
  function capture(o: Parameters<VanityScene["capture"]>[0]): Promise<Blob> {
    const p = line.then(() => shoot(o));
    line = p.catch(() => undefined);
    return p;
  }
  async function shoot(o: Parameters<VanityScene["capture"]>[0]): Promise<Blob> {
    if (!content || disposed) throw new Error("nothing to capture");
    busy = true;
    // the cabinet big, the mirror running off the top: not when a mirror cabinet is part of the order
    tight = Boolean(o.tight) && shown?.piece === "vanity";
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    const keep = { pos: camera.position.clone(), target: target.clone(), lens: { ...lens }, aspect: camera.aspect };
    holdPicture();
    try {
      renderer.setPixelRatio(1);
      renderer.setSize(o.width, o.height, false);
      sizeAll();
      camera.aspect = o.width / o.height;
      camera.updateProjectionMatrix();
      // closed, whatever the page shows now
      moving.forEach((p) => p.open(0));
      place(fit(o.view ?? view, o.width, o.height));
      camera.updateMatrixWorld();
      const n = low ? 40 : 72;
      for (let i = 0; i < n; i++) {
        sample(i, o.width, o.height, false);
        // let the page breathe: a phone must not freeze while the picture is made
        if (i % 12 === 11) await new Promise((r) => setTimeout(r, 0));
      }
      progressive.present();
      return await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("capture failed"))), o.type ?? "image/jpeg", o.quality ?? 0.9));
    } finally {
      busy = false;
      moving.forEach((p) => p.open(openNow));
      camera.aspect = keep.aspect;
      camera.updateProjectionMatrix();
      place(keep);
      resize();
      stats.samples = 0;
      if (held) held.until = performance.now() + 700;
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (raf) cancelAnimationFrame(raf);
    ro?.disconnect();
    canvas.removeEventListener("webglcontextlost", onLost);
    canvas.removeEventListener("webglcontextrestored", onBack);
    controls?.dispose();
    for (const r of mirrors) r.dispose();
    for (const o of [content, room]) if (o) disposeGeometries(o);
    surfaces.dispose();
    rig.dispose();
    env.dispose();
    progressive.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    canvas.remove();
  }

  return {
    show,
    setView,
    reset: () => setView("angle"),
    capture,
    dispose,
    resize,
    canvas,
    setOpen(on) {
      openTo = on ? 1 : 0;
      // full screen there is room to step back, so the open drawers stay in the picture
      if (free && shown && !touched) setView(view);
      move();
    },
    setFree(on) {
      if (controls) controls.enableZoom = on;
      canvas.style.touchAction = on ? "none" : window.matchMedia?.("(pointer: coarse)").matches ? "pan-y" : "none";
      free = on;
      if (!on && shown) setView("angle");
    },
    turn(degrees) {
      anim = null;
      touched = true;
      const d = camera.position.clone().sub(target);
      const [a, b] = turns(d.length());
      const az = Math.min(b, Math.max(a, Math.atan2(d.x, d.z) + (degrees * Math.PI) / 180));
      const flat = Math.hypot(d.x, d.z);
      camera.position.set(target.x + Math.sin(az) * flat, camera.position.y, target.z + Math.cos(az) * flat);
      camera.lookAt(target);
      controls?.update();
      move();
    },
    setActive(on) {
      active = on;
      if (on) tick();
    },
    get stats() {
      return stats;
    },
    // for the lab page and the color test
    get __debug() {
      return { renderer, scene, camera, rig, progressive, surfaces, move, place, fit, lens, get half() { return half; }, get body() { return body; }, get mode() { return mode; } };
    },
  } as VanityScene;
}
