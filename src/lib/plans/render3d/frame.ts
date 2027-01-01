// Price my plans 3D: camera framing math (pure, no three.js).
//
// World units are inches. World axes: x right, y up, z = plan y (toward the
// viewer in the default view). A view is a camera direction plus a distance
// that fits every corner of the content box inside the frustum.

export type View = "angle" | "front" | "top";
export type Vec3 = [number, number, number];

export interface Box3Like {
  min: Vec3;
  max: Vec3;
}

export interface Framing {
  position: Vec3;
  target: Vec3;
  /** Vertical field of view in degrees (of the picture window). */
  fov: number;
  up: Vec3;
  /**
   * Vertical lens shift, as a fraction of the picture's half height (+ moves the
   * picture window up). A level camera with a shifted lens keeps verticals
   * vertical, like an architectural photo (camera.setViewOffset does it).
   */
  shift?: number;
}

/** One cabinet run as seen from above: its facing (unit vector on the floor, world x/z) and length. */
export interface Facing {
  n: [number, number];
  /** Unit direction along the run (world x/z). */
  dir: [number, number];
  length: number;
  island?: boolean;
}

/** One run's space in the room (cabinets, counter and wall cabinets together). */
export interface RunSpace extends Box3Like {
  n: [number, number];
  island?: boolean;
}

export const VIEW_FOV: Record<View, number> = { angle: 40, front: 26, top: 16 };
/** Eye height for the three-quarter view, inches (a camera held at 5 ft). */
export const EYE_HEIGHT = 60;
/** Eye height for low pieces (benches, desks): the camera stays above them. */
export const LOW_EYE_HEIGHT = 44;

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const norm = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

export function boxCorners(b: Box3Like): Vec3[] {
  const out: Vec3[] = [];
  for (const x of [b.min[0], b.max[0]]) for (const y of [b.min[1], b.max[1]]) for (const z of [b.min[2], b.max[2]]) out.push([x, y, z]);
  return out;
}

export function boxCenter(b: Box3Like): Vec3 {
  return [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2];
}

/**
 * Distance from `target` along `back` (unit vector from target to camera) at
 * which every point fits the frustum, with the target re-centered on the
 * points' projection. `margin` > 1 leaves breathing room.
 */
export function fitToPoints(
  points: Vec3[],
  target: Vec3,
  back: Vec3,
  up: Vec3,
  fovDeg: number,
  aspect: number,
  margin = 1.08,
): { target: Vec3; distance: number } {
  const f = scale(norm(back), -1); // camera forward
  let r = cross(f, up);
  if (Math.hypot(...r) < 1e-6) r = cross(f, [0, 0, -1]);
  r = norm(r);
  const u = norm(cross(r, f));
  const tV = Math.tan(((fovDeg / 2) * Math.PI) / 180);
  const tH = tV * Math.max(0.05, aspect);
  let t = target.slice() as Vec3;
  let d = 1;
  for (let iter = 0; iter < 6; iter++) {
    d = 1;
    for (const p of points) {
      const q = sub(p, t);
      const x = dot(q, r);
      const y = dot(q, u);
      const z = dot(q, f);
      d = Math.max(d, (Math.abs(x) * margin) / tH - z, (Math.abs(y) * margin) / tV - z);
    }
    // re-center: the projected extents should be symmetric around the view axis
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    for (const p of points) {
      const q = sub(p, t);
      const depth = Math.max(1e-3, dot(q, f) + d);
      const sx = dot(q, r) / depth;
      const sy = dot(q, u) / depth;
      minX = Math.min(minX, sx);
      maxX = Math.max(maxX, sx);
      minY = Math.min(minY, sy);
      maxY = Math.max(maxY, sy);
    }
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    if (Math.abs(cx) < 1e-4 && Math.abs(cy) < 1e-4) break;
    t = add(t, add(scale(r, cx * d), scale(u, cy * d)));
  }
  return { target: t, distance: d };
}

/**
 * Horizontal direction (world x/z, unit) from the content toward the camera
 * for the three-quarter view. `away` points from the content's center toward
 * its tall things (fridge, pantries): the camera turns to the other side so
 * they don't block the view. `flanked`: tall things stand at both ends, so the
 * camera turns less and looks in between them.
 */
