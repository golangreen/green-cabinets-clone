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
import { buildMirror, buildVanity, dressing, type Moving } from "./build";
import { makeEnvironment, makeRig } from "./light";
import { Progressive, spread } from "./progressive";
import { Surfaces } from "./surfaces";

export type VanityView = "angle" | "front" | "close";

export interface VanityScene {
  show(d: VanityDesign): Promise<void>;
  setOpen(open: boolean): void;
  setView(v: VanityView): void;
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

const FOV = 27;
const PHOTO_WAIT = 9000;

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
  const surfaces = new Surfaces({ maxTexture: low ? 1024 : 2048, anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()) }, env.texture, () => restart());

  const camera = new THREE.PerspectiveCamera(FOV, 1, 4, 2000);
  const target = new THREE.Vector3(0, 40, 8);
  let view: VanityView = "angle";

  // ---- what is in the room
  let content: THREE.Group | null = null;
  let room: THREE.Group | null = null;
  let mirrors: Reflector[] = [];
  let moving: Moving[] = [];
  let shown: VanityDesign | null = null;
  let frameBox = new THREE.Box3(new THREE.Vector3(-30, 0, 0), new THREE.Vector3(30, 76, 22));
  let closeBox = frameBox.clone();
  let compactTop = 0;
  let tight = false;

  const stats = { samples: 0, finish: "", counter: "", calls: 0, triangles: 0, frameMs: 0 };

  // While a picture is made for the email, the customer keeps seeing the one they had.
  let held: { el: HTMLCanvasElement; until: number } | null = null;

  // ---- camera
  let w = 1;
  let h = 1;
  const DIRS: Record<VanityView, [number, number]> = { angle: [-0.46, 0.085], front: [0, 0.05], close: [-0.62, 0.3] };
  function fit(v: VanityView, aspect: number): { pos: THREE.Vector3; target: THREE.Vector3 } {
    const b = (v === "close" ? closeBox : frameBox).clone();
    // a short picture (a phone) shows the cabinet big and lets the mirror run off the top
    if (v !== "close" && compactTop && (busy ? tight : h < 440 || (h < 560 && aspect > 1.4))) b.max.y = Math.min(b.max.y, compactTop);
    const c = b.getCenter(new THREE.Vector3());
    const [az0, el] = DIRS[v];
    // never look through a side wall
    const az = shown?.wallLeft ? (shown.wallRight ? az0 * 0.3 : -az0) : az0;
    const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    const cam = new THREE.PerspectiveCamera(FOV, aspect, 1, 4000);
    const pts: THREE.Vector3[] = [];
    for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) pts.push(new THREE.Vector3(x, y, z));
    let [lo, hi] = [20, 900];
    const p = new THREE.Vector3();
    for (let i = 0; i < 24; i++) {
      const dist = (lo + hi) / 2;
      cam.position.copy(c).addScaledVector(dir, dist);
      cam.lookAt(c);
      cam.updateMatrixWorld();
      const ok = pts.every((q) => {
        p.copy(q).project(cam);
        return Math.abs(p.x) < 0.97 && Math.abs(p.y) < 0.97 && p.z < 1;
      });
      if (ok) hi = dist;
      else lo = dist;
    }
    return { pos: c.clone().addScaledVector(dir, hi), target: c };
  }
  function place(f: { pos: THREE.Vector3; target: THREE.Vector3 }) {
    camera.position.copy(f.pos);
    target.copy(f.target);
    if (controls) {
      controls.target.copy(target);
      const d = f.pos.distanceTo(f.target);
      controls.minDistance = d * 0.35;
      controls.maxDistance = d * 1.35;
    }
    camera.lookAt(target);
  }

  let controls: OrbitControls | null = null;
  let touched = false;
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
  let anim: { from: { pos: THREE.Vector3; target: THREE.Vector3 }; to: { pos: THREE.Vector3; target: THREE.Vector3 }; t0: number; ms: number } | null = null;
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

  function still1() {
    camera.clearViewOffset();
    rig.place("rest");
    progressive.reset();
    progressive.add(scene, camera);
  }
  function sample(i: number, W: number, H: number) {
    rig.place(i);
    const [a, b] = spread(i * 3 + 7);
    camera.setViewOffset(W, H, a - 0.5, b - 0.5, W, H);
    progressive.add(scene, camera);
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
    if (mode === "moving") {
      still1();
      progressive.present();
      if (now - lastMove > 90) {
        mode = "resting";
        // the moving picture counts as a few samples, so the change to soft light is never a jump
        progressive.count = 6;
        stats.samples = 0;
      }
    } else if (mode === "resting") {
      const dw = renderer.domElement.width;
      const dh = renderer.domElement.height;
      const per = stats.frameMs < 7 ? 2 : 1;
      for (let k = 0; k < per && stats.samples < SAMPLES; k++) sample(stats.samples++, dw, dh);
      progressive.present();
      if (first && stats.samples > 10) {
        first = false;
        opts.onFirstPicture?.();
      }
      if (stats.samples >= SAMPLES) {
        mode = "done";
        camera.clearViewOffset();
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
  function resize() {
    if (disposed || busy) return;
    const nw = container.clientWidth;
    const nh = container.clientHeight;
    if (held && held.until !== Infinity) held.until = 0;
    // put away for a moment (the quote step on a phone): keep the picture and the customer's angle
    if (!nw || !nh) return;
    const was = camera.aspect;
    const from = touched ? fit(view, was) : null;
    w = nw;
    h = nh;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    progressive.setSize(renderer.domElement.width, renderer.domElement.height);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const to = fit(view, camera.aspect);
    if (!from) place(to);
    else if (Math.abs(was - camera.aspect) > 0.05) {
      // the phone folded, unfolded or turned: the customer's own angle stays, only the distance follows the new shape
      const k = to.pos.distanceTo(to.target) / from.pos.distanceTo(from.target);
      const at = to.target.clone().add(target).sub(from.target);
      place({ pos: at.clone().add(camera.position.clone().sub(target).multiplyScalar(k)), target: at });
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
    const back = flat(560, 190, wall.mat, wall.size, [wall.size[0] / 2, wall.size[1] * 0.1]);
    back.position.set(0, 95, 0);
    g.add(back);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(400, 190), surfaces.common("falloff"));
    glow.position.set(0, 72, 0.02);
    glow.scale.x = d.wallLeft && !d.wallRight ? -1 : 1;
    if (glow.scale.x < 0) glow.rotation.y = 0;
    g.add(glow);
    const ground = flat(560, 420, fl.mat, fl.size, [half + 9, 5]);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, 0, 210);
    g.add(ground);
    // only the mirror sees the rest of the room
    const far = new THREE.Group();
    const add = (W: number, H: number, mat: THREE.Material, p: [number, number, number], ry: number, rx = 0) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(W, H), mat);
      m.position.set(...p);
      m.rotation.set(rx, ry, 0);
      far.add(m);
    };
    add(560, 190, surfaces.common("far"), [0, 95, 150], Math.PI);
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
        const sideWall = flat(150, 190, wall.mat, wall.size, [wall.size[0] / 2, wall.size[1] * 0.1]);
        sideWall.rotation.y = (-s * Math.PI) / 2;
        sideWall.position.set(s * (L.W / 2 + 0.02), 95, 75);
        g.add(sideWall);
      }
    }
    return g;
  }

  // ---- show
  let seq = 0;
  async function show(d: VanityDesign) {
    const me = ++seq;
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
    if (withVanity) {
      const v = buildVanity(d, L, surfaces);
      g.add(v.fixed, ...v.moving.map((m) => m.group));
      parts.push(...v.moving);
      g.add(dressing(surfaces, { counterTop: L.counterTop, x0: -L.W / 2, x1: L.W / 2, z: L.D }, L.W >= 34));
    }
    // the mirror starts above the faucet
    const clear = d.sink === "vessel" ? (d.faucet === "wall" ? 13 : 14) : d.faucet === "wall" ? 11.5 : C ? 8 : 9;
    const baseY = withVanity ? top + clear : 44;
    const m = buildMirror(d, C, { cx: 0, y0: baseY, W: withVanity ? L.W : d.cabinet.width }, surfaces);
    g.add(m.fixed);
    const live = m.mirrors.map((src) => {
      const r = new Reflector(src.geometry, { color: 0xffffff, textureWidth: low ? 512 : 1024, textureHeight: low ? 512 : 1024, clipBias: 0.002, multisample: 2, shader: MIRROR_SHADER });
      ((r.material as THREE.ShaderMaterial).uniforms.color.value as THREE.Color).setRGB(0.86, 0.885, 0.88);
      r.position.copy(src.position);
      (r as unknown as { getReflectionCamera: (c: THREE.Camera) => THREE.Camera }).getReflectionCamera(camera).layers.enable(1);
      return r;
    });
    const mh = C ? C.H : 34;
    const half = (withVanity ? L.W : d.cabinet.width) / 2;

    // swap in one go
    for (const o of [content, room]) if (o) (scene.remove(o), disposeGeometries(o));
    for (const r of mirrors) (scene.remove(r), r.dispose(), r.geometry.dispose());
    content = g;
    mirrors = live;
    moving = parts;
    room = buildRoom(d, half, withVanity ? L : null);
    scene.add(room, content, ...live);
    moving.forEach((p) => p.open(openNow));

    const was = frameBox.clone();
    const side = withVanity ? Math.max(half, (d.cabinet.width / 2) * (C ? 1 : 0)) + 3 : half + 6;
    frameBox = new THREE.Box3(new THREE.Vector3(-side, withVanity ? Math.max(0, L.y0 - 9) : baseY - 6, 0), new THREE.Vector3(side, baseY + mh + (withVanity ? -2 : 6), withVanity ? L.D : d.cabinet.depth));
    closeBox = withVanity ? new THREE.Box3(new THREE.Vector3(-half * 0.95, L.y0 + 1, L.D - 4), new THREE.Vector3(half * 0.35, L.counterTop + 3, L.D)) : frameBox.clone();
    compactTop = withVanity ? L.counterTop + 19 : 0;
    const c = new THREE.Vector3(0, (L.y0 + baseY + mh) / 2, 12);
    rig.from(d.wallLeft && d.wallRight ? 0 : d.wallLeft ? 1 : -1);
    rig.aim(c, Math.max(52, half + 26));
    const moved = !was.equals(frameBox);
    const before = shown;
    shown = d;
    if (!before || (moved && !touched)) place(fit(view, camera.aspect));
    else if (moved) {
      // keep the customer's own angle; step back or in to fit the new size
      const k = frameBox.getSize(new THREE.Vector3()).length() / was.getSize(new THREE.Vector3()).length();
      const nt = frameBox.getCenter(new THREE.Vector3());
      const dir = camera.position.clone().sub(target).multiplyScalar(k);
      place({ pos: nt.clone().add(dir), target: nt });
    }
    stats.finish = wood.source;
    stats.counter = stone.source;
    move();
    lastMove = performance.now() - 80;
  }

  function setView(v: VanityView) {
    view = v;
    touched = false;
    const to = fit(v, camera.aspect);
    if (still) place(to);
    else anim = { from: { pos: camera.position.clone(), target: target.clone() }, to, t0: performance.now(), ms: 700 };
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
    const keep = { pos: camera.position.clone(), target: target.clone(), aspect: camera.aspect };
    holdPicture();
    try {
      renderer.setPixelRatio(1);
      renderer.setSize(o.width, o.height, false);
      progressive.setSize(o.width, o.height);
      camera.aspect = o.width / o.height;
      camera.updateProjectionMatrix();
      place(fit(o.view ?? view, camera.aspect));
      camera.updateMatrixWorld();
      const n = low ? 40 : 72;
      for (let i = 0; i < n; i++) {
        sample(i, o.width, o.height);
        // let the page breathe: a phone must not freeze while the picture is made
        if (i % 12 === 11) await new Promise((r) => setTimeout(r, 0));
      }
      progressive.present();
      return await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("capture failed"))), o.type ?? "image/jpeg", o.quality ?? 0.9));
    } finally {
      busy = false;
      camera.clearViewOffset();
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
    capture,
    dispose,
    resize,
    canvas,
    setOpen(on) {
      openTo = on ? 1 : 0;
      move();
    },
    setFree(on) {
      if (controls) controls.enableZoom = on;
      canvas.style.touchAction = on ? "none" : window.matchMedia?.("(pointer: coarse)").matches ? "pan-y" : "none";
      if (!on && shown) setView(view);
    },
    turn(degrees) {
      anim = null;
      touched = true;
      const d = camera.position.clone().sub(target);
      const az = Math.min(1, Math.max(-1, Math.atan2(d.x, d.z) + (degrees * Math.PI) / 180));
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
      return { renderer, scene, camera, rig, progressive, surfaces, move, place, get mode() { return mode; } };
    },
  } as VanityScene;
}
