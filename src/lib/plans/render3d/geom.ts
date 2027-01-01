// Price my plans 3D: geometry helpers. World units are inches.
//
// Every surface gets UVs in inches (texture repeat = 1 / photo size in
// inches), so one material per finish serves every door, drawer and panel at
// the true physical scale. `vAxis` says which local axis runs along the
// photo's height (the grain): "y" for doors, "x" for drawer fronts and shelves.

import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export type Axis = "x" | "y" | "z";

export interface UVOpts {
  /** Local axis that maps to the photo's v (its height, the grain on wood photos). */
  vAxis?: Axis;
  /** Offset in inches added to (u, v), so neighbors show different parts of the photo. */
  offset?: [number, number];
}

const AX: Record<Axis, number> = { x: 0, y: 1, z: 2 };

/** Planar UVs in inches, picked per vertex from the dominant normal axis. */
export function projectUVs(geo: THREE.BufferGeometry, opts: UVOpts = {}, origin: [number, number, number] = [0, 0, 0]) {
  const pos = geo.getAttribute("position") as THREE.BufferAttribute;
  let nor = geo.getAttribute("normal") as THREE.BufferAttribute | undefined;
  if (!nor) {
    geo.computeVertexNormals();
    nor = geo.getAttribute("normal") as THREE.BufferAttribute;
  }
  const vAx = AX[opts.vAxis ?? "y"];
  const [ou, ov] = opts.offset ?? [0, 0];
  const uv = new Float32Array(pos.count * 2);
  const p = [0, 0, 0];
  // Triangles pick one projection for all three corners (by their summed normal): a
  // rounded edge whose corners took different projections would squeeze the whole photo
  // into a hair-thin strip, which shimmers as a dotted line.
  const perFace = !geo.index && pos.count % 3 === 0;
  for (let i = 0; i < pos.count; i++) {
    p[0] = pos.getX(i) + origin[0];
    p[1] = pos.getY(i) + origin[1];
    p[2] = pos.getZ(i) + origin[2];
    let nx: number, ny: number, nz: number;
    if (perFace) {
      const f = i - (i % 3);
      nx = Math.abs(nor.getX(f) + nor.getX(f + 1) + nor.getX(f + 2));
      ny = Math.abs(nor.getY(f) + nor.getY(f + 1) + nor.getY(f + 2));
      nz = Math.abs(nor.getZ(f) + nor.getZ(f + 1) + nor.getZ(f + 2));
    } else {
      nx = Math.abs(nor.getX(i));
      ny = Math.abs(nor.getY(i));
      nz = Math.abs(nor.getZ(i));
    }
    const dom = nx >= ny && nx >= nz ? 0 : ny >= nz ? 1 : 2;
    // the two in-plane axes
    const a = dom === 0 ? 2 : 0;
    const b = dom === 1 ? 2 : 1;
    let u: number, v: number;
    if (vAx === a) {
      u = p[b];
      v = p[a];
    } else if (vAx === b) {
      u = p[a];
      v = p[b];
    } else {
      u = p[a];
      v = p[b];
    }
    uv[i * 2] = u + ou;
    uv[i * 2 + 1] = v + ov;
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return geo;
}

let corner: { side: Float32Array; normal: Float32Array } | null = null;
/**
 * three's RoundedBoxGeometry with one segment, without its UVs (ours replace them). A kitchen has
 * hundreds of these: the shape is worked out once and only stretched, which is many times faster.
 */
export function roundedBox(w: number, h: number, d: number, r: number): THREE.BufferGeometry {
  if (!corner) {
    const g = new RoundedBoxGeometry(2, 2, 2, 1, 0.5);
    const normal = g.getAttribute("normal").array as Float32Array;
    // position = side x (half size - r) + normal x r
    corner = { normal, side: (g.getAttribute("position").array as Float32Array).map((p, i) => Math.sign(p - normal[i] * 0.5)) };
  }
  const { side, normal } = corner;
  const half = [w / 2 - r, h / 2 - r, d / 2 - r];
  const pos = new Float32Array(side.length);
  for (let i = 0; i < pos.length; i++) pos[i] = side[i] * half[i % 3] + normal[i] * r;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(normal.slice(), 3));
  return g;
}

export interface BoxOpts extends UVOpts {
  /** Edge radius in inches (eased edges catch the light). 0 = sharp box. */
  r?: number;
  cast?: boolean;
  receive?: boolean;
}

/** A box spanning [x0, x1] x [y0, y1] x [z0, z1] in the parent's space, UVs in inches. */
export function boxMesh(mat: THREE.Material, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, opts: BoxOpts = {}): THREE.Mesh {
  const w = Math.max(0.01, Math.abs(x1 - x0));
  const h = Math.max(0.01, Math.abs(y1 - y0));
  const d = Math.max(0.01, Math.abs(z1 - z0));
  const r = Math.min(opts.r ?? 0, w / 2.2, h / 2.2, d / 2.2);
  const geo = r > 0.005 ? roundedBox(w, h, d, r) : new THREE.BoxGeometry(w, h, d);
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const cz = (z0 + z1) / 2;
  // UVs from parent-space coordinates, so adjacent boxes continue the photo
  projectUVs(geo, opts, [cx, cy, cz]);
  const m = new THREE.Mesh(geo, mat);
  m.position.set(cx, cy, cz);
  m.castShadow = opts.cast ?? true;
  m.receiveShadow = opts.receive ?? true;
  return m;
}

