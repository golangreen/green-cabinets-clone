// Price my plans 3D: shared build context, fronts (slab / slim shaker / shaker) and handles.
import * as THREE from "three";
import type { AreaLayout, DoorStyle, HardwareStyle } from "@plans/types.ts";
import type { SplashKind } from "@plans/splash.ts";
import { boxMesh, shadeEdges, type Axis } from "./geom";
import { FRONT_T, frameWidth, type FrontRect, type PullSpec } from "./fronts";
import type { MaterialLib, Surface } from "./materials";

export interface Ctx {
  lib: MaterialLib;
  front: Surface;
  /** Countertop surface; null when the area has no countertop. */
  stone: Surface | null;
  hw: THREE.Material | null;
  hwStyle: HardwareStyle;
  faucet: THREE.Material;
  door: DoorStyle;
  layout: AreaLayout;
  /** The stone on the wall behind the counter (splashShown in @plans/splash.ts). */
  splash?: SplashKind;
  rand: () => number;
  /** Makes a live mirror of w x h inches facing +Z (a planar reflector), when the renderer supports it. */
  mirror?: (w: number, h: number) => THREE.Object3D;
}

export function offset(ctx: Ctx, s: Surface = ctx.front): [number, number] {
  return [ctx.rand() * s.tile[0], ctx.rand() * s.tile[1]];
}

/**
 * Photo offset (inches) that keeps a front of size (u0..u0+du, v0..v0+dv) in
 * photo space inside one tile when it fits, so no front shows a tile edge,
 * and still varies the grain from front to front.
 */
export function fitOffset(ctx: Ctx, u0: number, du: number, v0: number, dv: number, s: Surface = ctx.front): [number, number] {
  const pick = (start: number, size: number, tile: number) => (size < tile ? -start + ctx.rand() * (tile - size) : ctx.rand() * tile);
  return [pick(u0, du, s.tile[0]), pick(v0, dv, s.tile[1])];
}

export interface FrontOpts {
  style?: DoorStyle;
  /** Override the frame width (wall paneling). */
  frame?: number;
  mat?: THREE.Material;
}

/**
 * One door, drawer front or panel. `ox, oy` place the front's rect (piece-local)
 * in the run; `z0` is the front's back face. The front faces +Z.
 */
export function addFront(g: THREE.Object3D, ctx: Ctx, f: FrontRect, ox: number, oy: number, z0: number, opts: FrontOpts = {}) {
  const mat = opts.mat ?? ctx.front.mat;
  const style = opts.style ?? ctx.door;
  const x0 = ox + f.x;
  const y0 = oy + f.y;
  const x1 = x0 + f.w;
  const y1 = y0 + f.h;
  const z1 = z0 + FRONT_T;
  const vAxis: Axis = f.grain === "v" ? "y" : "x";
  const fw = opts.frame ?? frameWidth(style, f.w, f.h);
  // photo space: vertical grain maps (x, y) to (u, v); horizontal grain maps (y, x)
  const fit = (ax0: number, ax1: number, ay0: number, ay1: number, grain: "v" | "h") =>
    grain === "v" ? fitOffset(ctx, ax0, ax1 - ax0, ay0, ay1 - ay0) : fitOffset(ctx, ay0, ay1 - ay0, ax0, ax1 - ax0);
  // the edges inside a reveal sit in shadow: a dark line between fronts, never a lit sliver
  // that breaks into stitches at phone size. A shaker frame's inner profile shades less.
  const rect = { x0, y0, x1, y1 };
  const add = (m: THREE.Mesh) => {
    shadeEdges(m, rect, EDGE_GAP, EDGE_INNER);
    g.add(m);
  };
  if (fw <= 0) {
    // the eased edge shades with the reveal, so the dark seam is wide enough to read as one line on a phone
    add(boxMesh(mat, x0, y0, z0, x1, y1, z1, { r: 0.11, vAxis, offset: fit(x0, x1, y0, y1, f.grain) }));
    return;
  }
  const recess = style === "shaker" ? 0.375 : 0.25;
  const r = 0.08;
  // stiles run the full height (vertical grain), rails sit between them (horizontal grain)
  add(boxMesh(mat, x0, y0, z0, x0 + fw, y1, z1, { r, vAxis: "y", offset: fit(x0, x0 + fw, y0, y1, "v") }));
  add(boxMesh(mat, x1 - fw, y0, z0, x1, y1, z1, { r, vAxis: "y", offset: fit(x1 - fw, x1, y0, y1, "v") }));
  add(boxMesh(mat, x0 + fw, y0, z0, x1 - fw, y0 + fw, z1, { r, vAxis: "x", offset: fit(x0 + fw, x1 - fw, y0, y0 + fw, "h") }));
  add(boxMesh(mat, x0 + fw, y1 - fw, z0, x1 - fw, y1, z1, { r, vAxis: "x", offset: fit(x0 + fw, x1 - fw, y1 - fw, y1, "h") }));
  // recessed center panel, tucked under the frame
  add(boxMesh(mat, x0 + fw - 0.1, y0 + fw - 0.1, z0, x1 - fw + 0.1, y1 - fw + 0.1, z1 - recess, { r: 0.03, vAxis, offset: fit(x0 + fw, x1 - fw, y0 + fw, y1 - fw, f.grain) }));
}

