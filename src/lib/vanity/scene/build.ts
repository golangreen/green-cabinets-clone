// Turns the layout into solid parts. Inches; x along the wall, y up, z out from the wall.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeByMaterial, projectUVs, seeded, type Axis } from "@/lib/plans/render3d/geom";
import type { CabinetLayout } from "../cabinet";
import { BACK } from "../layout";
import { panelCut } from "../parts";
import { pipeZone } from "../pipes";
import { VESSEL_H } from "../rules";
import type { DrawerBox, FrontPart, VanityDesign, VanityLayout } from "../types";
import { HANDLE_OUT, HINGE, counterSpots, doorSwing, freeBeside } from "./fittings";
import { planGrain, type GrainPlan } from "./grain";
import type { PhotoSurface, Surfaces } from "./surfaces";

export interface Moving {
  group: THREE.Object3D;
  /** What "look inside" does to this part. */
  open: (k: number) => void;
}

export interface Built {
  /** How this vanity's wood was cut, for the mirror cabinet over it. */
  plan?: GrainPlan;
  fixed: THREE.Group;
  moving: Moving[];
  mirrors: THREE.Mesh[];
}

type Skin = { mat: THREE.Material; size?: [number, number] };
type V3 = [number, number, number];

interface BoxOpt {
  r?: number;
  grain?: Axis;
  offset?: [number, number];
  cast?: boolean;
  receive?: boolean;
}

const TAU = Math.PI * 2;

function skin(geo: THREE.BufferGeometry, s: Skin, grain: Axis, origin: V3, offset: [number, number] = [0, 0]) {
  projectUVs(geo, { vAxis: grain, offset }, origin);
  if (s.size) {
    const uv = geo.getAttribute("uv") as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / s.size[0], uv.getY(i) / s.size[1]);
  }
  return geo;
}

function box(s: Skin, a: V3, b: V3, o: BoxOpt = {}): THREE.Mesh {
  const d = [0, 1, 2].map((i) => Math.max(0.01, b[i] - a[i])) as V3;
  const c = [0, 1, 2].map((i) => (a[i] + b[i]) / 2) as V3;
  const r = Math.min(o.r ?? 0, d[0] / 2.2, d[1] / 2.2, d[2] / 2.2);
  const geo = r > 0.01 ? new RoundedBoxGeometry(d[0], d[1], d[2], 2, r) : new THREE.BoxGeometry(d[0], d[1], d[2]);
  skin(geo, s, o.grain ?? "y", c, o.offset);
  const m = new THREE.Mesh(geo, s.mat);
  m.position.set(...c);
  m.castShadow = o.cast ?? true;
  m.receiveShadow = o.receive ?? true;
  return m;
}

function put(g: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, p: V3 = [0, 0, 0], cast = true): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(...p);
  m.castShadow = cast;
  m.receiveShadow = true;
  g.add(m);
  return m;
}

function tube(g: THREE.Object3D, mat: THREE.Material, pts: V3[], r: number, steps = 48, tension = 0.5) {
  const c = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, "catmullrom", tension);
  return put(g, new THREE.TubeGeometry(c, steps, r, 16, false), mat);
}

/** A round bar with softened ends: a real turned part has no knife edge, and the soft edge catches the light. */
function rod(g: THREE.Object3D, mat: THREE.Material, p: V3, r: number, h: number, axis: Axis = "y", e = 0.05, seg = 48) {
  const k = Math.min(e, r * 0.9, h * 0.3);
  const end: Array<[number, number]> = [[0, 0], [r - 2 * k, 0], [r - k, 0], [r - k * 0.62, k * 0.08], [r - k * 0.29, k * 0.29], [r - k * 0.08, k * 0.62], [r, k], [r, k * 2]];
  const pts = [...end.map(([a, b]) => [Math.max(0, a), b - h / 2]), ...end.slice().reverse().map(([a, b]) => [Math.max(0, a), h / 2 - b])];
  const geo = new THREE.LatheGeometry(pts.map(([a, b]) => new THREE.Vector2(a, b)), seg);
  if (axis === "x") geo.rotateZ(Math.PI / 2);
  if (axis === "z") geo.rotateX(Math.PI / 2);
  return put(g, geo, mat, p);
}

function cyl(g: THREE.Object3D, mat: THREE.Material, p: V3, r0: number, r1: number, h: number, axis: Axis = "y", seg = 32) {
  const geo = new THREE.CylinderGeometry(r1, r0, h, seg);
  if (axis === "x") geo.rotateZ(Math.PI / 2);
  if (axis === "z") geo.rotateX(Math.PI / 2);
  return put(g, geo, mat, p);
}

/** Rounded rectangle outline, n points per corner, counterclockwise. */
function roundRect(w: number, d: number, r: number, n = 8): Array<[number, number]> {
  const R = Math.min(r, w / 2 - 0.01, d / 2 - 0.01);
  const out: Array<[number, number]> = [];
  const c: Array<[number, number, number]> = [
    [w / 2 - R, d / 2 - R, 0],
    [-w / 2 + R, d / 2 - R, Math.PI / 2],
    [-w / 2 + R, -d / 2 + R, Math.PI],
    [w / 2 - R, -d / 2 + R, Math.PI * 1.5],
  ];
  for (const [cx, cy, a0] of c) for (let i = 0; i <= n; i++) out.push([cx + R * Math.cos(a0 + (i / n) * (Math.PI / 2)), cy + R * Math.sin(a0 + (i / n) * (Math.PI / 2))]);
  return out;
}

