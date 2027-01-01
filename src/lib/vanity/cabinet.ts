// The mirror cabinet (medicine cabinet): where its doors, shelves and panels go.
// x from its center, y from its own bottom edge, inches.
import type { CabinetDesign, Rect, ShelfBay } from "./types";

export interface MirrorDoor extends Rect {
  hinge: "left" | "right";
}

export interface CabinetLayout {
  W: number;
  H: number;
  x0: number;
  x1: number;
  /** How far the face stands out from the finished wall. */
  proud: number;
  led: boolean;
  /** Mirror doors. The lighted mirror has one piece of glass here, and nothing opens. */
  doors: MirrorDoor[];
  /** The space behind the doors, between ends and uprights. */
  rooms: Rect[];
  bays: ShelfBay[];
  /** Uprights and rails between doors and bays. */
  panels: Rect[];
}

const T = 0.75;
/** Around every mirror door, so it can open. */
export const DOOR_GAP = 0.125;
const DOOR_MAX = 22;
/** 1/4 mirror, 3/4 panel behind it, and 3/4 of room on the wall for the light strip and the wires. */
export const LED_THICK = 1.75;

/** The lighted mirror is a flat mirror: no doors, no shelves, no storage. */
export const isFlatMirror = (c: Pick<CabinetDesign, "style">) => c.style === "led";
/** What to call it, for the customer: "Mirror cabinet" or "Lighted mirror, no storage". */
export const mirrorName = (c: Pick<CabinetDesign, "style">) => (isFlatMirror(c) ? "Lighted mirror, no storage" : "Mirror cabinet");

export function layoutCabinet(c: CabinetDesign): CabinetLayout {
  const { width: W, height: H } = c;
  // a stud wall takes about 4 in, a deeper cabinet stands out more
  const proud = isFlatMirror(c) ? LED_THICK : c.mount === "recessed" ? Math.max(1.25, c.depth - 4) : c.depth;
  const out: CabinetLayout = { W, H, x0: -W / 2, x1: W / 2, proud, led: isFlatMirror(c), doors: [], rooms: [], bays: [], panels: [] };
  if (out.led) {
    out.doors.push({ x0: -W / 2, x1: W / 2, y0: 0, y1: H, hinge: "left" });
    return out;
  }
  const inner: Rect = { x0: -W / 2 + T, x1: W / 2 - T, y0: T, y1: H - T };
  let doorsY0 = inner.y0;
  if (c.openBase) {
    const h = Math.min(6, H * 0.25);
    out.bays.push({ x0: inner.x0, x1: inner.x1, y0: inner.y0, y1: inner.y0 + h, shelves: [] });
    out.panels.push({ x0: inner.x0, x1: inner.x1, y0: inner.y0 + h, y1: inner.y0 + h + T });
    doorsY0 = inner.y0 + h + T;
  }
  const spans: Array<[number, number]> = [];
  if (c.style === "framed-shelf") {
    const w = c.shelfWidth;
    const bay = (x0: number, x1: number) => {
      const n = Math.max(1, Math.round((inner.y1 - doorsY0) / 9) - 1);
      out.bays.push({ x0, x1, y0: doorsY0, y1: inner.y1, shelves: Array.from({ length: n }, (_, i) => doorsY0 + ((inner.y1 - doorsY0) * (i + 1)) / (n + 1)) });
    };
    const post = (x0: number) => out.panels.push({ x0, x1: x0 + T, y0: doorsY0, y1: inner.y1 });
    let [a, b] = [inner.x0, inner.x1];
    if (c.shelf === "left" || c.shelf === "both") {
      bay(a, a + w);
      post(a + w);
      a += w + T;
    }
    if (c.shelf === "right" || c.shelf === "both") {
      bay(b - w, b);
      post(b - w - T);
      b -= w + T;
    }
    if (c.shelf === "middle") {
      bay(-w / 2, w / 2);
      post(-w / 2 - T);
      post(w / 2);
      spans.push([a, -w / 2 - T], [w / 2 + T, b]);
    } else spans.push([a, b]);
  } else spans.push([inner.x0, inner.x1]);
  for (const [x0, x1] of spans) doorsIn(out, { x0, x1, y0: doorsY0, y1: inner.y1 });
  return out;
}

/** Mirror doors no wider than 22 in, 1/8 in of air around each. Two share a space and hang on its two sides. Three get an upright on each side of the middle one. */
function doorsIn(out: CabinetLayout, r: Rect) {
  const g = DOOR_GAP;
  const w = r.x1 - r.x0;
  const n = Math.max(1, Math.ceil((w - g) / (DOOR_MAX + g) - 1e-9));
  if (n < 3) {
    const dw = (w - g * (n + 1)) / n;
    out.rooms.push(r);
    for (let i = 0; i < n; i++) {
      const x0 = r.x0 + g + i * (dw + g);
      // one door alone hangs on the end of the cabinet, not on the open shelf
      const right = n === 2 ? i === 1 : r.x0 > out.x0 + T + 0.01 && r.x1 > out.x1 - T - 0.01;
      out.doors.push({ x0, x1: x0 + dw, y0: r.y0 + g, y1: r.y1 - g, hinge: right ? "right" : "left" });
    }
    return;
  }
  const room = (w - T * (n - 1)) / n;
  for (let i = 0; i < n; i++) {
    const x0 = r.x0 + i * (room + T);
    out.rooms.push({ x0, x1: x0 + room, y0: r.y0, y1: r.y1 });
    if (i) out.panels.push({ x0: x0 - T, x1: x0, y0: r.y0, y1: r.y1 });
    out.doors.push({ x0: x0 + g, x1: x0 + room - g, y0: r.y0 + g, y1: r.y1 - g, hinge: i === n - 1 ? "right" : "left" });
  }
}