export function angleDirection(facings: Facing[], away?: [number, number] | null, flanked = false): [number, number] {
  const walls = facings.filter((f) => !f.island && f.length > 0);
  const list = walls.length ? walls : facings;
  if (!list.length) return [Math.sin(0.5), Math.cos(0.5)];
  const sum: [number, number] = [0, 0];
  let total = 0;
  for (const f of list) {
    sum[0] += f.n[0] * f.length;
    sum[1] += f.n[1] * f.length;
    total += f.length;
  }
  // distinct facing directions (rounded to 45 degrees)
  const dirs = new Set(list.map((f) => Math.round((Math.atan2(f.n[1], f.n[0]) * 4) / Math.PI)));
  const mag = Math.hypot(sum[0], sum[1]);
  const rot = (v: [number, number], a: number): [number, number] => [v[0] * Math.cos(a) - v[1] * Math.sin(a), v[0] * Math.sin(a) + v[1] * Math.cos(a)];
  const awayScore = (d: [number, number]) => (away ? d[0] * away[0] + d[1] * away[1] : 0);
  const pick = (a: [number, number], b: [number, number]) => (awayScore(b) < awayScore(a) - 1e-6 ? b : a);
  if (mag < 0.25 * total) {
    // galley: look down the aisle from the open end without the tall things
    const longest = list.reduce((a, b) => (b.length > a.length ? b : a));
    // straight down the aisle: any sideways turn would put the camera behind a wall
    return pick([longest.dir[0], longest.dir[1]], [-longest.dir[0], -longest.dir[1]]);
  }
  const n: [number, number] = [sum[0] / mag, sum[1] / mag];
  const turn = flanked ? 0.34 : 0.52;
  if (dirs.size === 1) return pick(rot(n, -turn), rot(n, turn)); // one wall: a three-quarter turn
  if (dirs.size >= 3) return away ? pick(rot(n, -0.3), rot(n, 0.3)) : n; // U: turn away from the tall things, else straight in
  return n; // L: the diagonal already shows both runs
}

/**
 * The main run's facing for the elevation-like front view: the longest wall run. In a U that is
 * always the back wall (the one with nothing facing it), however long its legs are.
 */
export function frontDirection(facings: Facing[]): [number, number] {
  const walls = facings.filter((f) => !f.island && f.length > 0);
  const list = walls.length ? walls : facings;
  if (!list.length) return [0, 1];
  const faced = (f: Facing) => list.some((g) => g.n[0] * f.n[0] + g.n[1] * f.n[1] < -0.9);
  const back = list.filter((f) => !faced(f));
  const main = (back.length ? back : list).reduce((a, b) => (b.length > a.length + 0.5 ? b : a));
  return main.n;
}

/**
 * A level camera (pitch 0) at height `eye` looking along -h (h: unit vector on
 * the floor from the content toward the camera), as close as it can stand
 * while every point fits the picture. The camera slides sideways to center the
 * points; the vertical centering is done by a lens shift, so verticals stay
 * vertical. Returns the camera position, a target straight ahead at the
 * content's depth, and the shift (clamped to +-maxShift).
 */
export function fitLevel(
  points: Vec3[],
  center: Vec3,
  h: [number, number],
  eye: number,
  fovDeg: number,
  aspect: number,
  margin = 1.08,
  maxShift = 0.9,
): { position: Vec3; target: Vec3; shift: number; fill: [number, number] } {
  const hl = Math.hypot(h[0], h[1]) || 1;
  const hx = h[0] / hl;
  const hz = h[1] / hl;
  const f: Vec3 = [-hx, 0, -hz];
  const r: Vec3 = [hz, 0, -hx];
  const tV = Math.tan(((fovDeg / 2) * Math.PI) / 180);
  const tH = tV * Math.max(0.05, aspect);
  const near = 3;
  const pts = points.length ? points : [center];
  type Probe = { pos: Vec3; minX: number; maxX: number; minY: number; maxY: number; ok: boolean; shift: number };
  const probe = (d: number): Probe => {
    let lat = 0;
    let out: Probe | null = null;
    for (let it = 0; it < 10; it++) {
      const pos: Vec3 = [center[0] + hx * d + r[0] * lat, eye, center[2] + hz * d + r[2] * lat];
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      let ok = true;
      for (const p of pts) {
        const q = sub(p, pos);
        const z = dot(q, f);
        if (z < near) ok = false;
        const zz = Math.max(z, 1e-3);
        const x = dot(q, r) / zz;
        const y = (p[1] - eye) / zz;
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
      const shift = Math.max(-maxShift, Math.min(maxShift, (minY + maxY) / 2 / tV));
      out = { pos, minX, maxX, minY, maxY, ok, shift };
      const cx = (minX + maxX) / 2;
      if (!ok || Math.abs(cx) < 1e-5) break;
      // moving the camera right by s moves a point at depth z left by s / z
      lat += cx * d;
    }
    return out!;
  };
  const fits = (p: Probe) => {
    if (!p.ok) return false;
    const halfX = ((p.maxX - p.minX) / 2) * margin;
    const up = (p.maxY / tV - p.shift) * margin;
    const down = (p.shift - p.minY / tV) * margin;
    return halfX <= tH && up <= 1 && down <= 1;
  };
  let hi = 12;
  let guard = 0;
  while (!fits(probe(hi)) && guard++ < 60) hi *= 1.4;
  let lo = hi / 1.4;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (fits(probe(mid))) hi = mid;
    else lo = mid;
  }
  const best = probe(hi);
  const depth = Math.max(near, dot(sub(center, best.pos), f));
  const target: Vec3 = [best.pos[0] + f[0] * depth, eye, best.pos[2] + f[2] * depth];
  // how much of the picture the points span (width, height), 0..1
  const fill: [number, number] = [(best.maxX - best.minX) / 2 / tH, (best.maxY - best.minY) / 2 / tV];
  return { position: best.pos, target, shift: best.shift, fill };
}

