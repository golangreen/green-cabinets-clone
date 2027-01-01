// Price my plans 3D: what makes a room look lived in and photographed, around the cabinets and
// never over them: the stone on the wall behind the counter, a window, two lamps over an island,
// downlights and baseboards. No light strips in or under the cabinets: nothing we sell says they
// come with it. Run-local frame unless noted (X along, Y up, Z out).
import * as THREE from "three";
import type { AreaLayout } from "@plans/types.ts";
import { splashCells } from "@plans/splash.ts";
import { boxMesh, projectUVs, seeded } from "./geom";
import type { CounterSeg } from "./counters";
import { rod, type Ctx } from "./parts";
import type { MaterialLib } from "./materials";
import type { RoomRect } from "./room";

/** Thickness of the stone on the wall. */
const SPLASH_T = 0.5;

/** The stone on the wall in the chosen slab: one continuous piece per wall, exactly what the price counts (splash.ts). */
export function splash(
  g: THREE.Object3D,
  ctx: Ctx,
  ri: number,
  slab: (len: number, height: number, tile: [number, number], rand: () => number) => { scale: number; turn: boolean; offset: [number, number] },
) {
  const run = ctx.layout.runs[ri];
  // (a caller that does not say gets the standard: a strip in a kitchen, nothing at a bar)
  const kind = ctx.splash ?? (ctx.layout.kind === "kitchen" ? "low" : "none");
  const cells = ctx.stone ? splashCells(ctx.layout, ri, kind) : [];
  if (!ctx.stone || !cells.length) return;
  const X0 = Math.min(...cells.map((c) => c.x0));
  const Y0 = Math.min(...cells.map((c) => c.y0));
  const w = slab(Math.max(...cells.map((c) => c.x1)) - X0, Math.max(...cells.map((c) => c.y1)) - Y0, ctx.stone.tile, seeded(run.length * 31 + ri));
  const mat = ctx.lib.shaded(ctx.stone, "splash");
  for (const c of cells) {
    // it stands on the counter (and a hair below, so no wall shows between them)
    const m = boxMesh(mat, c.x0, c.y0 - 0.4, 0, c.x1, c.y1, SPLASH_T, { vAxis: "y" });
    const uv = m.geometry.getAttribute("uv") as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) {
      const a = (uv.getX(i) - X0) / w.scale;
      const b = (uv.getY(i) - Y0) / w.scale;
      uv.setXY(i, (w.turn ? b : a) + w.offset[0], (w.turn ? a : b) + w.offset[1]);
    }
    g.add(m);
  }
}

/**
 * Two slim lamps over an island (one over a short one). They hang high: seen from across the
 * room they stand against the wall over the cabinets, not in front of the doors.
 */
export function pendants(g: THREE.Object3D, ctx: Ctx, seg: CounterSeg, ceiling: number) {
  const span = seg.x1 - seg.x0;
  if (ctx.layout.kind !== "kitchen" || span < 40 || ceiling < 94) return;
  const metal = ctx.lib.common(ctx.hwStyle === "brass" ? "hw:brass" : "hw:black");
  const z = (seg.z0 + seg.z1) / 2;
  const y = Math.max(ceiling - 26, 82);
  const at = span < 64 ? [0.5] : [0.27, 0.73];
  for (const t of at) {
    const x = seg.x0 + span * t;
    const shade = new THREE.Mesh(
      new THREE.LatheGeometry([new THREE.Vector2(2.5, 0), new THREE.Vector2(2.6, 0.15), new THREE.Vector2(2.5, 6.4), new THREE.Vector2(1.9, 7.2), new THREE.Vector2(0.5, 7.5), new THREE.Vector2(0.01, 7.5)], 32),
      metal,
    );
    shade.position.set(x, y, z);
    shade.castShadow = true;
    g.add(shade);
    const bulb = new THREE.Mesh(new THREE.CylinderGeometry(2.35, 2.35, 0.1, 24), ctx.lib.common("lamp"));
    bulb.position.set(x, y + 0.25, z);
    g.add(bulb);
    g.add(rod(metal, new THREE.Vector3(x, y + 7.4, z), new THREE.Vector3(x, ceiling - 0.6, z), 0.11, 8));
    g.add(rod(metal, new THREE.Vector3(x, ceiling - 0.7, z), new THREE.Vector3(x, ceiling, z), 2.2, 24));
  }
}

