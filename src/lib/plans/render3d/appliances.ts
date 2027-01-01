// Price my plans 3D: appliances that read as real (stainless range, fridge, dishwasher, hood),
// undermount sinks and faucets. Run-local coordinates (X along, Y up, Z out from the wall).
import * as THREE from "three";
import type { Piece } from "@plans/types.ts";
import { boxMesh } from "./geom";
import { frustumGeo, rod, type Ctx } from "./parts";
import { FRONT_T, REVEAL, TOE_BASE, TOE_SET } from "./fronts";
import type { SinkCut } from "./counters";
import { ovenZone } from "../ovenTower";

function bar(g: THREE.Object3D, mat: THREE.Material, a: THREE.Vector3, b: THREE.Vector3, out: number, r = 0.42) {
  // a handle bar from a to b, standing `out` inches proud on two posts (posts go back along -Z)
  g.add(rod(mat, a, b, r, 18));
  const dir = b.clone().sub(a).normalize();
  for (const t of [0.08, 0.92]) {
    const p = a.clone().lerp(b, t);
    g.add(rod(mat, p, p.clone().add(new THREE.Vector3(0, 0, -out)), r * 0.7, 12));
  }
  void dir;
}

export function range(g: THREE.Object3D, ctx: Ctx, p: Piece) {
  const S = ctx.lib.common("stainless");
  const D = ctx.lib.common("stainless-dark");
  const K = ctx.lib.common("black-glass");
  const CI = ctx.lib.common("cast-iron");
  const T = ctx.lib.common("toe");
  const x0 = p.x + REVEAL / 2;
  const x1 = p.x + p.width - REVEAL / 2;
  const w = x1 - x0;
  const top = p.height; // 36
  const fz = p.depth; // front of the body (25)
  g.add(boxMesh(T, x0 + 0.5, 0, 2, x1 - 0.5, 3.6, fz - 3));
  g.add(boxMesh(S, x0, 3.6, 0.5, x1, top - 0.7, fz - 1, { r: 0.12 }));
  g.add(boxMesh(D, x0, top - 0.7, 0.5, x1, top - 0.3, fz, { r: 0.08 })); // cooktop plate
  g.add(boxMesh(S, x0, top - 0.7, 0.4, x1, top + 3.2, 2.6, { r: 0.25 })); // backguard
  // control panel + knobs
  g.add(boxMesh(S, x0 + 0.1, top - 6, fz - 1, x1 - 0.1, top - 0.75, fz + 0.2, { r: 0.15 }));
  const burners = w >= 34 ? 6 : 4;
  const knobs = burners + 1;
  for (let i = 0; i < knobs; i++) {
    const kx = x0 + 3 + ((w - 6) * (i + 0.5)) / knobs;
    const k = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.95, 1.3, 20), S);
    k.rotation.x = Math.PI / 2;
    k.position.set(kx, top - 3.4, fz + 0.85);
    k.castShadow = true;
    g.add(k);
    g.add(boxMesh(D, kx - 0.12, top - 3.4, fz + 1.45, kx + 0.12, top - 2.6, fz + 1.55, { cast: false }));
  }
  // oven door with a dark glass window and a bar handle
  g.add(boxMesh(S, x0 + 0.1, 8.6, fz - 1, x1 - 0.1, top - 6.15, fz + 0.6, { r: 0.25 }));
  g.add(boxMesh(K, x0 + 3, 12, fz + 0.6, x1 - 3, top - 11, fz + 0.66, { cast: false }));
  bar(g, S, new THREE.Vector3(x0 + 2.5, top - 8.2, fz + 2.2), new THREE.Vector3(x1 - 2.5, top - 8.2, fz + 2.2), 1.6, 0.45);
  // storage drawer
  g.add(boxMesh(S, x0 + 0.1, 3.7, fz - 1, x1 - 0.1, 8.4, fz + 0.4, { r: 0.2 }));
  bar(g, S, new THREE.Vector3(x0 + w * 0.3, 7, fz + 1.4), new THREE.Vector3(x1 - w * 0.3, 7, fz + 1.4), 1, 0.3);
  // grates and burners
  const grates = w >= 34 ? 3 : 2;
  const gw = (w - 1.5) / grates;
  for (let i = 0; i < grates; i++) {
    const gx0 = x0 + 0.75 + i * gw + 0.15;
    const gx1 = gx0 + gw - 0.3;
    const z0 = 3.4;
    const z1 = fz - 1.6;
    const y0 = top - 0.3;
    const y1 = top + 0.55;
    const t = 0.42;
    g.add(boxMesh(CI, gx0, y0, z0, gx1, y1, z0 + t));
    g.add(boxMesh(CI, gx0, y0, z1 - t, gx1, y1, z1));
    g.add(boxMesh(CI, gx0, y0, z0, gx0 + t, y1, z1));
    g.add(boxMesh(CI, gx1 - t, y0, z0, gx1, y1, z1));
    const mx = (gx0 + gx1) / 2;
    g.add(boxMesh(CI, mx - t / 2, y0, z0, mx + t / 2, y1, z1));
    for (const zc of [z0 + (z1 - z0) * 0.28, z0 + (z1 - z0) * 0.72]) {
      g.add(boxMesh(CI, gx0, y0, zc - t / 2, gx1, y1, zc + t / 2));
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.8, 0.6, 24), CI);
      cap.position.set(mx, top - 0.05, zc);
      g.add(cap);
    }
  }
}