/** A surface through stacked outlines (a basin, a bowl). Each ring: [y, outline]. Closed at the last ring. */
function loft(rings: Array<[y: number, outline: Array<[number, number]>, shade?: number]>, flip = false): THREE.BufferGeometry {
  const n = rings[0][1].length;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  for (const [y, ring, c = 1] of rings) for (const [x, z] of ring) {
    pos.push(x, y, z);
    col.push(c, c, c);
  }
  const tri = (a: number, b: number, c: number) => (flip ? idx.push(a, c, b) : idx.push(a, b, c));
  for (let k = 0; k < rings.length - 1; k++)
    for (let i = 0; i < n; i++) {
      const [a, b, c, d] = [k * n + i, k * n + ((i + 1) % n), (k + 1) * n + i, (k + 1) * n + ((i + 1) % n)];
      tri(a, c, b);
      tri(b, c, d);
    }
  const last = (rings.length - 1) * n;
  const mid = pos.length / 3;
  const c = rings[rings.length - 1][2] ?? 1;
  pos.push(0, rings[rings.length - 1][0], 0);
  col.push(c, c, c);
  for (let i = 0; i < n; i++) tri(last + i, mid, last + ((i + 1) % n));
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** The slab photo laid flat: the splash at its top, then the top, then the front edge. x0, x1, back, front: where the top folds down. */
interface Flat {
  x0: number;
  x1: number;
  top: number;
  front: number;
}
const SPLASH = 4;
const SPLASH_T = 0.75;
/** How much less light an upright stone face gets than the top. */
const UPRIGHT = 0.13;

/**
 * Lay the stone photo over a part as one cut slab folded at its edges: a vein runs from the splash over
 * the top and down the front without a jump, and the photo never turns back on itself.
 */
function stoneSkin(geo0: THREE.BufferGeometry, s: PhotoSurface, F: Flat, kind: "top" | "splash" | "bowl", origin: V3 = [0, 0, 0], rim?: { w: number; d: number }): THREE.BufferGeometry {
  const geo = geo0.index ? geo0.toNonIndexed() : geo0;
  const pos = geo.getAttribute("position") as THREE.BufferAttribute;
  const nor = geo.getAttribute("normal") as THREE.BufferAttribute;
  // one slab photo is 84 in wide: a wider top takes it a little larger
  const k = Math.max(1, (F.x1 - F.x0 + 0.2) / s.size[0]);
  const [sw, sh] = [s.size[0] * k, s.size[1] * k];
  const mid = (F.x0 + F.x1) / 2;
  const uv = new Float32Array(pos.count * 2);
  // the top lies open to the sky, an upright face sees half of it: that step is what draws the edge of a white slab
  const shade = kind === "bowl" ? null : new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i += 3) {
    const n = [0, 0, 0];
    for (let j = 0; j < 3; j++) {
      n[0] += nor.getX(i + j);
      n[1] += nor.getY(i + j);
      n[2] += nor.getZ(i + j);
    }
    const a = n.map(Math.abs);
    const d = a[1] >= a[0] && a[1] >= a[2] ? 1 : a[2] >= a[0] ? 2 : 0;
    for (let j = i; j < i + 3; j++) {
      shade?.fill(1 - (kind === "splash" ? 0.08 : UPRIGHT) * (1 - Math.max(0, nor.getY(j))), j * 3, j * 3 + 3);
      const [x, y, z] = [pos.getX(j) + origin[0], pos.getY(j) + origin[1], pos.getZ(j) + origin[2]];
      const down = F.top - y;
      let [u, v] = [x, z];
      if (kind === "splash") {
        if (d === 2) v = SPLASH_T + down;
        else if (d === 1) v = SPLASH_T - SPLASH - (SPLASH_T - z);
        else [u, v] = [n[0] > 0 ? F.x1 + SPLASH_T - z : F.x0 - SPLASH_T + z, SPLASH_T + down];
      } else if (kind === "top") {
        if (d === 2) v = n[2] > 0 ? F.front + down : -down;
        else if (d === 0) u = n[0] > 0 ? F.x1 + down : F.x0 - down;
      } else if (d === 2) v = n[2] < 0 ? origin[2] + rim!.d / 2 - down : origin[2] - rim!.d / 2 + down;
      else if (d === 0) u = n[0] < 0 ? origin[0] + rim!.w / 2 - down : origin[0] - rim!.w / 2 + down;
      uv[j * 2] = (u - mid) / sw + 0.5;
      uv[j * 2 + 1] = 1 - (v + SPLASH + 0.6) / sh;
    }
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  if (shade) geo.setAttribute("color", new THREE.BufferAttribute(shade, 3));
  return geo;
}

/** A countertop slab with sink holes: eased top edge, photo at true size on top and sides. */
function slab(s: PhotoSurface, x0: number, x1: number, y0: number, y1: number, z1: number, holes: Array<{ x: number; z: number; w: number; d: number; r: number }>, F: Flat): THREE.Mesh {
  const sh = new THREE.Shape();
  const e = 0.09;
  sh.moveTo(x0 + e, 0);
  sh.lineTo(x1 - e, 0);
  sh.lineTo(x1 - e, z1 - e);
  sh.lineTo(x0 + e, z1 - e);
  sh.closePath();
  for (const h of holes) {
    const p = new THREE.Path();
    // the soft edge grows into the hole: cut it a little larger, so the opening comes out right
    roundRect(h.w + 2 * e, h.d + 2 * e, h.r + e, 10).forEach(([x, z], i) => (i ? p.lineTo(h.x + x, h.z + z) : p.moveTo(h.x + x, h.z + z)));
    p.closePath();
    sh.holes.push(p);
  }
  const geo = new THREE.ExtrudeGeometry(sh, { depth: y1 - y0 - 2 * e, bevelEnabled: true, bevelThickness: e, bevelSize: e, bevelSegments: 3, curveSegments: 8 });
  geo.rotateX(Math.PI / 2); // shape y becomes world z, extrusion runs down
  geo.translate(0, y1 - e, 0);
  const m = new THREE.Mesh(stoneSkin(geo, s, F, "top"), s.mat);
  m.castShadow = m.receiveShadow = true;
  return m;
}

/** A plain round one-hole faucet: straight body, straight spout, a pin lever. */
function faucet(g: THREE.Object3D, M: THREE.Material, x: number, y: number, z: number, tall: boolean) {
  const up = tall ? 9.6 : 4.1; // spout height over the counter
  const reach = tall ? 6 : 5;
  rod(g, M, [x, y + 0.1, z], 1.02, 0.2, "y", 0.07, 64);
  rod(g, M, [x, y + (up + 0.75) / 2, z], 0.74, up + 0.75, "y", 0.05, 64);
  cyl(g, M, [x, y + up + 0.8, z], 0.66, 0.66, 0.14, "y", 48); // the shadow line under the turning part
  rod(g, M, [x, y + up + 1.42, z], 0.74, 1.12, "y", 0.09, 64);
  const spout = new THREE.Group();
  spout.position.set(x, y + up, z);
  spout.rotation.x = 0.05;
  rod(spout, M, [0, 0, reach / 2], 0.42, reach, "z", 0.13, 48);
  rod(spout, M, [0, -0.44, reach - 0.5], 0.31, 0.24, "y", 0.04, 32);
  g.add(spout);
  const pin = new THREE.Group();
  pin.position.set(x, y + up + 1.58, z);
  pin.rotation.x = -0.3;
  rod(pin, M, [0, 0, 1.55], 0.15, 3.1, "z", 0.06, 24);
  g.add(pin);
}

/** A spout on the wall, over the stone or the rim of the bowl. The shop sheet says 4 to 6 in. */
export const SPOUT_UP = 5.25;

/** The same faucet coming out of the wall, with a lever on each side. */
function wallFaucet(g: THREE.Object3D, M: THREE.Material, x: number, y: number, reach: number) {
  rod(g, M, [x, y, 0.15], 1.1, 0.3, "z", 0.07);
  rod(g, M, [x, y, reach / 2], 0.42, reach, "z", 0.13, 48);
  rod(g, M, [x, y - 0.46, reach - 0.52], 0.31, 0.26, "y", 0.04, 32);
  for (const s of [-1, 1]) {
    rod(g, M, [x + s * 4, y, 0.15], 1.1, 0.3, "z", 0.07);
    rod(g, M, [x + s * 4, y, 1.1], 0.5, 1.9, "z", 0.08);
    rod(g, M, [x + s * 4, y + 1.1, 1.65], 0.14, 2.4, "y", 0.06, 20);
  }
}

function handle(g: THREE.Object3D, M: THREE.Material, kind: VanityDesign["handle"], f: FrontPart, z: number) {
  const w = f.x1 - f.x0;
  const h = f.y1 - f.y0;
  const cx = (f.x0 + f.x1) / 2;
  const door = f.kind === "door";
  const px = door ? (f.hinge === "left" ? f.x1 - 1.75 : f.x0 + 1.75) : cx;
  if (kind === "bar") {
    const len = door ? Math.min(7.5, h * 0.45) : Math.min(w * 0.42, w > 30 ? 12 : 7.5);
    const py = door ? f.y1 - 2 - len / 2 : f.y0 + h / 2;
    const ax: Axis = door ? "y" : "x";
    rod(g, M, [px, py, z + 1.15], 0.21, len, ax, 0.05, 28);
    for (const s of [-1, 1]) {
      const off = s * (len / 2 - 0.8);
      cyl(g, M, [px + (door ? 0 : off), py + (door ? off : 0), z + 0.55], 0.17, 0.17, 1.1, "z", 14);
    }
  } else if (kind === "knob") {
    const spots = door || w < 30 ? [px] : [f.x0 + w * 0.22, f.x1 - w * 0.22];
    const py = door ? f.y1 - 2.6 : f.y0 + h / 2;
    for (const x of spots) {
      cyl(g, M, [x, py, z + 0.4], 0.24, 0.2, 0.8, "z", 18);
      const k = new THREE.LatheGeometry([[0, 0], [0.5, 0], [0.64, 0.12], [0.64, 0.34], [0.52, 0.46], [0, 0.48]].map(([a, b]) => new THREE.Vector2(a, b)), 32);
      k.rotateX(Math.PI / 2);
      put(g, k, M, [x, py, z + 0.75]);
    }
  } else if (kind === "edge") {
    const len = door ? Math.min(6, h * 0.4) : Math.min(w * 0.4, 9);
    if (door) {
      const x = f.hinge === "left" ? f.x1 : f.x0;
      g.add(box({ mat: M }, [x - 0.06, f.y1 - 2 - len, z - 0.2], [x + 0.06, f.y1 - 2, z + 0.72], { r: 0.04 }));
    } else {
      g.add(box({ mat: M }, [cx - len / 2, f.y1 - 0.02, z - 0.55], [cx + len / 2, f.y1 + 0.1, z + 0.72], { r: 0.04 }));
      g.add(box({ mat: M }, [cx - len / 2, f.y1 - 0.42, z + 0.6], [cx + len / 2, f.y1 + 0.1, z + 0.72], { r: 0.04 }));
    }
  }
}

/** The drawer box behind a front, cut around the sink bowl or the trap, as the layout says. */
function drawerBox(g: THREE.Object3D, sf: Surfaces, b: DrawerBox, zB: number) {
  const side: Skin = { mat: sf.common("drawer") };
  const bot: Skin = { mat: sf.common("drawer-bottom") };
  const t = 0.625;
  const { x0, x1, y0, y1 } = b;
  const z1 = zB;
  const z0 = zB - b.length;
  const wall = (a: V3, c: V3) => g.add(box(side, a, c, { r: 0.05 }));
  wall([x0, y0, z0], [x0 + t, y1, z1]);
  wall([x1 - t, y0, z0], [x1, y1, z1]);
  wall([x0 + t, y0, z1 - t], [x1 - t, y1, z1]);
  const cuts = b.notches.map((n) => [Math.max(x0 + t, n.x - n.w / 2), Math.min(x1 - t, n.x + n.w / 2), z0 + Math.min(n.d, b.length - 1.25)] as const);
  let x = x0 + t;
  for (const [a, c, zn] of [...cuts, [x1 - t, x1 - t, z0] as const]) {
    if (a > x + 0.01) {
      g.add(box(bot, [x, y0 + 0.5, z0], [a, y0 + 0.75, z1 - t], {}));
      wall([x, y0, z0], [a, y1, z0 + t]);
    }
    if (c > a) {
      if (zn < z1 - t - 0.3) g.add(box(bot, [a, y0 + 0.5, zn], [c, y0 + 0.75, z1 - t], {}));
      wall([a - t, y0, z0], [a, y1, Math.max(zn, z0 + 1)]);
      wall([c, y0, z0], [c + t, y1, Math.max(zn, z0 + 1)]);
      if (zn < z1 - t - 0.3) wall([a - t, y0, zn - t], [c + t, y1, zn]);
    }
    x = c;
  }
}

/** A chrome P-trap: down from the sink, around the bend, back into the wall. The only kind NYC allows. */
function trap(g: THREE.Object3D, M: THREE.Material, x: number, top: number, z: number, at: number, bottom: number) {
  const r = 0.66;
  const low = bottom + r;
  const back = z - 3.4;
  const neck = Math.min(at - 1.4, (at + low) / 2 + 0.6);
  tube(g, M, [[x, top, z], [x, (top + at) / 2, z], [x, neck, z], [x, low + 0.75, z - 0.45], [x, low, z - 1.7], [x, low + 0.75, z - 2.95], [x, at - 1.1, back], [x, at - 0.2, back - 0.5], [x, at, back - 1.3], [x, at, 0.2]], r, 96, 0.35);
  cyl(g, M, [x, at - 0.9, z], 0.95, 0.95, 0.8);
  cyl(g, M, [x, at - 1.3, back], 0.95, 0.95, 0.7);
  cyl(g, M, [x, at, 0.2], 1.5, 1.5, 0.3, "z");
}

/** Rolled and folded towels: show what an open shelf is for. */
function towels(g: THREE.Object3D, sf: Surfaces, x0: number, x1: number, y: number, top: number, z1: number) {
  const s: Skin = { mat: sf.common("towel") };
  const w = Math.min(13, x1 - x0 - 1.6);
  const n = Math.min(4, Math.floor((top - y - 0.6) / 1.7));
  const cx = x1 - x0 > 26 ? x0 + (x1 - x0) * 0.24 : (x0 + x1) / 2;
  for (let i = 0; i < n; i++) g.add(box(s, [cx - w / 2 + (i % 2) * 0.15, y + i * 1.66, z1 - 12.6], [cx + w / 2 - (i % 2) * 0.1, y + (i + 1) * 1.66 - 0.05, z1 - 1.8], { r: 0.72 }));
}

const rowsOf = (L: VanityLayout) => Math.max(...L.fronts.map((f) => f.row), 0) + 1;
/** Lower drawers come out further, so every one shows its inside. */
const drawerReach = (L: VanityLayout, row: number, rows: number) => Math.min(L.D * 0.72, 6.5 + (row * 6.5) / Math.max(1, rows - 1));
/** How far the open fronts stand out from the closed ones, in inches: a drawer's travel, a door's width. */
export const openOut = (L: VanityLayout) => Math.max(0, ...L.fronts.map((f) => (f.kind === "door" ? f.x1 - f.x0 : f.box ? drawerReach(L, f.row, rowsOf(L)) : 0)));

export function buildVanity(d: VanityDesign, L: VanityLayout, sf: Surfaces): Built {
  const fixed = new THREE.Group();
  const moving: Moving[] = [];
  const photo = sf.finish(d.finish);
  const plan = planGrain(L.fronts, photo.size, photo.wood, d.grain);
  sf.cutAs(d.finish, plan);
  const wood: Skin = { mat: photo.mat, size: plan.size };
  const stone = sf.stone(d.counter);
  const metal = sf.metal(d.metal);
  const t = L.t;
  const [X0, X1] = [L.cabX0, L.cabX1];
  const zF = L.D; // face of the fronts
  const zB = zF - t; // back of the fronts
  const zIn = BACK; // the inside starts here
  const across: Axis = d.grain === "across" ? "x" : "y";
  let n = 0;
  /** Any board that is not a front: its own piece of the photo, in one run. */
  const board = (a: V3, b: V3, grain: Axis, o: BoxOpt = {}) => {
    const m = box(wood, a, b, { r: 0.04, grain, offset: plan.part(a, b, grain, ++n), ...o });
    fixed.add(m);
    return m;
  };
  const upright = (a: V3, b: V3) => board(a, b, d.grain === "across" ? "z" : "y", { r: 0.05 });

  // the box: sides run full height and depth, flush with the fronts, as in the shop's own work.
  // A standing one: the same board goes down to the floor, with a notch for the toes.
  const end = (x: number) => {
    const a: V3 = [x, L.toeKick ? 0 : L.y0, 0];
    const b: V3 = [x + t, L.y1, zF];
    if (!L.toeKick) return upright(a, b);
    const ax: Axis = d.grain === "across" ? "z" : "y";
    const offset = plan.part(a, b, ax, ++n);
    for (const [p, q] of [[a, [b[0], L.toeKick, zF - 3]], [[x, L.toeKick, 0], b]] as Array<[V3, V3]>) fixed.add(box(wood, p, q, { grain: ax, offset }));
  };
  end(X0);
  end(X1 - t);
  board([X0 + t, L.y0, 0], [X1 - t, L.y0 + t, L.base ? zF : zB - 0.05], "x", { r: 0.03 });
  board([X0 + t, L.y0 + t, 0], [X1 - t, L.y1, zIn], across, { r: 0 });
  for (const u of L.uprights) upright([u.x - t / 2, u.y0, zIn], [u.x + t / 2, u.y1, u.z1]);
  const pipe = pipeZone(L);
  if (L.base) {
    // where the trap comes through, the shop cuts this panel
    const cut = panelCut(L);
    const holes = pipe.hidden ? [] : L.sinks.map((s) => [s.x - cut.w / 2, s.x + cut.w / 2]);
    const off = plan.part([X0 + t, L.base.y1, zIn], [X1 - t, L.base.y1 + t, zF], "x", ++n);
    const piece = (x0: number, x1: number, z0: number, z1 = zB) => x1 > x0 && fixed.add(box(wood, [x0, L.base!.y1, z0], [x1, L.base!.y1 + t, z1], { grain: "x", offset: off }));
    let x = X0 + t;
    for (const [a, b] of holes) {
      piece(x, a, zIn);
      piece(a, b, zIn + cut.d);
      x = b;
    }
    piece(x, X1 - t, zIn);
    // the drawer fronts cover its edge; beside an open shelf it comes forward to the face
    for (const b of L.bays) piece(Math.max(X0 + t, b.x0 - t), Math.min(X1 - t, b.x1 + t), zB, zF);
    if (!L.toeKick && X1 - X0 - 2 * t > 48) board([X0 + t, L.y0 - 1.5, zF - 2.75], [X1 - t, L.y0, zF - 2], "x", { r: 0 });
  }
  for (const b of L.bays) {
    for (const y of b.shelves) board([b.x0, y - t / 2, zIn], [b.x1, y + t / 2, zF - 0.375], "x");
    board([b.x0, b.y1, zIn], [b.x1, b.y1 + t, zF], "x");
    if (!L.base) board([b.x0, L.y0, zB - 0.1], [b.x1, L.y0 + t, zF], "x");
  }
  // the loose strip that closes the gap to a wall, a hair behind the face
  for (const [w, a, b] of [[L.scribeLeft, -L.W / 2, X0], [L.scribeRight, X1, L.W / 2]] as const) {
    if (w <= 0) continue;
    board([a + 0.02, L.toeKick || L.y0, zB - 0.06], [b - 0.02, L.y1, zF - 0.06], "y", { r: 0.02 });
    if (L.toeKick) board([a + 0.02, 0, zF - 3.75], [b - 0.02, L.toeKick, zF - 3.06], "y", { r: 0.02 });
  }
  if (L.toeKick) board([X0 + t, 0, zF - 3.75], [X1 - t, L.toeKick, zF - 3.02], "x", { r: 0 });
  if (L.base) towels(fixed, sf, L.base.x0, L.base.x1, L.base.y0, L.base.y1, zF);
  for (const b of L.bays) towels(fixed, sf, b.x0, b.x1, b.y0, b.shelves[0] ?? b.y1, zF);

  // fronts, each with its drawer box, in groups that can open
  const gap: Skin = { mat: sf.common("gap") };
  const rows = rowsOf(L);
  L.fronts.forEach((f, i) => {
    const g = new THREE.Group();
    g.add(box(wood, [f.x0, f.y0, zB], [f.x1, f.y1, zF], { r: 0.05, grain: across, offset: plan.front(f) }));
    handle(g, metal, d.handle, f, zF);
    if (f.kind === "fixed") fixed.add(g);
    else if (f.box) {
      drawerBox(g, sf, f.box, zB);
      const m = mergeByMaterial(g);
      const reach = drawerReach(L, f.row, rows);
      moving.push({ group: m, open: (k) => void (m.position.z = reach * k) });
    } else {
      const m = mergeByMaterial(g);
      const side = f.hinge === "left" ? -1 : 1;
      const hx = f.hinge === "left" ? f.x0 : f.x1;
      const wide = doorSwing({ w: f.x1 - f.x0, out: HANDLE_OUT[d.handle], free: freeBeside(L, i, { left: d.wallLeft, right: d.wallRight }) });
      const pivot = new THREE.Group();
      m.position.set(-hx, 0, -(zF - HINGE.back));
      pivot.add(m);
      moving.push({
        group: pivot,
        open: (k) => {
          const a = wide * k;
          pivot.rotation.y = side * a;
          pivot.position.set(hx - side * HINGE.side * Math.min(1, a / 1.4), 0, zF - HINGE.back);
        },
      });
      // behind closed doors it is dark: no white sink through the 1/8 in joint. Gone as soon as they move.
      const dark = box(gap, [f.x0 - 0.3, f.y0 - 0.1, zB - 0.14], [f.x1 + 0.3, f.y1 + (d.handle === "channel" ? 0 : L.channel), zB - 0.08], { cast: false });
      moving.push({ group: dark, open: (k) => void (dark.visible = k < 0.003) });
    }
  });
  // above each row: the finger channel, or a hair of shadow, with a rail set back behind it
  for (const f of L.fronts) {
    const deep = d.handle === "channel" ? 1 : 0.3;
    fixed.add(box({ mat: sf.channel(d.finish) }, [f.x0 - 0.1, f.y1 - 0.9, zB - deep - 0.5], [f.x1 + 0.1, f.y1 + L.channel, zB - deep], { cast: false }));
  }

  // countertop, basin, faucet, drain
  const cx0 = -L.W / 2 - L.overLeft;
  const cx1 = L.W / 2 + L.overRight;
  const cz = zF + L.overFront;
  const vessel = d.sink === "vessel" && !L.apron;
  const holes = L.sinks.map((s) => (vessel ? { x: s.x, z: s.z, w: 1.8, d: 1.8, r: 0.9 } : { x: s.x, z: s.z, w: s.w, d: s.d, r: L.apron ? 0.6 : 2.2 }));
  const flat: Flat = { x0: cx0, x1: cx1, top: L.counterTop, front: cz };
  fixed.add(slab(stone, cx0, cx1, L.y1, L.counterTop, cz, holes, flat));
  if (!vessel && !L.apron) {
    const geo = new RoundedBoxGeometry(cx1 - cx0, SPLASH, SPLASH_T, 2, 0.06);
    geo.translate((cx0 + cx1) / 2, L.counterTop + SPLASH / 2, SPLASH_T / 2);
    put(fixed, stoneSkin(geo, stone, flat, "splash"), stone.mat);
    fixed.add(box({ mat: sf.common("caulk") }, [cx0 + 0.05, L.counterTop - 0.01, SPLASH_T - 0.1], [cx1 - 0.05, L.counterTop + 0.05, SPLASH_T + 0.015], { cast: false }));
  }
  for (const s of L.sinks) {
    if (vessel) {
      const R = Math.min(s.w, s.d) / 2;
      const prof = [[0.35, 0], [0.55, 0.02], [0.66, 0.42], [0.78, 1.3], [0.9, 2.6], [0.965, 3.8], [1, 4.95], [0.996, 5.1], [0.978, 5.15], [0.96, 5.1], [0.94, 4.6], [0.86, 2.9], [0.78, 1.95], [0.66, 1.2], [0.4, 0.72], [0, 0.62]];
      put(fixed, new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r * R, y)), 72), sf.common("porcelain"), [s.x, L.counterTop, s.z]);
      cyl(fixed, sf.common("drain"), [s.x, L.counterTop + 0.68, s.z], 0.85, 0.85, 0.12);
      if (d.faucet === "wall") wallFaucet(fixed, metal, s.x, L.counterTop + VESSEL_H + SPOUT_UP, s.z - 0.5);
      else faucet(fixed, metal, s.x, L.counterTop, Math.max(1.7, s.z - R - 1.7), true);
    } else {
      const under = L.apron ? L.counterTop - 0.09 : L.y1 + 0.02;
      const deep = L.apron ? 4.8 : s.h - 0.3;
      const grow = L.apron ? -0.015 : 0.16;
      const ring = (k: number, r: number) => roundRect((s.w + grow * 2) * k, (s.d + grow * 2) * k, r, 8);
      const r0 = L.apron ? 0.6 : 2.3;
      // less of the room's light reaches the bottom of a bowl, so the sink reads as a hollow also in white stone
      let bowl = loft([
        [under, ring(1, r0), 0.97],
        [under - deep * 0.2, ring(0.992, r0 + 0.05), 0.95],
        [under - deep * 0.45, ring(0.975, r0 + 0.1), 0.92],
        [under - deep * 0.78, ring(0.94, r0 + 0.3), 0.88],
        [under - deep * 0.93, ring(0.87, r0 + 0.5), 0.85],
        [under - deep, ring(0.74, r0 + 0.4), 0.84],
        [under - deep - 0.18, ring(0.12, 1), 0.8],
      ], true);
      if (L.apron) bowl = stoneSkin(bowl, stone, flat, "bowl", [s.x, 0, s.z], { w: s.w, d: s.d });
      put(fixed, bowl, L.apron ? stone.mat : sf.common("bowl"), [s.x, 0, s.z], false);
      if (!L.apron) {
        // the thin line of sealant where the bowl meets the stone
        const line = (y: number, k: number) => [y, roundRect(s.w + k, s.d + k, 2.2, 8)] as [number, Array<[number, number]>];
        const caulk = loft([line(L.y1 + 0.04, 0.04), line(L.y1 - 0.06, 0.07)], true);
        caulk.setIndex(Array.from(caulk.index!.array).slice(0, -3 * 36));
        put(fixed, caulk, sf.common("caulk"), [s.x, 0, s.z], false);
      }
      cyl(fixed, sf.common("drain"), [s.x, under - deep - 0.08, s.z], 0.9, 0.9, 0.12);
      if (d.faucet === "wall") wallFaucet(fixed, metal, s.x, L.counterTop + SPOUT_UP, s.z - 0.5);
      else faucet(fixed, metal, s.x, L.counterTop, Math.max(1.7, s.z - s.d / 2 - 1.7), false);
    }
    const { at, trapBottom } = pipe;
    trap(fixed, sf.common("pipe"), s.x, L.apron || vessel ? L.y1 : L.y1 - s.h, s.z, at, trapBottom);
  }
  return { fixed: mergeByMaterial(fixed), moving, mirrors: [], plan };
}