/** Inches of white casing around a window, inside the space the layout keeps free for it. */
export const CASING = 2.75;
const WALL_DEPTH = 4.5;

/** A white double-hung window in the wall behind a run (the wall leaves the hole, see build.ts). */
export function windowUnit(lib: MaterialLib, w: NonNullable<AreaLayout["window"]>): THREE.Group {
  const g = new THREE.Group();
  const T = lib.common("trim");
  const x0 = w.from + CASING;
  const x1 = w.to - CASING;
  const y0 = w.sill;
  const y1 = w.head - CASING;
  const o = { cast: false, r: 0.08 };
  // casing and stool
  g.add(boxMesh(T, w.from, y0, -0.06, x0, w.head, 0.7, o));
  g.add(boxMesh(T, x1, y0, -0.06, w.to, w.head, 0.7, o));
  g.add(boxMesh(T, x0, y1, -0.06, x1, w.head, 0.7, o));
  g.add(boxMesh(T, w.from, y0 - 1, -WALL_DEPTH, w.to, y0, 1.5, o));
  // the wall's thickness
  g.add(boxMesh(T, x0 - 0.5, y0, -WALL_DEPTH, x0, y1, 0, o));
  g.add(boxMesh(T, x1, y0, -WALL_DEPTH, x1 + 0.5, y1, 0, o));
  g.add(boxMesh(T, x0, y1, -WALL_DEPTH, x1, y1 + 0.5, 0, o));
  // two sashes, the lower one in front
  const mid = (y0 + y1) / 2;
  const sash = (a: number, b: number, z: number) => {
    const s = 1.5;
    g.add(boxMesh(T, x0, a, z, x0 + s, b, z + 1.1, o));
    g.add(boxMesh(T, x1 - s, a, z, x1, b, z + 1.1, o));
    g.add(boxMesh(T, x0, a, z, x1, a + s, z + 1.1, o));
    g.add(boxMesh(T, x0, b - s, z, x1, b, z + 1.1, o));
  };
  sash(y0, mid + 0.75, -2.6);
  sash(mid - 0.75, y1, -3.8);
  const out = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, y1 - y0), lib.common("outside"));
  out.position.set((x0 + x1) / 2, (y0 + y1) / 2, -WALL_DEPTH);
  g.add(out);
  return g;
}

/** Downlights in the ceiling (world frame): a calm grid, never closer than 26 in to a wall. */
export function downlights(lib: MaterialLib, r: RoomRect): THREE.Group {
  const g = new THREE.Group();
  const line = (a: number, b: number) => {
    const n = Math.max(1, Math.round((b - a - 52) / 54) + 1);
    return Array.from({ length: n }, (_, i) => (n === 1 ? (a + b) / 2 : a + 26 + ((b - a - 52) * i) / (n - 1)));
  };
  const lamp = lib.common("lamp");
  const trim = lib.common("trim");
  for (const x of line(r.x0, r.x1))
    for (const z of line(r.z0, r.z1)) {
      const disc = new THREE.Mesh(new THREE.CircleGeometry(1.9, 24), lamp);
      disc.rotation.x = Math.PI / 2;
      disc.position.set(x, r.height - 0.12, z);
      const ring = new THREE.Mesh(new THREE.RingGeometry(1.9, 2.6, 28), trim);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(x, r.height - 0.14, z);
      g.add(disc, ring);
    }
  return g;
}