/** The oven in a wall oven cabinet: stainless with a dark glass door, controls on top and a bar handle. */
export function wallOven(g: THREE.Object3D, ctx: Ctx, p: Piece) {
  const S = ctx.lib.common("stainless");
  const K = ctx.lib.common("black-glass");
  const { from, to } = ovenZone(p.height);
  const x0 = p.x + 0.6;
  const x1 = p.x + p.width - 0.6;
  const y0 = p.elevation + from + REVEAL;
  const y1 = p.elevation + to - REVEAL;
  const fz = p.depth;
  g.add(boxMesh(S, x0, y0, fz - 1.2, x1, y1, fz + 0.2, { r: 0.15 }));
  g.add(boxMesh(K, x0 + 0.5, y1 - 4.6, fz + 0.2, x1 - 0.5, y1 - 0.5, fz + 0.28, { cast: false }));
  g.add(boxMesh(S, x0 + 0.1, y0 + 0.6, fz, x1 - 0.1, y1 - 5, fz + 0.8, { r: 0.25 }));
  g.add(boxMesh(K, x0 + 3, y0 + 4, fz + 0.8, x1 - 3, y1 - 10, fz + 0.86, { cast: false }));
  bar(g, S, new THREE.Vector3(x0 + 2.5, y1 - 7.2, fz + 2.4), new THREE.Vector3(x1 - 2.5, y1 - 7.2, fz + 2.4), 1.6, 0.45);
}

export function fridge(g: THREE.Object3D, ctx: Ctx, p: Piece) {
  const S = ctx.lib.common("stainless");
  const D = ctx.lib.common("stainless-dark");
  const T = ctx.lib.common("toe");
  const x0 = p.x + 0.25;
  const x1 = p.x + p.width - 0.25;
  const H = p.height;
  const fz = p.depth;
  const door = 2.4;
  g.add(boxMesh(D, x0 + 0.1, 0.8, 0, x1 - 0.1, H, fz - door, { r: 0.2 }));
  g.add(boxMesh(T, x0 + 1, 0, 1, x1 - 1, 0.8, fz - door - 0.5));
  const split = H * 0.36;
  const mid = (x0 + x1) / 2;
  // French doors
  g.add(boxMesh(S, x0, split + 0.15, fz - door, mid - 0.08, H, fz, { r: 0.35 }));
  g.add(boxMesh(S, mid + 0.08, split + 0.15, fz - door, x1, H, fz, { r: 0.35 }));
  // freezer drawer
  g.add(boxMesh(S, x0, 0.9, fz - door, x1, split - 0.15, fz, { r: 0.35 }));
  const out = 1.8;
  bar(g, S, new THREE.Vector3(mid - 1.8, split + 8, fz + out), new THREE.Vector3(mid - 1.8, H - 8, fz + out), out, 0.48);
  bar(g, S, new THREE.Vector3(mid + 1.8, split + 8, fz + out), new THREE.Vector3(mid + 1.8, H - 8, fz + out), out, 0.48);
  bar(g, S, new THREE.Vector3(x0 + 4, split - 3, fz + out), new THREE.Vector3(x1 - 4, split - 3, fz + out), out, 0.48);
}

export function dishwasher(g: THREE.Object3D, ctx: Ctx, p: Piece) {
  const S = ctx.lib.common("stainless");
  const R = ctx.lib.common("reveal");
  const T = ctx.lib.common("toe");
  const x0 = p.x + REVEAL / 2;
  const x1 = p.x + p.width - REVEAL / 2;
  const fz = p.depth;
  // the body ends above the toe kick, which sits back in line with the cabinets' own
  g.add(boxMesh(R, x0, TOE_BASE, 0.5, x1, p.height, fz - 0.8, { cast: false }));
  g.add(boxMesh(T, x0, 0, 0.5, x1, TOE_BASE, fz - FRONT_T - TOE_SET, { cast: false }));
  g.add(boxMesh(S, x0, TOE_BASE, fz - 0.8, x1, p.height - REVEAL / 2, fz, { r: 0.12 }));
  bar(g, S, new THREE.Vector3(x0 + 3, p.height - 3.2, fz + 1.4), new THREE.Vector3(x1 - 3, p.height - 3.2, fz + 1.4), 1.4, 0.38);
}

