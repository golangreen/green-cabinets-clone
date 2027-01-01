// How the maker's photo is cut for the fronts, the way a shop cuts one panel: the grain runs on from
// front to front, and where the photo ends the jump lands on the joint between two fronts. Where one
// front is bigger than the photo, a second leaf joins softly along the grain. The photo is never
// folded back on itself: a fold draws two knots like a pair of eyes in the middle of a drawer.
//
// Words: "along" runs with the grain (the photo's height), "across" from grain line to grain line.
import type { Grain, Rect } from "../types";
import type { Axis } from "@/lib/plans/render3d/geom";

export interface GrainPlan {
  /** Inches one photo covers: across, along. */
  size: [number, number];
  /** Width of a join across and along, and how far leaves slide along. In photo sizes, for the shader. */
  leaf: [number, number, number];
  /** Where a front starts on the panel, added to its own inches. */
  front(r: Rect): [number, number];
  /** The same for any other board, from corner a to corner b. n: a different piece of wood. */
  part(a: readonly number[], b: readonly number[], along: Axis, n?: number): [number, number];
}

type Span = [from: number, to: number];
const AXES: Axis[] = ["x", "y", "z"];
/** Leaf numbers jump by this much from one window of fronts to the next. Even windows lie as the photo, odd ones turned half around. */
export const BANK = 32;