/** What only a mirror sees. */
export const MIRROR_LAYER = 1;
/** The vanity's mirror looks at the far side of the room: tall windows across from it and to its sides. */
export function mirrorWindows(lib: MaterialLib, r: RoomRect, cx: number): THREE.Group {
  const g = new THREE.Group();
  const at = (x: number, z: number, rotY: number) => {
    const u = windowUnit(lib, { run: 0, from: -18, to: 18, sill: 26, head: Math.min(84, r.height - 9) });
    // it hangs on the closed wall, so it is flattened onto it
    u.scale.z = 0.12;
    u.position.set(x, 0, z);
    u.rotation.y = rotY;
    g.add(u);
  };
  for (const s of [-1, 1]) at(cx + s * 27, r.z1 - 0.6, Math.PI);
  at(r.x0 + 0.6, r.z0 + 106, Math.PI / 2);
  at(r.x1 - 0.6, r.z0 + 106, -Math.PI / 2);
  g.traverse((o) => o.layers.set(MIRROR_LAYER));
  return g;
}

/** White baseboards along the four walls (world frame). */
export function baseboards(lib: MaterialLib, r: RoomRect): THREE.Group {
  const g = new THREE.Group();
  const T = lib.common("trim");
  const [h, t] = [4.5, 0.45];
  // no outer side: from outside the room the walls are open, and so are these
  const board = (x0: number, z0: number, x1: number, z1: number, out: [number, number]) => {
    const m = boxMesh(T, x0, 0, z0, x1, h, z1, { cast: false });
    const geo = m.geometry;
    const normal = geo.getAttribute("normal");
    const index = Array.from(geo.index!.array);
    geo.setIndex(index.filter((_, i) => normal.getX(index[i - (i % 3)]) * out[0] + normal.getZ(index[i - (i % 3)]) * out[1] < 0.5));
    g.add(m);
  };
  board(r.x0, r.z0 - 0.06, r.x1, r.z0 + t, [0, -1]);
  board(r.x0, r.z1 - t, r.x1, r.z1 + 0.06, [0, 1]);
  board(r.x0 - 0.06, r.z0, r.x0 + t, r.z1, [-1, 0]);
  board(r.x1 - t, r.z0, r.x1 + 0.06, r.z1, [1, 0]);
  return g;
}

/**
 * A wall of len x height facing +Z, its foot at y = 0, centered on X, darkened a little toward the
 * corners, the floor and the ceiling, where a real room gets less light. `hole` stays open.
 */
export function wallMesh(mat: THREE.Material, len: number, height: number, hole?: { x0: number; x1: number; y0: number; y1: number }): THREE.Group {
  const g = new THREE.Group();
  const steps = (a: number, b: number, extra: number[]) => {
    const s = new Set<number>([a, b]);
    for (const d of [2, 5, 10, 18, 30]) if (2 * d < b - a) (s.add(a + d), s.add(b - d));
    for (const e of extra) if (e > a && e < b) s.add(e);
    return [...s].sort((p, q) => p - q);
  };
  const xs = steps(-len / 2, len / 2, hole ? [hole.x0, hole.x1] : []);
  const ys = steps(0, height, hole ? [hole.y0, hole.y1] : []);
  const pos: number[] = [];
  const col: number[] = [];
  const shade = (d: number) => 1 - 0.3 * Math.exp(-Math.max(0, d) / 9);
  const put = (x: number, y: number) => {
    pos.push(x, y, 0);
    const c = shade(x + len / 2) * shade(len / 2 - x) * shade(y) * shade(height - y);
    col.push(c, c, c);
  };
  for (let i = 0; i + 1 < xs.length; i++)
    for (let j = 0; j + 1 < ys.length; j++) {
      const [a, b, c, d] = [xs[i], xs[i + 1], ys[j], ys[j + 1]];
      if (hole && a >= hole.x0 - 0.01 && b <= hole.x1 + 0.01 && c >= hole.y0 - 0.01 && d <= hole.y1 + 0.01) continue;
      put(a, c), put(b, c), put(b, d), put(a, c), put(b, d), put(a, d);
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  projectUVs(geo);
  const m = new THREE.Mesh(geo, mat);
  m.receiveShadow = true;
  g.add(m);
  return g;
}