export function hood(g: THREE.Object3D, ctx: Ctx, p: Piece, ceiling: number) {
  const S = ctx.lib.common("stainless");
  const D = ctx.lib.common("stainless-dark");
  // everything stays inside the hood's own width (a hair in from each side), so it never cuts into a neighbor
  const x0 = p.x + 0.125;
  const x1 = p.x + p.width - 0.125;
  const w = x1 - x0;
  const cx = (x0 + x1) / 2;
  const y0 = p.elevation;
  const d = Math.min(p.depth, 22);
  g.add(boxMesh(S, x0, y0, 0, x1, y0 + 3.2, d, { r: 0.2 }));
  g.add(boxMesh(D, x0 + 1.2, y0 - 0.02, 1.5, x1 - 1.2, y0 + 0.05, d - 1.2, { cast: false }));
  const fy = y0 + 3.2;
  const fh = Math.min(10, Math.max(4, (ceiling - fy) * 0.3));
  const cw = Math.min(w - 1, Math.max(10, w * 0.38));
  const cd = Math.min(11, d * 0.6);
  // the canopy starts a quarter inch in from the band's sides and back face
  const f = new THREE.Mesh(frustumGeo(w - 0.5, d - 0.25, cw, cd, fh), S);
  f.position.set(cx, fy, 0);
  f.castShadow = true;
  f.receiveShadow = true;
  g.add(f);
  if (ceiling > fy + fh + 0.5) g.add(boxMesh(S, cx - cw / 2, fy + fh, 0, cx + cw / 2, ceiling, cd, { r: 0.1 }));
}

/** Undermount basin below a counter cut. `topUnder` = underside of the counter. */
export function basin(g: THREE.Object3D, ctx: Ctx, s: SinkCut, topUnder: number) {
  const vanity = s.kind === "vanity";
  const M = vanity ? ctx.lib.common("porcelain") : ctx.lib.common("stainless");
  const depth = vanity ? 6 : 9;
  const t = 0.12;
  const x0 = s.cx - s.w / 2 - 0.2;
  const x1 = s.cx + s.w / 2 + 0.2;
  const z0 = s.cz - s.d / 2 - 0.2;
  const z1 = s.cz + s.d / 2 + 0.2;
  const yb = topUnder - depth;
  const o = { cast: false };
  g.add(boxMesh(M, x0, yb, z0, x1, yb + t, z1, o));
  g.add(boxMesh(M, x0, yb, z0, x0 + t, topUnder, z1, o));
  g.add(boxMesh(M, x1 - t, yb, z0, x1, topUnder, z1, o));
  g.add(boxMesh(M, x0, yb, z0, x1, topUnder, z0 + t, o));
  g.add(boxMesh(M, x0, yb, z1 - t, x1, topUnder, z1, o));
  const drain = new THREE.Mesh(new THREE.CylinderGeometry(vanity ? 0.8 : 1.7, vanity ? 0.8 : 1.7, 0.08, 24), ctx.lib.common("drain"));
  drain.position.set(s.cx, yb + t + 0.03, s.cz + (vanity ? 0 : 1));
  g.add(drain);
}

/** Faucet behind a sink. `top` = counter surface. */
export function faucet(g: THREE.Object3D, ctx: Ctx, s: SinkCut, top: number) {
  const M = ctx.faucet;
  const vanity = s.kind === "vanity";
  const bx = s.cx;
  const bz = s.cz - s.d / 2 - (vanity ? 1.9 : 2.4);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(vanity ? 0.9 : 1.15, vanity ? 1.0 : 1.3, 0.6, 24), M);
  base.position.set(bx, top + 0.3, bz);
  base.castShadow = true;
  g.add(base);
  const rise = vanity ? 6.5 : 13.5;
  const reach = vanity ? 4.6 : 8;
  const drop = vanity ? 1.4 : 3.5;
  const r = vanity ? 0.42 : 0.55;
  const R = reach / 2;
  const yc = top + rise - R;
  const zc = bz + R;
  const pts: THREE.Vector3[] = [new THREE.Vector3(bx, top + 0.5, bz), new THREE.Vector3(bx, (top + yc) / 2, bz)];
  for (let i = 0; i <= 12; i++) {
    const a = Math.PI - (i / 12) * Math.PI;
    pts.push(new THREE.Vector3(bx, yc + R * Math.sin(a), zc + R * Math.cos(a)));
  }
  pts.push(new THREE.Vector3(bx, yc - drop, bz + reach));
  const curve = new THREE.CatmullRomCurve3(pts, false, "catmullrom", 0.2);
  const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 48, r, 14, false), M);
  tube.castShadow = true;
  g.add(tube);
  // lever
  g.add(rod(M, new THREE.Vector3(bx + (vanity ? 1.1 : 1.4), top + (vanity ? 2.6 : 4.2), bz), new THREE.Vector3(bx + (vanity ? 3.2 : 4), top + (vanity ? 3.4 : 5.2), bz - 0.4), 0.22, 10));
  g.add(rod(M, new THREE.Vector3(bx, top + (vanity ? 2.6 : 4.2), bz), new THREE.Vector3(bx + (vanity ? 1.2 : 1.5), top + (vanity ? 2.6 : 4.2), bz), vanity ? 0.45 : 0.55, 14));
}