/**
 * The three-quarter direction that fills the picture best: long runs in a wide picture
 * leave most of it to floor and ceiling, and turning the camera a little further along
 * the run fills it with cabinets instead. Tries small turns around `base` and keeps one
 * only when it fills clearly more, never turning toward the tall things (`away`) and
 * never standing more behind any wall run than the base direction does.
 */
export function bestAngle(
  base: [number, number],
  facings: Facing[],
  away: [number, number] | null | undefined,
  fit: (h: [number, number]) => { fill: [number, number] },
): [number, number] {
  const walls = facings.filter((f) => !f.island && f.length > 0);
  const area = (r: { fill: [number, number] }) => Math.min(1, r.fill[0]) * Math.min(1, r.fill[1]);
  const b = fit(base);
  // only when the picture has room to spare top and bottom (width-limited: long runs)
  if (!walls.length || b.fill[1] > 0.72) return base;
  const rot = (v: [number, number], a: number): [number, number] => [v[0] * Math.cos(a) - v[1] * Math.sin(a), v[0] * Math.sin(a) + v[1] * Math.cos(a)];
  const facingDot = (h: [number, number], n: [number, number]) => h[0] * n[0] + h[1] * n[1];
  const awayOf = (h: [number, number]) => (away ? facingDot(h, away) : 0);
  let best = base;
  let score = area(b);
  for (const d of [0.15, 0.3, 0.45, -0.15, -0.3, -0.45]) {
    const h = rot(base, d);
    if (walls.some((w) => facingDot(h, w.n) < Math.min(facingDot(base, w.n), 0.3) - 1e-6)) continue;
    if (away && awayOf(h) > awayOf(base) + 0.05) continue;
    const r = fit(h);
    const sc = area(r) * (1 - 0.18 * Math.abs(d));
    if (sc > score * 1.08) {
      score = sc;
      best = h;
    }
  }
  return best;
}

/** Lens for a picture taken from inside a galley or a U, degrees. */
const INSIDE_FOV = 54;
/** Never wider than this from side to side: past it, what stands near is pulled out of shape. */
const INSIDE_ACROSS = 80;
/** The deep part of the facing runs that has to be in that picture; what is nearer runs off its edge. */
const INSIDE_SHARE = { galley: 0.62, u: 0.5 };
/** Turns to try, strongest first (radians): each shows more of one side's doors. */
const INSIDE_TURNS = { galley: [0.5, 0.42, 0.34, 0.26, 0.18, 0.1, 0], u: [0.2, 0.12, 0] };

/**
 * Runs that face each other (a galley, a U) show only their end panels to a camera standing far
 * outside. This one stands in the open end, between the counters, and turns to one side, the way
 * such kitchens are photographed. null when no two runs face each other, or the aisle is too tight.
 */
