// Price my plans 3D: the light. Neutral white daylight, set so that a door on any wall the
// camera sees receives about 1.0: what leaves the door is the color of the supplier's photo.
//
// Most of it is a dome (light bounced around a white room) sampled from every side, the same
// on every wall. One big soft window adds the modeling, as strong as the walls allow without
// one of them turning darker than the others. progressive.ts averages many placements.
import * as THREE from "three";
import { spread } from "./progressive";

const PI = Math.PI;
/** Light on a door: the window and the dome. The room's own reflection map adds about 0.16. */
const DIRECT = 0.84;
const WINDOW = 0.36;
/** How much more window light than the average one wall may get. */
const UNEVEN = 0.08;
/** Dome light comes from 8 to 52 degrees above the floor. */
const LOW = (8 * PI) / 180;
const HIGH = (52 * PI) / 180;
const MEAN_COS = (Math.sin(HIGH) - Math.sin(LOW)) / (HIGH - LOW);
const MEAN_SIN = (Math.cos(LOW) - Math.cos(HIGH)) / (HIGH - LOW);
/** Dome lights per averaged picture. */
const DOMES = 2;
/** What the whole dome gives a level surface, as a multiple of what it gives a door. */
const DOME_TOP = (PI * MEAN_SIN) / MEAN_COS;
/** In the one picture drawn while the camera moves, the part of the dome that two shadow-casting lights stand in for. */
const REST_SHADOWS = 0.34;

export interface LitFacing {
  /** Direction the run faces (world x/z, unit). */
  n: [number, number];
  length: number;
}

/**
 * Window direction and strength for the walls in view (pure, for tests). `side` of the camera is
 * where the window is not, so door profiles throw their shadow lines toward the viewer.
 * top: light on a level surface (a countertop), as a multiple of the light on a door.
 */
export function balance(facings: LitFacing[], cam: [number, number]): { dir: [number, number, number]; window: number; dome: number; top: number } {
  const total = facings.reduce((s, f) => s + f.length, 0) || 1;
  const sx = facings.reduce((s, f) => s + f.n[0] * f.length, 0);
  const sz = facings.reduce((s, f) => s + f.n[1] * f.length, 0);
  const k = Math.hypot(cam[0], cam[1]) || 1;
  const c: [number, number] = [cam[0] / k, cam[1] / k];
  const mag = Math.hypot(sx, sz);
  // walls that face each other leave no main direction: the light comes down the aisle
  const open = mag < 0.25 * total;
  const n: [number, number] = open ? c : [sx / mag, sz / mag];
  const left: [number, number] = [-n[1], n[0]];
  const side = Math.sign(c[0] * left[0] + c[1] * left[1]) || 1;
  const one = facings.every((f) => f.n[0] * n[0] + f.n[1] * n[1] > 0.99);
  const turn = open ? 0 : one ? 0.62 : 0.2;
  const el = 0.72;
  const h = [n[0] * Math.cos(turn) - left[0] * side * Math.sin(turn), n[1] * Math.cos(turn) - left[1] * side * Math.sin(turn)];
  const dir: [number, number, number] = [h[0] * Math.cos(el), Math.sin(el), h[1] * Math.cos(el)];
  const on = facings.map((f) => Math.max(0, dir[0] * f.n[0] + dir[2] * f.n[1]));
  const mean = on.reduce((s, v, i) => s + v * facings[i].length, 0) / total;
  const off = mean > 0.02 ? Math.max(...on.map((v) => Math.abs(v / mean - 1))) : 1;
  const share = Math.min(WINDOW, UNEVEN / Math.max(0.01, off));
  const window = mean > 0.02 ? Math.min(0.75, share / mean) : 0.25;
  const dome = DIRECT - window * mean;
  return { dir, window, dome, top: dome * DOME_TOP + window * dir[1] };
}

export interface SoftRig {
  group: THREE.Group;
  /** Put the lights where averaged picture `i` needs them; "rest" = one picture that stands in for all (while the camera moves). */
  place(i: number | "rest"): void;
  /** Aim at the content. Returns the light on a level surface as a multiple of the light on a door. */
  aim(center: THREE.Vector3, radius: number, facings: LitFacing[], cam: [number, number], plan: boolean): number;
  dispose(): void;
}