/** Light from a strip behind the edge of a mirror, on the wall around it: strong at the glass, gone within a hand's width. */
function halo(x0: number, y0: number, x1: number, y1: number): THREE.BufferGeometry {
  const steps = [-1.5, -0.6, 0, 0.6, 1.3, 2.2, 3.4, 5, 7, 9.5];
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  let m = 0;
  steps.forEach((d, k) => {
    const ring = roundRect(x1 - x0 + 2 * d, y1 - y0 + 2 * d, Math.max(0.3, d + 1.5), 8);
    m = ring.length;
    const far = Math.max(0, 1 - Math.max(0, d) / 9.5);
    const b = (0.95 * far * far) / (1 + (Math.max(0, d) / 3) ** 1.4);
    for (const [x, y] of ring) {
      pos.push((x0 + x1) / 2 + x, (y0 + y1) / 2 + y, 0);
      col.push(b, b * 0.83, b * 0.62);
    }
    if (k) for (let i = 0; i < m; i++) {
      const [a, c, e, f] = [(k - 1) * m + i, (k - 1) * m + ((i + 1) % m), k * m + i, k * m + ((i + 1) % m)];
      idx.push(a, e, c, c, e, f);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** How tall the mirror is when none is ordered: a small vanity gets a small mirror, as in a real small bathroom. */
export const mirrorHeight = (W: number) => Math.min(34, Math.max(25, 13 + W * 0.58));

/** The mirror cabinet over the vanity, or a plain mirror when none is ordered. */
export function buildMirror(d: VanityDesign, C: CabinetLayout | null, place: { cx: number; y0: number; W: number }, sf: Surfaces, cutAs?: GrainPlan): Built {
  const fixed = new THREE.Group();
  const mirrors: THREE.Mesh[] = [];
  const glass = (x0: number, y0: number, x1: number, y1: number, z: number, r = 0) => {
    const sh = new THREE.Shape();
    roundRect(x1 - x0, y1 - y0, r || 0.02, 12).forEach(([x, y], i) => (i ? sh.lineTo(x, y) : sh.moveTo(x, y)));
    const m = new THREE.Mesh(new THREE.ShapeGeometry(sh, 12));
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2, z);
    mirrors.push(m);
  };
  if (!C) {
    // a slim metal-framed mirror, rounded corners: dressing, not for sale
    const M = sf.metal(d.metal);
    const H = mirrorHeight(place.W);
    const one = (cx: number, w: number, h: number) => {
      const y0 = place.y0;
      const outer = roundRect(w, h, 1.9, 16);
      const sh = new THREE.Shape(outer.map(([x, y]) => new THREE.Vector2(x, y)));
      sh.holes.push(new THREE.Path(roundRect(w - 0.64, h - 0.64, 1.6, 16).map(([x, y]) => new THREE.Vector2(x, y))));
      const geo = new THREE.ExtrudeGeometry(sh, { depth: 1, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 3 });
      put(fixed, geo, M, [cx, y0 + h / 2, 0.1]);
      glass(cx - w / 2 + 0.3, y0 + 0.3, cx + w / 2 - 0.3, y0 + h - 0.3, 0.8, 1.6);
    };
    const two = d.sinks === 2 && place.W >= 60;
    if (two) for (const s of [-1, 1]) one(place.cx + (s * place.W) / 4, Math.min(26, place.W * 0.36), H);
    else one(place.cx, Math.max(18, Math.min(place.W * 0.72, 44)), H);
    return { fixed: mergeByMaterial(fixed), moving: [], mirrors };
  }
  const photo = sf.finish(d.finish);
  const plan = cutAs ?? planGrain([], photo.size, photo.wood, d.grain);
  if (!cutAs) sf.cutAs(d.finish, plan);
  const wood: Skin = { mat: photo.mat, size: plan.size };
  const t = 0.75;
  const z = C.proud; // how far the cabinet stands out from the wall
  const [x0, x1, y0, y1] = [place.cx + C.x0, place.cx + C.x1, place.y0, place.y0 + C.H];
  let n = 40;
  const bar = (a: V3, b: V3, flat: boolean) => {
    const g: Axis = flat ? "x" : "y";
    fixed.add(box(wood, a, b, { r: 0.05, grain: g, offset: plan.part(a, b, g, ++n) }));
  };
  if (C.led) {
    // a flat mirror: glass, a panel behind it, and a strip of light around its back that shines on the wall
    const edge: Skin = { mat: sf.common("edge") };
    fixed.add(box(edge, [x0, y0, z - 0.25], [x1, y1, z - 0.01], { r: 0.03 }));
    bar([x0 + 1, y0 + 1, z - 1], [x1 - 1, y1 - 1, z - 0.25], false);
    fixed.add(box({ mat: sf.common("lamp") }, [x0 + 1.4, y0 + 1.4, 0.12], [x1 - 1.4, y1 - 1.4, z - 1], { cast: false, receive: false }));
    const glow = new THREE.Mesh(halo(x0, y0, x1, y1), sf.common("glow"));
    glow.position.z = 0.05;
    glow.castShadow = glow.receiveShadow = false;
    glow.userData.keep = true;
    glow.renderOrder = 2;
    fixed.add(glow);
    for (const m of C.doors) glass(place.cx + m.x0 + 0.02, place.y0 + m.y0 + 0.02, place.cx + m.x1 - 0.02, place.y0 + m.y1 - 0.02, z, 0.05);
    return { fixed: mergeByMaterial(fixed), moving: [], mirrors };
  }
  bar([x0, y0, 0], [x0 + t, y1, z], false);
  bar([x1 - t, y0, 0], [x1, y1, z], false);
  bar([x0 + t, y1 - t, 0], [x1 - t, y1, z], true);
  bar([x0 + t, y0, 0], [x1 - t, y0 + t, z], true);
  bar([x0 + t, y0 + t, 0], [x1 - t, y1 - t, 0.4], false);
  for (const b of C.bays) {
    const [bx0, bx1] = [place.cx + b.x0, place.cx + b.x1];
    for (const y of b.shelves) bar([bx0, place.y0 + y - t / 2, 0.4], [bx1, place.y0 + y + t / 2, z - 0.3], true);
  }
  for (const p of C.panels) bar([place.cx + p.x0, place.y0 + p.y0, 0.4], [place.cx + p.x1, place.y0 + p.y1, z], p.x1 - p.x0 > p.y1 - p.y0);
  const back: Skin = { mat: sf.common("gap") };
  const zg = z - 0.15;
  // dark behind the joints around closed doors
  for (const r of C.rooms) fixed.add(box(back, [place.cx + r.x0, place.y0 + r.y0, zg - 0.7], [place.cx + r.x1, place.y0 + r.y1, zg - 0.6], { cast: false }));
  for (const m of C.doors) {
    fixed.add(box(back, [place.cx + m.x0, place.y0 + m.y0, zg - 0.5], [place.cx + m.x1, place.y0 + m.y1, zg - 0.05], { cast: true }));
    glass(place.cx + m.x0 + 0.04, place.y0 + m.y0 + 0.04, place.cx + m.x1 - 0.04, place.y0 + m.y1 - 0.04, zg);
  }
  return { fixed: mergeByMaterial(fixed), moving: [], mirrors };
}

// ---------------------------------------------------------------- dressing (not for sale)

function leafGeo(len: number, w: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, len, 4, 10);
  const p = g.getAttribute("position") as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) / len + 0.5;
    const shape = Math.sin(Math.PI * Math.min(1, t * 0.92 + 0.06)) ** 0.8;
    const x = p.getX(i) * shape;
    p.setXYZ(i, x, t * len, Math.abs(x) * 0.35 - t * t * len * 0.22);
  }
  g.computeVertexNormals();
  return g;
}

