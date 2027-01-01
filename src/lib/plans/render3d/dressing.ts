// Price my plans 3D: what makes a room look lived in and photographed, around the cabinets and
// never over them: the stone splash behind the counter, a window, two lamps over an island, hidden
// light strips, downlights and baseboards. Run-local frame unless noted (X along, Y up, Z out).
import * as THREE from "three";
import type { AreaLayout, Piece, Run } from "@plans/types.ts";
import { boxMesh, projectUVs, seeded } from "./geom";
import { COUNTER_T, planToRun, runToPlan, type CounterSeg } from "./counters";
import { FRONT_T, TOE_SET, hangOf, rodHeights } from "./fronts";
import { rod, type Ctx } from "./parts";
import type { MaterialLib } from "./materials";
import type { RoomRect } from "./room";

/** Under the wall cabinets, 18 in over the counter: where a splash ends when nothing hangs above it. */
const SPLASH_TOP = 54;
const SPLASH_T = 0.5;

/** Spans [x0, x1] of wall cabinets along a run (neighbors within 1.5 in join; hoods and gaps split). */
export function wallCabinetSpans(pieces: Array<{ kind: string; x: number; width: number; elevation: number; depth: number }>): Array<{ x0: number; x1: number; y: number; depth: number }> {
  const walls = pieces.filter((p) => (p.kind === "wall" || p.kind === "corner-wall" || p.kind === "filler") && p.elevation >= 40 && p.elevation <= 66).sort((a, b) => a.x - b.x);
  const out: Array<{ x0: number; x1: number; y: number; depth: number }> = [];
  for (const p of walls) {
    const last = out[out.length - 1];
    if (last && p.x <= last.x1 + 1.5 && Math.abs(p.elevation - last.y) < 1) {
      last.x1 = Math.max(last.x1, p.x + p.width);
      last.depth = Math.min(last.depth, p.depth);
    } else out.push({ x0: p.x, x1: p.x + p.width, y: p.elevation, depth: p.depth });
  }
  // a lone filler is not a cabinet run
  return out.filter((s) => s.x1 - s.x0 >= 9);
}

