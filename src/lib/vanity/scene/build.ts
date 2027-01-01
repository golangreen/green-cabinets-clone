// Turns the layout into solid parts. Inches; x along the wall, y up, z out from the wall.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeByMaterial, projectUVs, seeded, type Axis } from "@/lib/plans/render3d/geom";
import type { CabinetLayout } from "../cabinet";
import type { DrawerBox, FrontPart, VanityDesign, VanityLayout } from "../types";
import type { PhotoSurface, Surfaces } from "./surfaces";

export interface Moving {
  group: THREE.Object3D;
  /** What "look inside" does to this part. */
  open: (k: number) => void;
}

export interface Built {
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
function loft(rings: Array<[number, Array<[number, number]>]>, flip = false): THREE.BufferGeometry {
  const n = rings[0][1].length;
  const pos: number[] = [];
  const idx: number[] = [];
  for (const [y, ring] of rings) for (const [x, z] of ring) pos.push(x, y, z);
  const tri = (a: number, b: number, c: number) => (flip ? idx.push(a, c, b) : idx.push(a, b, c));
  for (let k = 0; k < rings.length - 1; k++)
    for (let i = 0; i < n; i++) {
      const [a, b, c, d] = [k * n + i, k * n + ((i + 1) % n), (k + 1) * n + i, (k + 1) * n + ((i + 1) % n)];
      tri(a, c, b);
      tri(b, c, d);
    }
  const last = (rings.length - 1) * n;
  const mid = pos.length / 3;
  pos.push(0, rings[rings.length - 1][0], 0);
  for (let i = 0; i < n; i++) tri(last + i, mid, last + ((i + 1) % n));
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** A countertop slab with sink holes: eased top edge, photo at true size on top and sides. */
function slab(s: PhotoSurface, x0: number, x1: number, y0: number, y1: number, z1: number, holes: Array<{ x: number; z: number; w: number; d: number; r: number }>, offset: [number, number]): THREE.Mesh {
  const sh = new THREE.Shape();
  const e = 0.09;
  sh.moveTo(x0 + e, 0);
  sh.lineTo(x1 - e, 0);
  sh.lineTo(x1 - e, z1 - e);
  sh.lineTo(x0 + e, z1 - e);
  sh.closePath();
  for (const h of holes) {
    const p = new THREE.Path();
    roundRect(h.w, h.d, h.r, 8).forEach(([x, z], i) => (i ? p.lineTo(h.x + x, h.z + z) : p.moveTo(h.x + x, h.z + z)));
    p.closePath();
    sh.holes.push(p);
  }
  const geo = new THREE.ExtrudeGeometry(sh, { depth: y1 - y0 - 2 * e, bevelEnabled: true, bevelThickness: e, bevelSize: e, bevelSegments: 2, curveSegments: 8 });
  geo.rotateX(Math.PI / 2); // shape y becomes world z, extrusion runs down
  geo.translate(0, y1 - e, 0);
  skin(geo, s, "y", [0, 0, 0], offset);
  const m = new THREE.Mesh(geo, s.mat);
  m.castShadow = m.receiveShadow = true;
  return m;
}

/** A plain round one-hole faucet: straight body, straight spout, a pin lever. */
function faucet(g: THREE.Object3D, M: THREE.Material, x: number, y: number, z: number, tall: boolean) {
  const up = tall ? 9.6 : 4.1; // spout height over the counter
  const reach = tall ? 6 : 5;
  cyl(g, M, [x, y + 0.08, z], 1.02, 1.02, 0.16, "y", 48);
  cyl(g, M, [x, y + (up + 0.75) / 2, z], 0.74, 0.74, up + 0.75, "y", 48);
  cyl(g, M, [x, y + up + 1.4, z], 0.74, 0.74, 1.14, "y", 48);
  const spout = new THREE.Group();
  spout.position.set(x, y + up, z);
  spout.rotation.x = -0.07;
  cyl(spout, M, [0, 0, reach / 2], 0.4, 0.4, reach, "z", 40);
  cyl(spout, M, [0, -0.42, reach - 0.44], 0.33, 0.33, 0.34, "y", 32);
  g.add(spout);
  const pin = new THREE.Group();
  pin.position.set(x, y + up + 1.55, z);
  pin.rotation.x = -0.3;
  cyl(pin, M, [0, 0, 1.5], 0.15, 0.15, 3, "z", 20);
  g.add(pin);
}

/** The same faucet coming out of the wall, with a lever on each side. */
function wallFaucet(g: THREE.Object3D, M: THREE.Material, x: number, y: number, reach: number) {
  cyl(g, M, [x, y, 0.14], 1.1, 1.1, 0.28, "z", 48);
  cyl(g, M, [x, y, reach / 2], 0.42, 0.42, reach, "z", 40);
  cyl(g, M, [x, y - 0.5, reach - 0.46], 0.34, 0.34, 0.5, "y", 32);
  for (const s of [-1, 1]) {
    cyl(g, M, [x + s * 4, y, 0.14], 1.1, 1.1, 0.28, "z", 48);
    cyl(g, M, [x + s * 4, y, 1.1], 0.5, 0.5, 1.9, "z", 40);
    cyl(g, M, [x + s * 4, y + 1.1, 1.65], 0.14, 0.14, 2.4, "y", 20);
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
    cyl(g, M, [px, py, z + 1.15], 0.21, 0.21, len, ax, 20);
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
function trap(g: THREE.Object3D, M: THREE.Material, x: number, top: number, z: number, at: number) {
  const r = 0.66;
  const low = at - 3.6;
  const back = z - 3.4;
  tube(g, M, [[x, top, z], [x, (top + at) / 2, z], [x, at - 1.4, z], [x, low + 0.75, z - 0.45], [x, low, z - 1.7], [x, low + 0.75, z - 2.95], [x, at - 1.1, back], [x, at - 0.2, back - 0.5], [x, at, back - 1.3], [x, at, 0.2]], r, 96, 0.35);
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

export function buildVanity(d: VanityDesign, L: VanityLayout, sf: Surfaces): Built {
  const fixed = new THREE.Group();
  const moving: Moving[] = [];
  const wood = sf.finish(d.finish);
  const stone = sf.stone(d.counter);
  const metal = sf.metal(d.metal);
  const t = L.t;
  const X = L.W / 2;
  const zF = L.D; // face of the fronts
  const zB = zF - t; // back of the fronts
  const across: Axis = d.grain === "across" ? "x" : "y";
  // one continuous sheet of wood across the whole front: the grain runs on from drawer to drawer.
  // The photo is centered on the vanity, so if it repeats it does so like a book-matched pair.
  const mid = (L.y0 + L.y1) / 2;
  const off: [number, number] = d.grain === "across" ? [-mid + wood.size[0] / 2, 0] : [0, -mid + wood.size[1] / 2];
  const face = (a: V3, b: V3, o: BoxOpt = {}) => box(wood, a, b, { r: 0.05, grain: across, offset: off, ...o });
  const upright = (a: V3, b: V3) => box(wood, a, b, { r: 0.05, grain: d.grain === "across" ? "z" : "y", offset: off });

  // the box: sides run full height and depth, flush with the fronts, as in the shop's own work
  fixed.add(upright([-X, L.y0, 0], [-X + t, L.y1, zF]));
  fixed.add(upright([X - t, L.y0, 0], [X, L.y1, zF]));
  fixed.add(box(wood, [-X + t, L.y0, 0], [X - t, L.y0 + t, L.base ? zF : zB - 0.05], { grain: "x", r: 0.03 }));
  fixed.add(box(wood, [-X + t, L.y0 + t, 0], [X - t, L.y1, 0.5], { grain: across }));
  for (const x of L.dividers) fixed.add(upright([x - t / 2, L.base ? L.base.y1 : L.y0 + t, 0.5], [x + t / 2, L.y1, zF]));
  if (L.base) fixed.add(box(wood, [-X + t, L.base.y1, 0.5], [X - t, L.base.y1 + t, zF], { grain: "x", r: 0.04 }));
  for (const b of L.bays) {
    for (const y of b.shelves) fixed.add(box(wood, [b.x0, y - t / 2, 0.5], [b.x1, y + t / 2, zF - 0.4], { grain: "x", r: 0.04 }));
    fixed.add(box(wood, [b.x0, b.y1 - t, 0.5], [b.x1, b.y1, zF], { grain: "x", r: 0.04 }));
    if (!L.base) fixed.add(box(wood, [b.x0, L.y0, zB - 0.1], [b.x1, L.y0 + t, zF], { grain: "x", r: 0.04 }));
  }
  if (L.toeKick) {
    fixed.add(upright([-X, 0, 0], [-X + t, L.toeKick, zF - 3]));
    fixed.add(upright([X - t, 0, 0], [X, L.toeKick, zF - 3]));
    fixed.add(box(wood, [-X + t, 0, zF - 3.75], [X - t, L.toeKick, zF - 3.02], { grain: "x" }));
  }
  if (L.base) towels(fixed, sf, L.base.x0, L.base.x1, L.base.y0, L.base.y1, zF);
  for (const b of L.bays) towels(fixed, sf, b.x0, b.x1, b.y0, b.shelves[0] ?? b.y1, zF);

  // fronts, each with its drawer box, in groups that can open
  const rows = Math.max(...L.fronts.map((f) => f.row), 0) + 1;
  for (const f of L.fronts) {
    const g = new THREE.Group();
    g.add(face([f.x0, f.y0, zB], [f.x1, f.y1, zF]));
    handle(g, metal, d.handle, f, zF);
    if (f.kind === "fixed") fixed.add(g);
    else if (f.box) {
      drawerBox(g, sf, f.box, zB);
      const m = mergeByMaterial(g);
      // lower drawers come out further, so every one shows its inside
      const reach = Math.min(L.D * 0.72, 6.5 + (f.row * 6.5) / Math.max(1, rows - 1));
      moving.push({ group: m, open: (k) => void (m.position.z = reach * k) });
    } else {
      const m = mergeByMaterial(g);
      const hx = f.hinge === "left" ? f.x0 : f.x1;
      const pivot = new THREE.Group();
      pivot.position.set(hx, 0, zF - 0.4);
      m.position.set(-hx, 0, -(zF - 0.4));
      pivot.add(m);
      moving.push({ group: pivot, open: (k) => void (pivot.rotation.y = (f.hinge === "left" ? -1 : 1) * 1.75 * k) });
    }
  }
  // above each row: the finger channel, or a hair of shadow, with a rail set back behind it
  for (const f of L.fronts) {
    const deep = d.handle === "channel" ? 1 : 0.3;
    fixed.add(box({ mat: sf.channel(d.finish) }, [f.x0 - 0.1, f.y1 - 0.9, zB - deep - 0.5], [f.x1 + 0.1, f.y1 + L.channel, zB - deep], { cast: false }));
  }

  // countertop, basin, faucet, drain
  const cx0 = -X - L.overLeft;
  const cx1 = X + L.overRight;
  const cz = zF + L.overFront;
  const vessel = d.sink === "vessel" && !L.apron;
  const holes = L.sinks.map((s) => (vessel ? { x: s.x, z: s.z, w: 1.8, d: 1.8, r: 0.9 } : { x: s.x, z: s.z, w: s.w, d: s.d, r: L.apron ? 0.6 : 2.2 }));
  const so: [number, number] = [stone.size[0] * 0.31, stone.size[1] * 0.27];
  fixed.add(slab(stone, cx0, cx1, L.y1, L.counterTop, cz, holes, so));
  const splash = 4;
  if (!vessel && !L.apron) fixed.add(box(stone, [cx0, L.counterTop, 0], [cx1, L.counterTop + splash, 0.75], { r: 0.06, grain: "y", offset: so }));
  for (const s of L.sinks) {
    const P = L.apron ? stone.mat : sf.common("porcelain");
    if (vessel) {
      const R = Math.min(s.w, s.d) / 2;
      const prof = [[0.35, 0], [0.55, 0.02], [0.72, 0.9], [0.9, 2.6], [1, 4.9], [1, 5.15], [0.955, 5.15], [0.86, 2.9], [0.66, 1.15], [0.4, 0.7], [0, 0.62]];
      put(fixed, new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r * R, y)), 64), sf.common("porcelain"), [s.x, L.counterTop, s.z]);
      cyl(fixed, sf.common("drain"), [s.x, L.counterTop + 0.68, s.z], 0.85, 0.85, 0.12);
      if (d.faucet === "wall") wallFaucet(fixed, metal, s.x, L.counterTop + 9.5, s.z - 0.5);
      else faucet(fixed, metal, s.x, L.counterTop, Math.max(1.7, s.z - R - 1.7), true);
    } else {
      const under = L.apron ? L.counterTop - 0.09 : L.y1 + 0.02;
      const deep = L.apron ? 4.8 : s.h - 0.3;
      const grow = L.apron ? 0 : 0.16;
      const ring = (k: number, r: number) => roundRect((s.w + grow * 2) * k, (s.d + grow * 2) * k, r, 8);
      const r0 = L.apron ? 0.6 : 2.3;
      const bowl = loft([
        [under, ring(1, r0)],
        [under - deep * 0.45, ring(0.975, r0 + 0.1)],
        [under - deep * 0.78, ring(0.94, r0 + 0.3)],
        [under - deep * 0.93, ring(0.87, r0 + 0.5)],
        [under - deep, ring(0.74, r0 + 0.4)],
        [under - deep - 0.18, ring(0.12, 1)],
      ], true);
      skin(bowl.index ? bowl : bowl, { mat: P, size: L.apron ? stone.size : undefined }, "y", [s.x, 0, s.z], so);
      (P as THREE.MeshPhysicalMaterial).side = L.apron ? THREE.FrontSide : THREE.DoubleSide;
      put(fixed, bowl, P, [s.x, 0, s.z], false);
      cyl(fixed, sf.common("drain"), [s.x, under - deep - 0.08, s.z], 0.9, 0.9, 0.12);
      if (d.faucet === "wall") wallFaucet(fixed, metal, s.x, L.counterTop + 7.5, s.z - 0.5);
      else faucet(fixed, metal, s.x, L.counterTop, Math.max(1.7, s.z - s.d / 2 - 1.7), false);
    }
    trap(fixed, sf.common("pipe"), s.x, L.apron || vessel ? L.y1 : L.y1 - s.h, s.z, Math.max(L.y0 + 5, L.drain.at));
  }
  return { fixed: mergeByMaterial(fixed), moving, mirrors: [] };
}

/** The mirror cabinet over the vanity, or a plain mirror when none is ordered. */
export function buildMirror(d: VanityDesign, C: CabinetLayout | null, place: { cx: number; y0: number; W: number }, sf: Surfaces): Built {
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
    const one = (cx: number, w: number, h: number) => {
      const y0 = place.y0;
      const outer = roundRect(w, h, 1.9, 12);
      const sh = new THREE.Shape(outer.map(([x, y]) => new THREE.Vector2(x, y)));
      sh.holes.push(new THREE.Path(roundRect(w - 0.7, h - 0.7, 1.6, 12).map(([x, y]) => new THREE.Vector2(x, y))));
      const geo = new THREE.ExtrudeGeometry(sh, { depth: 1, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 2 });
      put(fixed, geo, M, [cx, y0 + h / 2, 0.1]);
      glass(cx - w / 2 + 0.32, y0 + 0.32, cx + w / 2 - 0.32, y0 + h - 0.32, 0.8, 1.6);
    };
    const two = d.sinks === 2 && place.W >= 60;
    if (two) for (const s of [-1, 1]) one(place.cx + (s * place.W) / 4, Math.min(26, place.W * 0.36), 34);
    else one(place.cx, Math.max(18, Math.min(place.W * 0.72, 44)), 34);
    return { fixed: mergeByMaterial(fixed), moving: [], mirrors };
  }
  const wood = sf.finish(d.finish);
  const t = 0.75;
  const z = C.proud; // how far the cabinet stands out from the wall
  const [x0, x1, y0, y1] = [place.cx + C.x0, place.cx + C.x1, place.y0, place.y0 + C.H];
  const grain = (horizontal: boolean): Axis => (horizontal ? "x" : "y");
  const bar = (a: V3, b: V3, horizontal: boolean) => fixed.add(box(wood, a, b, { r: 0.05, grain: grain(horizontal), offset: [7, 3] }));
  if (C.led) {
    // light glows past the edge of the glass onto the wall
    fixed.add(box({ mat: sf.common("lamp") }, [x0 + 0.5, y0 + 0.5, z - 0.6], [x1 - 0.5, y1 - 0.5, z - 0.5], { cast: false }));
    bar([x0 + 1, y0 + 1, 0], [x1 - 1, y1 - 1, z - 0.6], false);
  } else {
    bar([x0, y0, 0], [x0 + t, y1, z], false);
    bar([x1 - t, y0, 0], [x1, y1, z], false);
    bar([x0 + t, y1 - t, 0], [x1 - t, y1, z], true);
    bar([x0 + t, y0, 0], [x1 - t, y0 + t, z], true);
    bar([x0 + t, y0 + t, 0], [x1 - t, y1 - t, 0.4], false);
  }
  for (const b of C.bays) {
    const [bx0, bx1] = [place.cx + b.x0, place.cx + b.x1];
    for (const y of b.shelves) bar([bx0, place.y0 + y - t / 2, 0.4], [bx1, place.y0 + y + t / 2, z - 0.3], true);
  }
  for (const p of C.panels) bar([place.cx + p.x0, place.y0 + p.y0, 0.4], [place.cx + p.x1, place.y0 + p.y1, z], p.x1 - p.x0 > p.y1 - p.y0);
  for (const m of C.doors) {
    const back: Skin = { mat: sf.common("gap") };
    const zg = C.led ? z : z - 0.15;
    fixed.add(box(back, [place.cx + m.x0, place.y0 + m.y0, zg - 0.5], [place.cx + m.x1, place.y0 + m.y1, zg - 0.05], { cast: true }));
    glass(place.cx + m.x0 + 0.04, place.y0 + m.y0 + 0.04, place.cx + m.x1 - 0.04, place.y0 + m.y1 - 0.04, zg);
  }
  return { fixed: mergeByMaterial(fixed), moving: [], mirrors };
}

// ---------------------------------------------------------------- dressing (not for sale)

function leafGeo(len: number, w: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, len, 4, 8);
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

export function dressing(sf: Surfaces, L: { counterTop: number; x0: number; x1: number; z: number }, wide: boolean): THREE.Group {
  const g = new THREE.Group();
  const rnd = seeded(5);
  const y = L.counterTop;
  // olive branches in a stoneware vase
  const vx = L.x1 - 5.2;
  const vz = Math.min(8, L.z * 0.4);
  const vase = [[0, 0], [1.5, 0], [1.9, 0.5], [2.15, 2], [1.95, 3.9], [1.2, 5.1], [0.95, 5.9], [1.1, 6.4], [0.95, 6.4], [0.8, 5.9], [0, 5.6]];
  put(g, new THREE.LatheGeometry(vase.map(([a, b]) => new THREE.Vector2(a, b)), 40), sf.common("pot"), [vx, y, vz]);
  for (let b = 0; b < 6; b++) {
    const a = (b / 6) * TAU + rnd() * 0.7;
    const len = 7.5 + rnd() * 5;
    const lean = 0.3 + rnd() * 0.42;
    const at = (t: number): V3 => [vx + Math.cos(a) * lean * len * t ** 1.5, y + 5.6 + len * t * (1 - lean * 0.28 * t), vz + Math.sin(a) * lean * len * t ** 1.5 * 0.7];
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
  if (wide) {
    // soap bottle on the other side
    const sx = L.x0 + 4.6;
    cyl(g, sf.common("soap"), [sx, y + 2.1, 5.2], 1.15, 1.15, 4.2);
    cyl(g, sf.common("gap"), [sx, y + 4.6, 5.2], 0.42, 0.42, 0.9);
    cyl(g, sf.common("gap"), [sx, y + 5.3, 5.6], 0.14, 0.14, 1.7, "z", 12);
  }
  return mergeByMaterial(g);
}