/** Vertex shade of a front's outer edges (inside the reveal) and of a shaker frame's inner profile. */
export const EDGE_GAP = 0.4;
export const EDGE_INNER = 0.72;

/** A bar pull (or nothing for push to open). `fx, fy` is the front's lower-left corner in the run. */
export function addPull(g: THREE.Object3D, ctx: Ctx, p: PullSpec | null, fx: number, fy: number, zFace: number) {
  if (!p || !ctx.hw) return;
  const mat = ctx.hw;
  const cx = fx + p.x;
  const cy = fy + p.y;
  const out = 1.15;
  const r = ctx.hwStyle === "black" ? 0.24 : 0.22;
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(r, r, p.length, 18), mat);
  if (p.along === "h") bar.rotation.z = Math.PI / 2;
  bar.position.set(cx, cy, zFace + out);
  bar.castShadow = true;
  g.add(bar);
  const inset = Math.min(0.6, p.length * 0.12);
  for (const s of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, out, 12), mat);
    post.rotation.x = Math.PI / 2;
    const d = (p.length / 2 - inset) * s;
    post.position.set(cx + (p.along === "h" ? d : 0), cy + (p.along === "v" ? d : 0), zFace + out / 2);
    post.castShadow = true;
    g.add(post);
  }
  // rounded bar ends
  for (const s of [-1, 1]) {
    const cap = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 8), mat);
    const d = (p.length / 2) * s;
    cap.position.set(cx + (p.along === "h" ? d : 0), cy + (p.along === "v" ? d : 0), zFace + out);
    g.add(cap);
  }
}

/** A cylinder from a to b (legs, rods, spouts). */
export function rod(mat: THREE.Material, a: THREE.Vector3, b: THREE.Vector3, r: number, seg = 14): THREE.Mesh {
  const len = a.distanceTo(b);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, Math.max(0.01, len), seg), mat);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** A square frustum standing on y0: bottom rect [w0 x d0], top [w1 x d1], back faces flat at z = 0. */
export function frustumGeo(w0: number, d0: number, w1: number, d1: number, h: number): THREE.BufferGeometry {
  const b = [
    [-w0 / 2, 0, 0],
    [w0 / 2, 0, 0],
    [w0 / 2, 0, d0],
    [-w0 / 2, 0, d0],
  ];
  const t = [
    [-w1 / 2, h, 0],
    [w1 / 2, h, 0],
    [w1 / 2, h, d1],
    [-w1 / 2, h, d1],
  ];
  const quads: number[][][] = [
    [b[3], b[2], t[2], t[3]], // front
    [b[1], b[0], t[0], t[1]], // back
    [b[0], b[3], t[3], t[0]], // left
    [b[2], b[1], t[1], t[2]], // right
    [t[3], t[2], t[1], t[0]], // top
    [b[0], b[1], b[2], b[3]], // bottom
  ];
  const pos: number[] = [];
  for (const q of quads) pos.push(...q[0], ...q[1], ...q[2], ...q[0], ...q[2], ...q[3]);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}
