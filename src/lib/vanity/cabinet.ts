// The mirror cabinet (medicine cabinet): where its doors, shelves and panels go.
// x from its center, y from its own bottom edge, inches.
import type { CabinetDesign, Rect, ShelfBay } from "./types";

export interface CabinetLayout {
  W: number;
  H: number;
  x0: number;
  x1: number;
  /** How far the face stands out from the finished wall. */
  proud: number;
  led: boolean;
  doors: Rect[];
  bays: ShelfBay[];
  /** Uprights and rails between doors and bays. */
  panels: Rect[];
}

const T = 0.75;

export function layoutCabinet(c: CabinetDesign): CabinetLayout {
  const { width: W, height: H } = c;
  const proud = c.mount === "recessed" ? 1.25 : c.depth;
  const out: CabinetLayout = { W, H, x0: -W / 2, x1: W / 2, proud, led: c.style === "led", doors: [], bays: [], panels: [] };
  if (c.style === "led") {
    doorsIn(out, { x0: -W / 2, x1: W / 2, y0: 0, y1: H });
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

/** Mirrored doors no wider than 22 in, 1/8 in apart. */
function doorsIn(out: CabinetLayout, r: Rect) {
  const g = 0.125;
  const w = r.x1 - r.x0;
  const n = Math.max(1, Math.ceil(w / 22));
  const dw = (w - g * (n - 1)) / n;
  for (let i = 0; i < n; i++) out.doors.push({ x0: r.x0 + i * (dw + g), x1: r.x0 + i * (dw + g) + dw, y0: r.y0, y1: r.y1 });
}