export function makeSoftRig(shadow: number): SoftRig {
  const group = new THREE.Group();
  const mk = () => {
    const l = new THREE.DirectionalLight(0xffffff, 1);
    l.castShadow = true;
    l.shadow.mapSize.set(shadow, shadow);
    l.shadow.bias = -0.0004;
    l.shadow.normalBias = 0.06;
    group.add(l, l.target);
    return l;
  };
  const win = mk();
  const domes = Array.from({ length: DOMES }, mk);
  const all = [win, ...domes];
  // the rest of the dome in that one picture (off in the averaged ones)
  const fill = new THREE.HemisphereLight(0xffffff, 0xffffff, 0);
  group.add(fill);
  const c = new THREE.Vector3();
  let R = 80;
  const W = new THREE.Vector3(0, 0.6, 0.8);
  let window = 0.5;
  let dome = 0.5;
  let restDome = 0.3;
  const rest = domes.map(() => new THREE.Vector3(0, 0.4, 1));
  const u = new THREE.Vector3();
  const v = new THREE.Vector3();
  const d = new THREE.Vector3();
  const put = (l: THREE.DirectionalLight, dir: THREE.Vector3, strength: number) => {
    l.position.copy(c).addScaledVector(dir, R * 2.5);
    l.target.position.copy(c);
    l.target.updateMatrixWorld();
    l.intensity = strength * PI;
  };
  return {
    group,
    aim(center, radius, facings, cam, plan) {
      c.copy(center);
      R = Math.max(60, radius);
      for (const l of all) {
        const s = l.shadow.camera;
        s.left = s.bottom = -R * 1.15;
        s.right = s.top = R * 1.15;
        s.near = R * 0.6;
        s.far = R * 4.6;
        s.updateProjectionMatrix();
      }
      const b = balance(facings, cam);
      W.set(...b.dir).normalize();
      // the plan looks straight down: half the window, or islands stain the floor
      window = plan ? b.window * 0.5 : b.window;
      dome = b.dome;
      const a = Math.atan2(cam[1], cam[0]);
      rest.forEach((r, i) => {
        const az = a + (i - (DOMES - 1) / 2) * 1.5;
        r.set(Math.cos(az), 0.5, Math.sin(az)).normalize();
      });
      const total = facings.reduce((s, f) => s + f.length, 0) || 1;
      const reach = facings.reduce((s, f) => s + f.length * rest.reduce((e, r) => e + Math.max(0, r.x * f.n[0] + r.z * f.n[1]), 0), 0) / total;
      restDome = (dome * REST_SHADOWS) / Math.max(0.3, reach);
      // level surfaces get a little less than the open dome gives: something always stands beside them
      fill.color.setScalar(1.5);
      fill.groundColor.setScalar(0.5);
      return b.top - (b.window - window) * W.y;
    },
    place(i) {
      if (i === "rest") {
        win.shadow.radius = 9;
        put(win, W, window);
        for (const [j, l] of domes.entries()) {
          l.shadow.radius = 12;
          put(l, rest[j], restDome);
        }
        fill.intensity = dome * (1 - REST_SHADOWS) * PI;
        return;
      }
      fill.intensity = 0;
      const [a, b] = spread(i);
      win.shadow.radius = 2.5;
      u.set(0, 1, 0).cross(W).normalize();
      v.copy(W).cross(u).normalize();
      d.copy(W).addScaledVector(u, (a - 0.5) * 0.6).addScaledVector(v, (b - 0.5) * 0.5).normalize();
      put(win, d, window);
      for (const [j, l] of domes.entries()) {
        const [p, q] = spread(i * DOMES + j + 1000);
        const az = p * 2 * PI;
        const el = LOW + q * (HIGH - LOW);
        d.set(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
        l.shadow.radius = 4;
        // E[cos(az)+] over a full turn is 1 / PI
        put(l, d, (dome * PI) / MEAN_COS / DOMES);
      }
    },
    dispose() {
      for (const l of all) l.dispose();
    },
  };
}

/** Grey only, so nothing in the picture picks up a color cast. */
function capture(renderer: THREE.WebGLRenderer, build: (plane: (w: number, h: number, val: number, at: [number, number, number], look: [number, number, number]) => void, s: THREE.Scene) => void): THREE.WebGLRenderTarget {
  const s = new THREE.Scene();
  const bin: Array<{ dispose(): void }> = [];
  build((w, h, val, at, look) => {
    const g = new THREE.PlaneGeometry(w, h);
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(val, val, val), side: THREE.DoubleSide });
    const p = new THREE.Mesh(g, m);
    p.position.set(...at);
    p.lookAt(...look);
    s.add(p);
    bin.push(g, m);
  }, s);
  const pm = new THREE.PMREMGenerator(renderer);
  const t = pm.fromScene(s, 0.02);
  pm.dispose();
  s.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) (m.geometry.dispose(), (m.material as THREE.Material).dispose());
  });
  bin.forEach((b) => b.dispose());
  return t;
}

const shell = (s: THREE.Scene, val: number) => s.add(new THREE.Mesh(new THREE.BoxGeometry(10, 6, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(val, val, val), side: THREE.BackSide })));

/** What brass, glass and polished stone mirror: a pale room with a bright window and a dark doorway on every side (cabinets can face any way). */
export function makeRoomEnvironment(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  return capture(renderer, (plane, s) => {
    shell(s, 0.5);
    plane(10, 10, 0.8, [0, 2.95, 0], [0, 0, 0.001]);
    plane(10, 10, 0.3, [0, -2.95, 0], [0, 0, 0.001]);
    for (const k of [0, 1, 2, 3]) {
      const a = (k * PI) / 2;
      const at = (x: number, z: number): [number, number] => [x * Math.cos(a) - z * Math.sin(a), x * Math.sin(a) + z * Math.cos(a)];
      const [wx, wz] = at(-2.3, 4.85);
      const [lx, lz] = at(-2.3, 0);
      plane(1.7, 3.2, 4.2, [wx, 0.5, wz], [lx, 0.5, lz]);
      const [dx, dz] = at(2.6, 4.85);
      const [mx, mz] = at(2.6, 0);
      plane(1.6, 4.6, 0.07, [dx, -0.6, dz], [mx, -0.6, mz]);
    }
  });
}

/**
 * What a brushed steel door mirrors: the same soft room in every direction, darker toward the
 * floor and lighter toward the ceiling. A flat door shows one patch of the room, so anything
 * uneven here would turn the same fridge pale in one kitchen and dark in the next.
 */
export function makeSteelEnvironment(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  return capture(renderer, (_plane, s) => {
    const g = new THREE.SphereGeometry(5, 32, 24);
    const pos = g.getAttribute("position");
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / 5;
      const t = Math.min(1, Math.max(0, (y + 0.55) / 1.1));
      col.fill(0.3 + 0.62 * t * t * (3 - 2 * t), i * 3, i * 3 + 3);
    }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    s.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  });
}