export function insideView(runs: RunSpace[], base: [number, number], aspect: number, eye: number, away?: [number, number] | null): Framing | null {
  const walls = runs.filter((r) => !r.island);
  const d2 = (a: [number, number], b: [number, number]) => a[0] * b[0] + a[1] * b[1];
  const pair = walls.flatMap((a, i) => walls.slice(i + 1).map((b) => [a, b] as const)).find(([a, b]) => d2(a.n, b.n) < -0.99);
  if (!pair) return null;
  const across = pair[0].n;
  const deep = walls.find((r) => Math.abs(d2(r.n, across)) < 0.1);
  // out of the aisle, toward the camera
  const out: [number, number] = deep ? deep.n : d2(base, [-across[1], across[0]]) >= 0 ? [-across[1], across[0]] : [across[1], -across[0]];
  const span = (r: Box3Like, v: [number, number]): [number, number] => {
    const t = [r.min[0], r.max[0]].flatMap((x) => [r.min[2], r.max[2]].map((z) => d2([x, z], v)));
    return [Math.min(...t), Math.max(...t)];
  };
  // the aisle between the two fronts
  const lo = span(pair[0], across)[1];
  const hi = span(pair[1], across)[0];
  if (hi - lo < 30) return null;
  const start = Math.min(...walls.map((r) => span(r, out)[0]));
  const open = Math.max(...pair.map((r) => span(r, out)[1]));
  const cut = start + (open - start) * (deep ? INSIDE_SHARE.u : INSIDE_SHARE.galley);
  const points: Vec3[] = walls.flatMap((r) => {
    const [o0, o1] = span(r, out);
    const [a0, a1] = span(r, across);
    if (o0 > cut) return [];
    return [o0, Math.min(o1, cut)].flatMap((o) => [a0, a1].flatMap((a) => [r.min[1], r.max[1]].map((y): Vec3 => [out[0] * o + across[0] * a, y, out[1] * o + across[1] * a])));
  });
  const mid = (lo + hi) / 2;
  const center: Vec3 = [out[0] * cut + across[0] * mid, eye, out[1] * cut + across[1] * mid];
  const fov = Math.min(INSIDE_FOV, (2 * Math.atan(Math.tan((INSIDE_ACROSS * Math.PI) / 360) / aspect) * 180) / Math.PI);
  const side = away && Math.abs(d2(away, across)) > 0.05 ? -Math.sign(d2(away, across)) : 1;
  for (const turn of deep ? INSIDE_TURNS.u : INSIDE_TURNS.galley) {
    const h: [number, number] = [out[0] * Math.cos(turn) + across[0] * side * Math.sin(turn), out[1] * Math.cos(turn) + across[1] * side * Math.sin(turn)];
    const f = fitLevel(points, center, h, eye, fov, aspect, 1);
    const a = d2([f.position[0], f.position[2]], across);
    // in line with the aisle: further over, an end panel or the wall is in the way
    if (a < lo + 9 || a > hi - 9) continue;
    return { position: f.position, target: f.target, fov, up: [0, 1, 0], shift: f.shift };
  }
  return null;
}

/** How far the camera stands from a side wall, inches. */
const OFF_WALL = 14;

/**
 * The three-quarter direction `h`, turned until the camera stands between the side walls: the
 * same turn from the other side when that side is open and free, else a smaller turn.
 */
function betweenWalls(h: [number, number], opts: { facings: Facing[]; away?: [number, number] | null; sides?: { x0?: number; x1?: number } }, xOf: (h: [number, number]) => number): [number, number] {
  const { x0 = -Infinity, x1 = Infinity } = opts.sides ?? {};
  const inside = (d: [number, number]) => {
    const x = xOf(d);
    return x >= x0 + OFF_WALL && x <= x1 - OFF_WALL;
  };
  if (x0 === -Infinity && x1 === Infinity) return h;
  if (inside(h)) return h;
  const n = frontDirection(opts.facings);
  const walls = opts.facings.filter((f) => !f.island && f.length > 0);
  const k = 2 * (h[0] * n[0] + h[1] * n[1]);
  const other: [number, number] = [k * n[0] - h[0], k * n[1] - h[1]];
  const free = walls.every((w) => other[0] * w.n[0] + other[1] * w.n[1] > 0.3) && !(opts.away && other[0] * opts.away[0] + other[1] * opts.away[1] > 0.1);
  if (free && inside(other)) return other;
  const from = Math.atan2(h[1], h[0]);
  let turn = Math.atan2(n[1], n[0]) - from;
  if (turn > Math.PI) turn -= 2 * Math.PI;
  if (turn < -Math.PI) turn += 2 * Math.PI;
  for (let i = 1; i < 12; i++) {
    const a = from + (turn * i) / 12;
    const d: [number, number] = [Math.cos(a), Math.sin(a)];
    if (inside(d)) return d;
  }
  return n;
}