/** A thrown stoneware vase: one soft curve from foot to lip, and a hollow neck. */
function vaseGeo(): THREE.BufferGeometry {
  const body = new THREE.SplineCurve([[1.42, 0.06], [1.86, 0.75], [2.13, 2], [2.04, 3.2], [1.52, 4.5], [1.05, 5.3], [0.94, 5.85], [1.08, 6.34]].map(([a, b]) => new THREE.Vector2(a, b)));
  const rim = [[1.07, 6.42], [1.0, 6.45], [0.92, 6.4], [0.8, 5.9], [0.86, 5.3], [0.9, 4.9], [0, 4.8]];
  const pts = [new THREE.Vector2(0, 0), new THREE.Vector2(1.34, 0), ...body.getPoints(44), ...rim.map(([a, b]) => new THREE.Vector2(a, b))];
  return new THREE.LatheGeometry(pts, 64);
}

export function dressing(sf: Surfaces, L: VanityLayout, walls: { left: boolean; right: boolean }): THREE.Group {
  const g = new THREE.Group();
  const y = L.counterTop;
  const spots = counterSpots(L);
  if (spots.vase !== null) {
    // olive branches in a stoneware vase
    const rnd = seeded(5);
    const vx = spots.vase;
    const vz = Math.min(8, L.D * 0.4);
    // leaves bend away from a wall, they do not grow through it
    const lo = walls.left ? -L.W / 2 + 0.7 : -Infinity;
    const hi = walls.right ? L.W / 2 - 0.7 : Infinity;
    const keep = (x: number) => (x > hi ? hi - (x - hi) * 0.35 : x < lo ? lo + (lo - x) * 0.35 : x);
    put(g, vaseGeo(), sf.common("pot"), [vx, y, vz]);
    for (let b = 0; b < 6; b++) {
      const a = (b / 6) * TAU + rnd() * 0.7;
      const len = 7.5 + rnd() * 5;
      const lean = 0.3 + rnd() * 0.42;
      const at = (t: number): V3 => [keep(vx + Math.cos(a) * lean * len * t ** 1.5), y + 5.6 + len * t * (1 - lean * 0.28 * t), vz + Math.sin(a) * lean * len * t ** 1.5 * 0.7];
      tube(g, sf.common("twig"), [at(0), at(0.35), at(0.7), at(1)], 0.055, 12);
      for (let k = 0; k < 11; k++) {
        const t = 0.24 + (k / 11) * 0.78;
        const leaf = new THREE.Mesh(leafGeo(1.7 + rnd() * 0.9, 0.52), sf.common("leaf"));
        leaf.position.set(...at(Math.min(1, t)));
        leaf.rotation.set(0.9 - rnd() * 0.9, a + (k % 2 ? 1.25 : -1.25) + rnd() * 0.6, (k % 2 ? -1 : 1) * (0.5 + rnd() * 0.5), "YXZ");
        leaf.castShadow = leaf.receiveShadow = true;
        g.add(leaf);
      }
    }
  }
  if (spots.soap !== null) {
    const sx = spots.soap;
    rod(g, sf.common("soap"), [sx, y + 2.1, 5.2], 1.15, 4.2, "y", 0.16, 56);
    cyl(g, sf.common("gap"), [sx, y + 4.6, 5.2], 0.42, 0.42, 0.9);
    cyl(g, sf.common("gap"), [sx, y + 5.3, 5.6], 0.14, 0.14, 1.7, "z", 12);
  }
  return mergeByMaterial(g);
}
