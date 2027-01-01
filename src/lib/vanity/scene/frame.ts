// Where the camera stands. Plain arithmetic, so a test can check it: the vanity is as big as the
// picture allows, whole, and out of the way of the buttons that lie over the picture.
// The picture is moved sideways and up or down like a photographer's shift lens: the camera keeps
// looking at the middle of the vanity, so turning it always turns it in place.

export type P3 = readonly [number, number, number];

/** A button over the picture, in css pixels from its top left corner. */
export interface Cover {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface Shot {
  /** Camera to target, inches. */
  dist: number;
  target: P3;
  dir: P3;
  /** How far the picture is moved right and down, in parts of its width and height. */
  lens: [number, number];
}

export interface ShotAsk {
  W: number;
  H: number;
  fov: number;
  az: number;
  el: number;
  /** The vanity itself, with its top: always whole in the picture. */
  body: { min: P3; max: P3 };
  /** What hangs over it. `least`: the height that must still show; above it the picture may end. */
  over: { half: number; top: number; least: number; out: number } | null;
  /** Part of the width the vanity should fill at least; if the whole mirror makes it smaller, the mirror runs off the top. */
  fill: number;
  /** Then it fills this much. */
  close: number;
  /** Clear floor under the vanity, in parts of the picture's height. */
  floor?: number;
  covers?: { keepOff: Cover[]; better: Cover[] };
}

const dot = (a: P3, b: P3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function view(o: ShotAsk) {
  const dir: P3 = [Math.sin(o.az) * Math.cos(o.el), Math.sin(o.el), Math.cos(o.az) * Math.cos(o.el)];
  const l = Math.hypot(dir[0], dir[2]);
  const right: P3 = [dir[2] / l, 0, -dir[0] / l];
  const up: P3 = [dir[1] * right[2] - dir[2] * right[1], dir[2] * right[0] - dir[0] * right[2], dir[0] * right[1] - dir[1] * right[0]];
  const tan = Math.tan((o.fov * Math.PI) / 360);
  /** Pixels from the middle of an unmoved picture: right, down. */
  const px = (p: P3, c: P3, dist: number): [number, number] => {
    const v: P3 = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
    const k = o.H / 2 / (tan * Math.max(0.5, dist - dot(v, dir)));
    return [dot(v, right) * k, -dot(v, up) * k];
  };
  return { dir, px };
}

const corners = (a: P3, b: P3): P3[] => [a[0], b[0]].flatMap((x) => [a[1], b[1]].flatMap((y) => [a[2], b[2]].map((z): P3 => [x, y, z])));

/** Outline around points, counterclockwise. */
function hull(pts: Array<[number, number]>): Array<[number, number]> {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: Array<[number, number]>) => {
    const out: Array<[number, number]> = [];
    for (const q of list) {
      while (out.length > 1 && turn(out[out.length - 2], out[out.length - 1], q) <= 0) out.pop();
      out.push(q);
    }
    return out.slice(0, -1);
  };
  return [...half(p), ...half(p.reverse())];
}

/** How much of a button lies on the outline: 0 none, 1 all. */
function covered(c: Cover, shape: Array<[number, number]>, sx: number, sy: number): number {
  let n = 0;
  for (let i = 0; i < 7; i++)
    for (let j = 0; j < 5; j++) {
      const x = c.x0 + ((c.x1 - c.x0) * i) / 6 - sx;
      const y = c.y0 + ((c.y1 - c.y0) * j) / 4 - sy;
      let inside = true;
      for (let k = 0; k < shape.length && inside; k++) {
        const [a, b] = [shape[k], shape[(k + 1) % shape.length]];
        inside = (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) >= 0;
      }
      if (inside) n++;
    }
  return n / 35;
}

export function frameShot(o: ShotAsk): Shot {
  const { dir, px } = view(o);
  const { W, H, body, over } = o;
  const top = over ? over.top : body.max[1];
  const c: P3 = [(body.min[0] + body.max[0]) / 2, (body.min[1] + (over ? Math.min(top, over.least + 8) : body.max[1])) / 2, (body.min[2] + body.max[2]) / 2];
  const box = corners(body.min, body.max);
  const m = Math.max(6, Math.min(W, H) * 0.03);
  const ground = Math.max(m, H * (o.floor ?? 0.04));

  /** Where everything is at this distance, and how far the picture may move. whole: with the mirror's top. */
  const look = (dist: number, whole: boolean) => {
    const pts = box.map((p) => px(p, c, dist));
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    let [x0, x1, y0] = [Math.min(...xs), Math.max(...xs), Math.min(...ys)];
    const y1 = Math.max(...ys);
    const width = x1 - x0;
    if (over) {
      const y = whole ? over.top : over.least;
      for (const x of [-over.half, over.half])
        for (const z of [0, over.out]) {
          const p = px([c[0] + x, y, z], c, dist);
          y0 = Math.min(y0, p[1]);
          if (whole) [x0, x1] = [Math.min(x0, p[0]), Math.max(x1, p[0])];
        }
    }
    const mt = whole || !over ? m : 0;
    return { pts, width, x0, x1, y0, y1, left: m - W / 2 - x0, right: W / 2 - m - x1, high: mt - H / 2 - y0, low: H / 2 - ground - y1 };
  };
  const fits = (dist: number, whole: boolean) => {
    const l = look(dist, whole);
    return l.left <= l.right && l.high <= l.low;
  };
  const nearest = (ok: (dist: number) => boolean) => {
    let [a, b] = [12, 1200];
    for (let i = 0; i < 26; i++) {
      const d = (a + b) / 2;
      if (ok(d)) b = d;
      else a = d;
    }
    return b;
  };

  const far = nearest((d) => fits(d, true));
  let whole = true;
  let dist = far;
  if (over && over.least < over.top && look(far, true).width / W < o.fill) {
    dist = Math.max(nearest((d) => fits(d, false)), nearest((d) => look(d, false).width / W <= o.close));
    // less than a sliver would be cut off: then show it whole
    if (dist >= far * 0.955) dist = far;
    else whole = false;
  }

  /** The best place for the picture at this distance, and how bad the buttons lie. */
  const settle = (d: number) => {
    const l = look(d, whole);
    const shape = hull(l.pts);
    const clamp = (v: number, a: number, b: number) => Math.min(Math.max(a, b), Math.max(Math.min(a, b), v));
    const wantX = clamp(-(l.x0 + l.x1) / 2, l.left, l.right);
    // the whole scene in the middle; a cut mirror: as much of it as there is room for
    const wantY = whole ? clamp(-(l.y0 + l.y1) / 2 - H * 0.005, l.high, l.low) : clamp(l.low, l.high, l.low);
    let best = { cost: Infinity, x: wantX, y: wantY };
    const nx = o.covers ? 9 : 0;
    const ny = o.covers ? 9 : 0;
    for (let i = -1; i <= nx; i++)
      for (let j = -1; j <= ny; j++) {
        const x = i < 0 ? wantX : l.left + ((l.right - l.left) * i) / nx;
        const y = j < 0 ? wantY : l.high + ((l.low - l.high) * j) / ny;
        const off = o.covers ? o.covers.keepOff.reduce((n, q) => n + covered(q, shape, W / 2 + x, H / 2 + y), 0) : 0;
        const also = o.covers ? o.covers.better.reduce((n, q) => n + covered(q, shape, W / 2 + x, H / 2 + y), 0) : 0;
        const cost = off * 40 + also * 8 + (Math.abs(x - wantX) / W) * 4.5 + (Math.abs(y - wantY) / H) * 2;
        if (cost < best.cost - 1e-9) best = { cost, x, y };
      }
    return best;
  };
  // a step back, when that takes the vanity out from under a button or nearer to the middle
  let s = settle(dist);
  let step = 0;
  for (let i = 1; i <= 8 && s.cost > 0.01; i++) {
    const next = settle(dist * (1 + i * 0.035));
    next.cost += i * 0.04;
    if (next.cost < s.cost - 1e-9) [s, step] = [next, i];
  }
  dist *= 1 + step * 0.035;
  return { dist, target: c, dir, lens: [s.x / W, s.y / H] };
}

/** The same picture, for the tests: where a point of the room ends up, in css pixels. */
export function onPicture(o: ShotAsk, s: Shot, p: P3): [number, number] {
  const [x, y] = view(o).px(p, s.target, s.dist);
  return [o.W / 2 + x + s.lens[0] * o.W, o.H / 2 + y + s.lens[1] * o.H];
}

export const FOV = 27;
/** Where the camera stands for each view: turned to the left, and up (radians). */
export const DIRS: Record<"angle" | "front" | "close", [number, number]> = { angle: [-0.46, 0.1], front: [0, 0.07], close: [-0.62, 0.3] };

/** The page's own buttons over the picture (Stage.tsx), so the vanity can stay out from under them. */
export function buttonsOver(W: number, H: number): { keepOff: Cover[]; better: Cover[] } {
  const wide = W >= 700;
  const [side, e] = wide ? [24, 24] : [16, 12];
  const at = (x0: number, y0: number, w: number, h: number): Cover => ({ x0: x0 - 5, y0: y0 - 5, x1: x0 + w + 5, y1: y0 + h + 5 });
  // an open iPhone Duo: the photo is on the right too, under "Bigger"
  const right = (W >= 440 && W < 560 && H > W) || (W >= 600 && W < 700);
  const [tw, th] = wide ? [128, 126] : [72, 78];
  // the lowest pictures have a short button: "Open"
  const open = H < 200 ? 70 : 126;
  return {
    keepOff: [at(W - side - open, H - e - 44, open, 44)],
    better: [right ? at(W - side - tw, e + 52, tw, th) : at(side, e, tw, th), at(W - side - 78, e, 78, 44)],
  };
}

/** Full screen on the page: the row of buttons at the bottom keeps this much for itself, in css pixels. */
export const BIG_FOOT = 68;

/** The whole vanity, in the page or for a picture to send (no buttons over that one). */
export function sceneAsk(o: { W: number; H: number; az: number; el: number; body: ShotAsk["body"]; over: ShotAsk["over"]; picture: boolean; tight: boolean; /** Full screen. pull: how far the open drawers stand out, inches. */ big?: { pull: number } }): ShotAsk {
  const { W, H, picture } = o;
  const { min, max } = o.body;
  const body = o.big ? { min, max: [max[0], max[1], max[2] + o.big.pull] as const } : o.body;
  // a short picture (a phone) shows the cabinet big and lets the mirror run off the top
  const short = picture ? o.tight : H < 440 || (H < 560 && W / H > 1.4);
  // a very low one (a folded phone) has room for the faucet, not for the branches in the vase
  const over = o.over && !picture && H < 300 && o.over.least < o.over.top ? { ...o.over, least: Math.min(o.over.least, o.body.max[1] + 9) } : o.over;
  return { W, H, fov: FOV, az: o.az, el: o.el, body, over, fill: short ? 0.78 : 0.4, close: short ? (picture ? 0.6 : 0.8) : 0.47, floor: picture ? 0.07 : o.big ? BIG_FOOT / H : 0.045, covers: picture ? undefined : buttonsOver(W, H) };
}
