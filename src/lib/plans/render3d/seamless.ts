// Price my plans 3D: a close-up photo made to repeat with no line between its copies.
// The opposite edges overlap, and the join runs where the two differ least: for agate slices
// that is along the dark gaps between the stones, so no slice is cut and nothing is mirrored.

interface Pixels {
  px: Uint8ClampedArray;
  w: number;
  h: number;
}

/** Cheapest path down a `rows` x `cols` cost table, one column of sideways step a row, starting and ending at the same column. */
function cheapestPath(cost: Float32Array, rows: number, cols: number): Int32Array {
  const run = (from: number): Int32Array => {
    const sum = new Float32Array(cost);
    if (from >= 0) for (let c = 0; c < cols; c++) if (c !== from) sum[c] = 1e12;
    for (let r = 1; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const up = (r - 1) * cols;
        sum[r * cols + c] += Math.min(sum[up + c], c ? sum[up + c - 1] : Infinity, c < cols - 1 ? sum[up + c + 1] : Infinity);
      }
    const path = new Int32Array(rows);
    const last = (rows - 1) * cols;
    let at = from;
    if (at < 0) {
      at = 0;
      for (let c = 1; c < cols; c++) if (sum[last + c] < sum[last + at]) at = c;
    }
    path[rows - 1] = at;
    for (let r = rows - 2; r >= 0; r--) {
      let best = at;
      for (const c of [at - 1, at + 1]) if (c >= 0 && c < cols && sum[r * cols + c] < sum[r * cols + best]) best = c;
      path[r] = at = best;
    }
    return path;
  };
  // the join itself has to meet where two copies meet
  return run(run(-1)[rows - 1]);
}

/** Joins the left and right edges over `ov` pixels. */
function joinSides({ px, w, h }: Pixels, ov: number): Pixels {
  const W = w - ov;
  const cost = new Float32Array(h * ov);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < ov; x++) {
      const a = (y * w + x) * 4;
      const b = a + W * 4;
      cost[y * ov + x] = (px[a] - px[b]) ** 2 + (px[a + 1] - px[b + 1]) ** 2 + (px[a + 2] - px[b + 2]) ** 2 + (x < 2 || x > ov - 3 ? 1e6 : 0);
    }
  const cut = cheapestPath(cost, h, ov);
  const out = new Uint8ClampedArray(W * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < W; x++) {
      const a = (y * w + x) * 4;
      // left of the join the photo carries on past its right edge; two pixels of blend soften the join
      const k = x >= ov ? 1 : Math.min(1, Math.max(0, (x - cut[y] + 1.5) / 3));
      for (let c = 0; c < 4; c++) out[(y * W + x) * 4 + c] = k === 1 ? px[a + c] : px[a + c] * k + px[a + W * 4 + c] * (1 - k);
    }
  return { px: out, w: W, h };
}

const turned = ({ px, w, h }: Pixels): Pixels => {
  const out = new Uint32Array(w * h);
  const src = new Uint32Array(px.buffer, px.byteOffset, w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[x * h + y] = src[y * w + x];
  return { px: new Uint8ClampedArray(out.buffer), w: h, h: w };
};

/** A photo whose copies meet with no line; it comes out `ov` pixels smaller each way. */
export function seamless(px: Uint8ClampedArray, w: number, h: number, ov: number): Pixels {
  return turned(joinSides(turned(joinSides({ px, w, h }, ov)), ov));
}