export interface SplashCell {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/**
 * The stone behind a wall run's counter: from the counter up to whatever hangs over it (wall
 * cabinets, a hood, a window sill), behind a range too, and around an inside corner where the
 * other run's counter meets this wall.
 */
export function splashCells(layout: AreaLayout, ri: number, segs: CounterSeg[]): SplashCell[] {
  const run = layout.runs[ri];
  if (run.island) return [];
  const cover: Array<[number, number, number]> = [];
  for (const s of segs) {
    const other = layout.runs[s.run];
    if (other.island) continue;
    const pts = [[s.x0, s.z0], [s.x1, s.z0], [s.x0, s.z1], [s.x1, s.z1]].map(([x, z]) => planToRun(run, ...runToPlan(other, x, z)));
    const zs = pts.map((p) => p[1]);
    if (Math.min(...zs) > 1 || Math.min(...zs) < -1 || Math.max(...zs) < 4) continue;
    const a = Math.max(0, Math.min(...pts.map((p) => p[0])));
    const b = Math.min(run.length, Math.max(...pts.map((p) => p[0])));
    if (b - a > 1) cover.push([a, b, s.base + COUNTER_T]);
  }
  if (!cover.length) return [];
  for (const p of run.pieces) if (p.kind === "range") cover.push([p.x, p.x + p.width, p.height - 0.5]);
  const over = run.pieces.filter((p) => p.elevation >= 40);
  const w = layout.window?.run === ri ? layout.window : undefined;
  const xs = new Set<number>();
  for (const [a, b] of cover) (xs.add(a), xs.add(b));
  for (const p of over) (xs.add(p.x), xs.add(p.x + p.width));
  if (w) (xs.add(w.from), xs.add(w.to));
  const cuts = [...xs].sort((a, b) => a - b);
  const out: SplashCell[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const [x0, x1] = [cuts[i], cuts[i + 1]];
    if (x1 - x0 < 0.05) continue;
    const m = (x0 + x1) / 2;
    const at = cover.filter(([a, b]) => m > a && m < b);
    if (!at.length) continue;
    const y0 = Math.max(...at.map((c) => c[2]));
    const above = over.filter((p) => m > p.x && m < p.x + p.width).map((p) => p.elevation);
    let y1 = above.length ? Math.min(...above) : SPLASH_TOP;
    if (w && m > w.from && m < w.to) y1 = Math.min(y1, w.sill - 1);
    // a sliver of wall beside the window gets no stone over the sill: it would read as a stray stick
    if (w && !above.length && x1 - x0 < 3 && (Math.abs(x0 - w.to) < 0.06 || Math.abs(x1 - w.from) < 0.06)) y1 = Math.min(y1, w.sill - 1);
    if (y1 - y0 < 1) continue;
    const last = out[out.length - 1];
    if (last && Math.abs(last.x1 - x0) < 0.06 && Math.abs(last.y0 - y0) < 0.06 && Math.abs(last.y1 - y1) < 0.06) last.x1 = x1;
    else out.push({ x0, x1, y0, y1 });
  }
  return out;
}

/** The splash in the chosen stone: one continuous piece of the slab per wall, with soft light under the wall cabinets. */
export function splash(
  g: THREE.Object3D,
  ctx: Ctx,
  ri: number,
  segs: CounterSeg[],
  slab: (len: number, height: number, tile: [number, number], rand: () => number) => { scale: number; turn: boolean; offset: [number, number] },
) {
  const run = ctx.layout.runs[ri];
  const cells = ctx.stone ? splashCells(ctx.layout, ri, segs) : [];
  if (!ctx.stone || !cells.length) return;
  const X0 = Math.min(...cells.map((c) => c.x0));
  const Y0 = Math.min(...cells.map((c) => c.y0));
  const w = slab(Math.max(...cells.map((c) => c.x1)) - X0, Math.max(...cells.map((c) => c.y1)) - Y0, ctx.stone.tile, seeded(run.length * 31 + ri));
  const mat = ctx.lib.shaded(ctx.stone, "splash");
  for (const c of cells) {
    const m = boxMesh(mat, c.x0, c.y0 - 0.1, 0, c.x1, c.y1, SPLASH_T, { vAxis: "y" });
    const uv = m.geometry.getAttribute("uv") as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) {
      const a = (uv.getX(i) - X0) / w.scale;
      const b = (uv.getY(i) - Y0) / w.scale;
      uv.setXY(i, (w.turn ? b : a) + w.offset[0], (w.turn ? a : b) + w.offset[1]);
    }
    g.add(m);
  }
  const glow = ctx.lib.glow("counter", ctx.stone, 0.5);
  for (const s of wallCabinetSpans(run.pieces)) {
    const under = cells.filter((c) => c.x1 > s.x0 + 0.5 && c.x0 < s.x1 - 0.5);
    if (!under.length) continue;
    const a = Math.max(s.x0, Math.min(...under.map((c) => c.x0)));
    const b = Math.min(s.x1, Math.max(...under.map((c) => c.x1)));
    light(g, glow, a, b, s.y, Math.min(17, s.y - Math.max(...under.map((c) => c.y0))), SPLASH_T + 0.02);
  }
}

/** A strip's light on the surface at z: brightest at `top`, gone `h` inches lower. */
function light(g: THREE.Object3D, mat: THREE.Material, x0: number, x1: number, top: number, h: number, z: number) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, h), mat);
  m.position.set((x0 + x1) / 2, top - h / 2, z);
  m.userData.keep = true;
  m.renderOrder = 1;
  g.add(m);
}

/** Light strips in an open closet section: under the top and under the shelf over the clothes. */
export function closetStrips(g: THREE.Object3D, ctx: Ctx, run: Run, p: Piece) {
  if (p.doors > 0 || (p.kind !== "closet-hang" && p.kind !== "closet-shelves")) return;
  const x0 = p.x + FRONT_T + 0.3;
  const x1 = p.x + p.width - 0.3;
  const at = [p.height - FRONT_T];
  if (p.kind === "closet-hang") at.push(...rodHeights(p.height, hangOf(ctx.layout, run, p)).map((y) => y + 2.6));
  const glow = ctx.lib.glow("front", ctx.front, 0.5);
  at.forEach((y, i) => {
    g.add(boxMesh(ctx.lib.common("lamp"), x0 + 0.4, y - 0.22, 0.55, x1 - 0.4, y - 0.02, 1, { cast: false, receive: false }));
    light(g, glow, x0, x1, y - 0.1, i === 0 && at.length > 1 ? 11.5 : Math.min(26, y - TOE_SET), 0.53);
  });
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