/**
 * Darken the edges of a door or drawer front with vertex colors, like the soft
 * shadow inside a real 1/8 in reveal: faces that turn away from the front
 * (normal not +Z) get `gap` on the front's outer boundary (the reveal between
 * neighbors) and `inner` inside it (a shaker frame's inner profile). The front
 * face itself stays 1. `rect` is the front's outline in the parent's x/y.
 * Needs a material with vertexColors (the front finish has it).
 */
export function shadeEdges(mesh: THREE.Mesh, rect: { x0: number; y0: number; x1: number; y1: number }, gap: number, inner: number) {
  const geo = mesh.geometry;
  const pos = geo.getAttribute("position") as THREE.BufferAttribute;
  const nor = geo.getAttribute("normal") as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  const [ox, oy] = [mesh.position.x, mesh.position.y];
  const e = 0.12;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + ox;
    const y = pos.getY(i) + oy;
    const outer = x <= rect.x0 + e || x >= rect.x1 - e || y <= rect.y0 + e || y >= rect.y1 - e;
    // faces turned up catch the high key light: they shade most (a lit sliver is what breaks into stitches);
    // faces turned down are in shadow already and shade least
    const ny = nor.getY(i);
    const s0 = outer ? gap : inner;
    const s = Math.min(1, Math.max(0.2, s0 - 0.3 * Math.max(0, ny) + (1 - s0) * 0.45 * Math.max(0, -ny)));
    const nz = Math.max(0, nor.getZ(i));
    // the eased corner (normal half way) already shades: only the flat front stays full
    const t = Math.min(1, Math.max(0, (nz - 0.55) / 0.43));
    const c = s + (1 - s) * t * t * (3 - 2 * t);
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = c;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
}

/**
 * Darken a box's face toward +Z (a carcass edge seen through the reveals between fronts):
 * vertex color `c` there, 1 elsewhere. Needs a vertex-colored material.
 */
export function shadeFrontFace(mesh: THREE.Mesh, c: number) {
  const geo = mesh.geometry;
  const nor = geo.getAttribute("normal") as THREE.BufferAttribute;
  const col = new Float32Array(nor.count * 3);
  for (let i = 0; i < nor.count; i++) col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = nor.getZ(i) > 0.5 ? c : 1;
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return mesh;
}

/** Deterministic pseudo-random numbers (mulberry32) so renders never flicker between builds. */
export function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(s: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

/**
 * Bake a built group into one mesh per material (a handful of draw calls
 * instead of hundreds). Keeps position, normal and uv (and color for vertex-colored materials).
 */
export function mergeByMaterial(group: THREE.Object3D): THREE.Group {
  group.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const buckets = new Map<string, { mat: THREE.Material; cast: boolean; receive: boolean; geos: THREE.BufferGeometry[] }>();
  const keep: THREE.Object3D[] = [];
  group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (Array.isArray(mesh.material) || mesh.userData.keep) {
      keep.push(mesh);
      return;
    }
    const mat = mesh.material as THREE.Material;
    const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : new THREE.BufferGeometry().copy(mesh.geometry);
    // vertex colors only where the material reads them (every merged piece then needs them)
    const colors = !!(mat as THREE.MeshStandardMaterial).vertexColors;
    for (const name of Object.keys(g.attributes)) if (name !== "position" && name !== "normal" && name !== "uv" && !(colors && name === "color")) g.deleteAttribute(name);
    if (!g.getAttribute("normal")) g.computeVertexNormals();
    if (!g.getAttribute("uv")) projectUVs(g);
    if (colors && !g.getAttribute("color")) g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(g.getAttribute("position").count * 3).fill(1), 3));
    g.clearGroups();
    g.morphAttributes = {};
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld));
    const key = `${mat.uuid}|${mesh.castShadow ? 1 : 0}|${mesh.receiveShadow ? 1 : 0}`;
    let b = buckets.get(key);
    if (!b) buckets.set(key, (b = { mat, cast: mesh.castShadow, receive: mesh.receiveShadow, geos: [] }));
    b.geos.push(g);
  });
  const out = new THREE.Group();
  for (const b of buckets.values()) {
    const merged = mergeGeometries(b.geos, false);
    for (const g of b.geos) g.dispose();
    if (!merged) continue;
    merged.computeBoundingBox();
    merged.computeBoundingSphere();
    const m = new THREE.Mesh(merged, b.mat);
    m.castShadow = b.cast;
    m.receiveShadow = b.receive;
    out.add(m);
  }
  for (const k of keep) {
    const m = k as THREE.Mesh;
    const clone = new THREE.Mesh(m.geometry.clone(), m.material);
    clone.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
    clone.castShadow = m.castShadow;
    clone.receiveShadow = m.receiveShadow;
    clone.renderOrder = m.renderOrder;
    out.add(clone);
  }
  // free the source geometries
  group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) mesh.geometry.dispose();
  });
  return out;
}

/** Dispose every geometry under an object (materials are owned by the material library). */
export function disposeGeometries(o: THREE.Object3D) {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (m.isMesh && m.geometry) m.geometry.dispose();
  });
}