/** Put spans next to each other in one piece while they fit. A new piece starts on a joint, never inside a span. */
export function pack(spans: Span[], room: number): Span[] {
  const out: Span[] = [];
  for (const [a, b] of spans.slice().sort((p, q) => p[0] - q[0] || q[1] - p[1])) {
    const last = out[out.length - 1];
    if (last && (b <= last[1] + 1e-6 || b - last[0] <= room + 1e-6)) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/** How much longer than it is a photo may be drawn along the grain. Small chips need more to cover a whole drawer. */
const longest = (along: number, wood: boolean) => (!wood ? 1 : along > 40 ? 1.5 : along > 20 ? 2.5 : 4.3);

export function planGrain(fronts: Rect[], photo: readonly [number, number], wood: boolean, grain: Grain): GrainPlan {
  const [U, H] = photo;
  const ju = wood ? Math.min(0.8, U * 0.05) : 3;
  const jv = wood ? 1.6 : 3;
  const isAcross = grain === "across";
  const al = (r: Rect): Span => (isAcross ? [r.x0, r.x1] : [r.y0, r.y1]);
  const ac = (r: Rect): Span => (isAcross ? [r.y0, r.y1] : [r.x0, r.x1]);
  const most = H * longest(H, wood);
  const windows = pack(fronts.map(al), most - jv);
  // a door longer than the photo never takes the drawers beside it into its join
  for (const [a, b] of windows.slice()) if (b - a > most - jv + 1e-6) windows.push(...pack(fronts.map(al).filter(([p, q]) => p >= a - 1e-6 && q <= b + 1e-6 && q - p <= most - jv), most - jv));
  const run = Math.max(0, ...windows.map(([a, b]) => b - a));
  // leaves of wood, and how far into its first leaf each piece starts
  const leaves: Span[] = [];
  const into: number[] = [];
  const whole = U - 2 * ju + 1e-6;
  for (const g of pack(fronts.map(ac), whole)) {
    const [a, b] = g;
    if (b - a <= whole) {
      leaves.push(g);
      into.push((whole - (b - a)) / 2);
      continue;
    }
    // a door taller than one leaf shares its piece with the drawers beside it: put the join where it
    // cuts the fewest fronts that could have been whole
    const near = fronts.map(ac).filter(([p, q]) => p >= a - 1e-6 && q <= b + 1e-6);
    const small = near.filter(([p, q]) => q - p <= whole);
    let best = { cost: Infinity, at: 0 };
    for (let at = 0; at < U - ju; at += 0.125) {
      let cost = at * 1e-4;
      for (let x = a - ju - at + U - ju; x < b; x += U - ju) for (const [p, q] of small) cost += Math.max(0, Math.min(q, x + ju) - Math.max(p, x));
      if (cost < best.cost - 1e-9) best = { cost, at };
    }
    leaves.push(g);
    into.push(best.at);
    // no such place (small chips): the drawers get leaves of their own
    if (best.cost > ju / 2)
      for (const k of pack(small, whole)) {
        leaves.push(k);
        into.push((whole - (k[1] - k[0])) / 2);
      }
  }
  const count = leaves.map(([a, b], i) => Math.max(1, Math.ceil((b - a + into[i] + ju - 1e-6) / (U - ju))));
  const wide = count.reduce((n, k) => n + k, 0);
  // more leaves than one: some length to spare, so each can show another stretch of the board
  const V = Math.min(most, Math.max(H, run * (wide > 2 ? 1.55 : wide > 1 ? 1.2 : 1) + jv));
  const slide = Math.max(0, V - jv - run);
  const first: number[] = [];
  let n = 0;
  for (const k of count) {
    first.push(n);
    n += k;
  }
  /** The shortest piece this span lies in. */
  const at = (list: Span[], [a, b]: Span) => list.reduce((best, [p, q], i) => (a >= p - 1e-6 && b <= q + 1e-6 && (best < 0 || q - p < list[best][1] - list[best][0]) ? i : best), -1);
  return {
    size: [U, V],
    leaf: [ju / U, jv / V, slide / V],
    front(r) {
      const w = Math.max(0, at(windows, al(r)));
      const l = Math.max(0, at(leaves, ac(r)));
      const across = (w * BANK + (first[l] ?? 0)) * (U - ju) + ju + (into[l] ?? 0) - (leaves[l]?.[0] ?? 0);
      const along = -(windows[w]?.[0] ?? 0);
      return [across, along];
    },
    part(a, b, along, k = 1) {
      const d = AXES.map((_, i) => b[i] - a[i]);
      const g = AXES.indexOf(along);
      const rest = [0, 1, 2].filter((i) => i !== g);
      const p = d[rest[0]] >= d[rest[1]] ? rest[0] : rest[1];
      const spare = Math.max(0, U - 2 * ju - d[p]) * ((k * 0.618) % 1);
      const over = Math.max(0, V - jv - slide - d[g]) * ((k * 0.382) % 1);
      return [((k % 4) * BANK + (k % 3)) * (U - ju) + ju + spare - a[p], over - a[g]];
    },
  };
}

/** Where a point of the panel lands on the photo. The same arithmetic as the shader below, for the tests. */
export function photoAt(u: number, v: number, leaf: GrainPlan["leaf"]) {
  const pu = 1 - leaf[0];
  const pv = 1 - leaf[1];
  const i = Math.floor(u / pu);
  const k = Math.floor(i / BANK);
  const r = i - BANK * k;
  const y = v + ((r * 0.618034 + k * 0.37) % 1) * leaf[2];
  const j = Math.floor(y / pv);
  const flip: [number, number] = [k % 2 ? -1 : 1, (k + r) % 2 ? -1 : 1];
  const f = u - i * pu;
  const g = y - j * pv;
  return { leaf: i, cell: j, joinAcross: f < leaf[0], joinAlong: j > 0 && g < leaf[1], flip, x: (f - 0.5) * flip[0] + 0.5, y: (g - 0.5) * flip[1] + 0.5 };
}

/** Reads the color, the relief and the gloss of a photo cut into leaves. */
export const GRAIN_HEAD = /* glsl */ `
uniform vec3 leaf;
uniform sampler2D evenMap;
uniform vec3 tone;
uniform vec3 sheenCut;
uniform float sharp;
uniform float depth;
vec2 cA, cB, cC, fA, fB, gX, gY;
float wB, wC;
void cutLeaf(float i, float f, float y, out vec2 c, out vec2 flip, out vec2 c2, out float over) {
  float k = floor(i / ${BANK}.0);
  float r = i - ${BANK}.0 * k;
  float pv = 1.0 - leaf.y;
  y += fract(r * 0.618034 + k * 0.37) * leaf.z;
  float j = floor(y / pv);
  float g = y - j * pv;
  over = j > 0.5 && g < leaf.y ? 1.0 - smoothstep(0.0, leaf.y, g) : 0.0;
  flip = 1.0 - 2.0 * vec2(mod(k, 2.0), mod(k + r, 2.0));
  c = (vec2(f, g) - 0.5) * flip + 0.5;
  c2 = (vec2(f, g + pv) - 0.5) * flip + 0.5;
}
void cutWood(vec2 p) {
  float pu = 1.0 - leaf.x;
  float i = floor(p.x / pu);
  float f = p.x - i * pu;
  vec2 unused;
  float none;
  cutLeaf(i, f, p.y, cA, fA, cC, wC);
  cB = cA; fB = fA; wB = 0.0;
  if (f < leaf.x) {
    wB = 1.0 - smoothstep(0.0, leaf.x, f);
    cutLeaf(i - 1.0, f + pu, p.y, cB, fB, unused, none);
  }
  gX = dFdx(p) * sharp;
  gY = dFdy(p) * sharp;
}
// two pictures laid over each other lose half their contrast: give it back around the average
vec3 joinTone(vec3 a, vec3 b, float w, vec3 mid) {
  return max(mid + ((a - mid) * (1.0 - w) + (b - mid) * w) / sqrt((1.0 - w) * (1.0 - w) + w * w), vec3(0.0));
}
vec3 woodTone(sampler2D t) {
  vec3 a = textureGrad(t, cA, gX * fA, gY * fA).rgb * texture2D(evenMap, cA).rgb;
  if (wB > 0.0) a = joinTone(a, textureGrad(t, cB, gX * fB, gY * fB).rgb * texture2D(evenMap, cB).rgb, wB, tone);
  if (wC > 0.0) a = joinTone(a, textureGrad(t, cC, gX * fA, gY * fA).rgb * texture2D(evenMap, cC).rgb, wC, tone);
  a = max(tone + (a - tone) * depth, a * 0.3);
  return max(a - sheenCut, a * 0.3);
}
vec3 woodRelief(sampler2D t) {
  vec3 a = (textureGrad(t, cA, gX * fA, gY * fA).xyz * 2.0 - 1.0) * vec3(fA, 1.0);
  if (wB > 0.0) a = mix(a, (textureGrad(t, cB, gX * fB, gY * fB).xyz * 2.0 - 1.0) * vec3(fB, 1.0), wB);
  if (wC > 0.0) a = mix(a, (textureGrad(t, cC, gX * fA, gY * fA).xyz * 2.0 - 1.0) * vec3(fA, 1.0), wC);
  return a;
}
float woodGloss(sampler2D t) {
  float a = textureGrad(t, cA, gX * fA, gY * fA).g;
  if (wB > 0.0) a = mix(a, textureGrad(t, cB, gX * fB, gY * fB).g, wB);
  if (wC > 0.0) a = mix(a, textureGrad(t, cC, gX * fA, gY * fA).g, wC);
  return a;
}
`;

/** Put the reader in place of the three plain photo lookups. Throws in the tests if three.js renames them. */
export function grainShader(frag: string, chunks: Record<"map_fragment" | "roughnessmap_fragment" | "normal_fragment_maps", string>): string {
  const swap = (s: string, a: string, b: string) => {
    if (!s.includes(a)) throw new Error(`shader changed: ${a}`);
    return s.replace(a, b);
  };
  let f = frag;
  f = swap(f, "#include <map_fragment>", swap(chunks.map_fragment, "vec4 sampledDiffuseColor = texture2D( map, vMapUv );", "cutWood( vMapUv );\n\tvec4 sampledDiffuseColor = vec4( woodTone( map ), 1.0 );"));
  f = swap(f, "#include <roughnessmap_fragment>", swap(chunks.roughnessmap_fragment, "texture2D( roughnessMap, vRoughnessMapUv )", "vec4( woodGloss( roughnessMap ) )"));
  f = swap(f, "#include <normal_fragment_maps>", swap(chunks.normal_fragment_maps, "vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;", "vec3 mapN = woodRelief( normalMap );"));
  // the helpers use the samplers, so they go right before main()
  return swap(f, "void main() {", `#ifdef USE_MAP\n${GRAIN_HEAD}\n#endif\nvoid main() {`);
}