/**
 * Frame the content for a view (`points`, or the corners of `box`).
 * angle: three-quarter view from a level camera at eye height, lens shifted to center the content.
 * front: straight at the main run, level, at mid height, narrow lens (elevation feel).
 * top: straight down, page orientation (plan x right, plan y down the screen). The live
 * scene swaps in an orthographic camera (see orthoFit) once it arrives there.
 */
export function frameView(
  view: View,
  box: Box3Like,
  opts: {
    aspect: number;
    facings: Facing[];
    away?: [number, number] | null;
    eye?: number;
    margin?: number;
    points?: Vec3[];
    runs?: RunSpace[];
    /** Side walls of the room (world x): the three-quarter view is taken from between them. */
    sides?: { x0?: number; x1?: number };
    /** Take the three-quarter view from this side (from the room toward the camera) instead of looking for the best one. */
    heading?: [number, number];
    /** Tall things stand at both ends of a run. */
    flanked?: boolean;
  },
): Framing {
  const aspect = Math.max(0.2, opts.aspect || 1);
  // fit the real extremes (corners of each run) when given, else the box corners
  const pts = opts.points?.length ? opts.points : boxCorners(box);
  const center = boxCenter(box);
  const fov = VIEW_FOV[view];
  if (view === "top") {
    const up: Vec3 = [0, 0, -1];
    // a hair off vertical so a y-up lookAt stays well defined (screen up = -z, the top of the plan)
    const e = 0.002;
    const back: Vec3 = [0, Math.cos(e), Math.sin(e)];
    const fit = fitToPoints(pts, center, back, up, fov, aspect, opts.margin ?? 1.06);
    return { position: add(fit.target, scale(back, fit.distance)), target: fit.target, fov, up, shift: 0 };
  }
  if (view === "front") {
    const n = frontDirection(opts.facings);
    const ys = pts.map((p) => p[1]);
    const mid = (Math.min(...ys) + Math.max(...ys)) / 2;
    const fit = fitLevel(pts, center, n, mid, fov, aspect, opts.margin ?? 1.07);
    return { position: fit.position, target: fit.target, fov, up: [0, 1, 0], shift: fit.shift };
  }
  const top = Math.max(...pts.map((p) => p[1]));
  const eye = opts.eye ?? (top < 36 ? LOW_EYE_HEIGHT : EYE_HEIGHT);
  const margin = opts.margin ?? 1.08;
  const base = angleDirection(opts.facings, opts.away, opts.flanked);
  const inside = opts.runs && insideView(opts.runs, base, aspect, eye, opts.away);
  if (inside) return inside;
  const at = (d: [number, number]) => fitLevel(pts, center, d, eye, fov, aspect, margin);
  const fit = at(betweenWalls(opts.heading ?? (opts.flanked ? base : bestAngle(base, opts.facings, opts.away, at)), opts, (d) => at(d).position[0]));
  return { position: fit.position, target: fit.target, fov, up: [0, 1, 0], shift: fit.shift };
}

/**
 * Orthographic plan framing: the center (world x, z) and the half height of
 * the view (inches) that fit every point's footprint at `aspect`, with a margin.
 * Screen up is -z (the top of the plan).
 */
export function orthoFit(points: Vec3[], aspect: number, margin = 1.08): { cx: number; cz: number; halfH: number } {
  if (!points.length) return { cx: 0, cz: 0, halfH: 60 };
  const xs = points.map((p) => p[0]);
  const zs = points.map((p) => p[2]);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const z0 = Math.min(...zs);
  const z1 = Math.max(...zs);
  const a = Math.max(0.2, aspect || 1);
  const halfH = Math.max(12, ((z1 - z0) / 2) * margin, ((x1 - x0) / 2 / a) * margin);
  return { cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, halfH };
}

/** Window-local lens for a framing: the full-view fov and view offset that give `fov` and `shift` in a w x h picture. */
export function lensFor(fovDeg: number, shift: number, w: number, h: number): { fov: number; fullH: number; offsetY: number; aspect: number } {
  const s = Math.abs(shift) < 1e-4 ? 0 : shift;
  const k = 1 + Math.abs(s);
  const fullH = h * k;
  const fov = (2 * Math.atan(Math.tan(((fovDeg / 2) * Math.PI) / 180) * k) * 180) / Math.PI;
  return { fov, fullH, offsetY: s > 0 ? 0 : fullH - h, aspect: w / fullH };
}

/** Ease in-out cubic, 0..1. */
export function easeInOut(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}
