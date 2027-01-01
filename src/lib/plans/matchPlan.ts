// "Match my plan": moving, changing, adding and taking out the pieces of a drawn kitchen
// (KitchenSpec.drawn, see _shared/plans/drawn.ts). Every change keeps each wall full: the plain
// cabinets beside it grow or shrink, so nobody has to add up inches. Pure, no screens in here.
import type { DrawnFloor, DrawnFloorKind, DrawnKitchen, KitchenSpec } from "@plans/types.ts";
import { DRAWN_FLOOR, DRAWN_ISLAND, DRAWN_PENINSULA, joints, withDrawn } from "@plans/drawn.ts";

/** Index in KitchenSpec.walls, DRAWN_ISLAND or DRAWN_PENINSULA. */
export type Place = number;
export interface Spot {
  at: Place;
  i: number;
}
export interface Change {
  kitchen: KitchenSpec;
  /** Where the piece is now (or the one next to it, when it is gone). */
  spot: Spot;
}

const near = (v: number) => Math.round(v * 100) / 100;
const sum = (list: DrawnFloor[]) => near(list.reduce((s, p) => s + p.width, 0));
/** Cabinets with nothing special in them: they take up the slack. */
const plain = (p: DrawnFloor) => p.kind === "base" || p.kind === "drawers";
/** Base cabinets that take each other's place. */
const boxed = (kind: DrawnFloorKind) => kind === "base" || kind === "drawers" || kind === "sink";
const slack = (p: DrawnFloor) => p.kind === "filler" || p.kind === "open";
/** Too small to tap or to mean anything by itself. */
export const isSmall = (p: DrawnFloor) => p.kind === "filler";
const MIN = 9;
const MAX = 36;

export const listOf = (d: DrawnKitchen, at: Place): DrawnFloor[] => (at === DRAWN_ISLAND ? (d.island ?? []) : at === DRAWN_PENINSULA ? (d.peninsula ?? []) : (d.walls[at]?.floor ?? []));
export const lengthAt = (k: KitchenSpec, at: Place): number => (at === DRAWN_ISLAND ? (k.island?.length ?? 0) : at === DRAWN_PENINSULA ? (k.peninsula?.length ?? 0) : (k.walls[at] ?? 0));
/** The inches the cabinets of a place add up to: a wall is its whole length, an island a little less than its top. */
const roomAt = (k: KitchenSpec, at: Place): number => (at < 0 ? sum(listOf(k.drawn!, at)) || lengthAt(k, at) : lengthAt(k, at));

/** Every place with pieces: the walls in order, then the island and the peninsula. */
export function places(k: KitchenSpec): Place[] {
  const d = k.drawn;
  if (!d) return [];
  return [...d.walls.map((_, i) => i), ...(k.island && d.island ? [DRAWN_ISLAND] : []), ...(k.peninsula && d.peninsula ? [DRAWN_PENINSULA] : [])];
}

/** Put the list back in the kitchen. The sink, stove and fridge answers follow, and the old cabinet codes go: they no longer say what stands here. */
function withLists(k: KitchenSpec, lists: Array<[Place, DrawnFloor[]]>): KitchenSpec {
  const d = k.drawn!;
  const drawn: DrawnKitchen = { ...d, walls: d.walls.map((w) => ({ ...w })) };
  for (const [at, list] of lists) {
    if (at === DRAWN_ISLAND) drawn.island = list;
    else if (at === DRAWN_PENINSULA) drawn.peninsula = list;
    else {
      // wall cabinets listed by the plan stood over the old order: from now on they follow the base cabinets
      const upper = drawn.walls[at].upper;
      drawn.walls[at] = upper?.length ? { floor: list } : { ...drawn.walls[at], floor: list };
    }
  }
  const { cabinets: _old, ...rest } = k;
  return withDrawn(rest, drawn);
}

/**
 * Make a list fill `room` inches again. `keep` is the piece just changed: it stays as it is.
 * `gap` is where a piece was taken out. What cannot be taken up stays over, and drawnCheck says so.
 */
export function fill(list: DrawnFloor[], room: number, keep?: DrawnFloor, gap = list.length): DrawnFloor[] {
  let out = list.map((p) => p);
  const replace = (p: DrawnFloor, width: number) => {
    out = width > 0.01 ? out.map((q) => (q === p ? { kind: p.kind, width: near(width) } : q)) : out.filter((q) => q !== p);
  };
  let off = near(room - sum(out));
  // too long: first the empty inches, then the widest plain cabinets, then whole plain cabinets
  while (off < -0.01) {
    const need = -off;
    const empty = out.filter((p) => p !== keep && slack(p)).sort((a, b) => b.width - a.width)[0];
    if (empty) replace(empty, Math.max(0, empty.width - need));
    else {
      const wide = out.filter((p) => p !== keep && plain(p)).sort((a, b) => b.width - a.width);
      const shrink = wide.find((p) => p.width - need >= MIN);
      const one = wide.find((p) => p.width <= need + 0.01);
      if (shrink) replace(shrink, shrink.width - need);
      else if (one) replace(one, 0);
      else if (wide[0] && wide[0].width > MIN + 0.01) replace(wide[0], MIN);
      else break;
    }
    off = near(room - sum(out));
  }
  if (off <= 0.01) return out;
  // room left: the plain cabinet next to the gap grows, or a new one goes in
  const beside = [out[gap - 1], out[gap]].filter((p): p is DrawnFloor => Boolean(p) && p !== keep);
  const grow = [...beside, ...out.filter((p) => p !== keep && plain(p)).sort((a, b) => a.width - b.width)].find((p) => plain(p) && p.width + off <= MAX);
  if (grow && (off < MIN || beside.includes(grow))) {
    replace(grow, grow.width + off);
    return out;
  }
  const extra: DrawnFloor[] = [];
  if (off < MIN) extra.push({ kind: "filler", width: off });
  else for (let n = Math.ceil(off / MAX - 0.001), left = off; n > 0; n--) {
    const w = n === 1 ? near(left) : Math.min(MAX, Math.ceil(left / n / 3 - 0.001) * 3);
    extra.push({ kind: "base", width: w });
    left = near(left - w);
  }
  out.splice(safeGap(out, gap), 0, ...extra);
  return out;
}

/** Nothing goes between a corner cabinet and its corner. */
function safeGap(list: DrawnFloor[], gap: number): number {
  const last = list[list.length - 1]?.kind === "corner" && list.length > 1 ? list.length - 1 : list.length;
  return Math.max(list[0]?.kind === "corner" ? 1 : 0, Math.min(last, gap));
}

/** The next piece worth trading places with, or -1. Corner cabinets stay in their corner. */
function neighbor(list: DrawnFloor[], i: number, dir: -1 | 1): number {
  for (let j = i + dir; j >= 0 && j < list.length; j += dir) {
    if (list[j].kind === "corner") return -1;
    if (!isSmall(list[j])) return j;
  }
  return -1;
}
export function canMove(k: KitchenSpec, { at, i }: Spot, dir: -1 | 1): boolean {
  const list = listOf(k.drawn!, at);
  return Boolean(list[i]) && list[i].kind !== "corner" && neighbor(list, i, dir) >= 0;
}

/** One place to the left or right: it trades places with its neighbor. */
export function move(k: KitchenSpec, spot: Spot, dir: -1 | 1): Change {
  const list = listOf(k.drawn!, spot.at).slice();
  const j = canMove(k, spot, dir) ? neighbor(list, spot.i, dir) : -1;
  if (j < 0) return { kitchen: k, spot };
  [list[spot.i], list[j]] = [list[j], list[spot.i]];
  return { kitchen: withLists(k, [[spot.at, list]]), spot: { at: spot.at, i: j } };
}

/** The same piece, as another kind or another width. */
export function change(k: KitchenSpec, { at, i }: Spot, to: Partial<Pick<DrawnFloor, "kind" | "width">>): Change {
  const list = listOf(k.drawn!, at).slice();
  const was = list[i];
  if (!was) return { kitchen: k, spot: { at, i } };
  const kind = to.kind ?? was.kind;
  const { width: usual, widths } = DRAWN_FLOOR[kind];
  // doors, drawers or a sink in the same spot: the same width, as far as that cabinet is made
  const kept = boxed(kind) && boxed(was.kind) ? Math.min(widths[widths.length - 1], Math.max(widths[0], was.width)) : usual;
  let now: DrawnFloor = { kind, width: to.width ?? (kind === was.kind ? was.width : kept) };
  list[i] = now;
  let out = fill(list, roomAt(k, at), now, i + 1);
  // a last half inch that nobody can give up: this cabinet is that much narrower
  const over = near(sum(out) - roomAt(k, at));
  if (over > 0.01 && over < 3 && (boxed(kind) || kind === "tall")) {
    const less: DrawnFloor = { kind, width: near(now.width - over) };
    out = out.map((p) => (p === now ? less : p));
    now = less;
  }
  return { kitchen: withLists(k, [[at, out]]), spot: { at, i: out.indexOf(now) } };
}

/** Gone. The cabinets beside it take its place. */
export function takeOut(k: KitchenSpec, { at, i }: Spot): Change {
  const room = roomAt(k, at);
  const list = listOf(k.drawn!, at).filter((_, j) => j !== i);
  const out = fill(list, room, undefined, i);
  return { kitchen: withLists(k, [[at, out]]), spot: { at, i: Math.min(Math.max(0, i), out.length - 1) } };
}

/** A new piece right after `i` (or at the end). */
export function add(k: KitchenSpec, at: Place, kind: DrawnFloorKind, i?: number): Change {
  const room = roomAt(k, at);
  const list = listOf(k.drawn!, at).slice();
  const now: DrawnFloor = { kind, width: DRAWN_FLOOR[kind].width };
  const to = safeGap(list, i === undefined ? list.length : i + 1);
  list.splice(to, 0, now);
  const out = fill(list, room, now, to + 1);
  return { kitchen: withLists(k, [[at, out]]), spot: { at, i: out.indexOf(now) } };
}

/** To another wall, the island or the peninsula. */
export function moveTo(k: KitchenSpec, from: Spot, to: Place): Change {
  const piece = listOf(k.drawn!, from.at)[from.i];
  if (!piece || from.at === to || piece.kind === "corner") return { kitchen: k, spot: from };
  const gone = takeOut(k, from).kitchen;
  const room = roomAt(k, to);
  const list = listOf(gone.drawn!, to).slice();
  const now: DrawnFloor = { ...piece };
  // the middle is where a sink or a stove wants to be; a fridge or a pantry goes to the end
  const end = piece.kind === "fridge" || piece.kind === "tall" || piece.kind === "oven";
  const g = safeGap(list, end ? (list[0]?.kind === "corner" || list[list.length - 1]?.kind !== "corner" ? list.length : 0) : Math.ceil(list.length / 2));
  list.splice(g, 0, now);
  const out = fill(list, room, now, g + 1);
  return { kitchen: withLists(gone, [[to, out]]), spot: { at: to, i: out.indexOf(now) } };
}

/** What stands in a corner: shelves that turn, a deep cabinet on this wall or on the other one, or nothing under the counter. */
export type Corner = "turn" | "deep" | "other" | "empty";
/** Inches of this wall and of the other wall. */
const CORNERS: Record<Corner, [number, number]> = { turn: [36, 36], deep: [42, 24], other: [24, 42], empty: [24, 24] };

/** The corner piece of the other wall, when two walls meet here. */
function across(k: KitchenSpec, { at, i }: Spot): Spot | undefined {
  if (at < 0) return undefined;
  const last = listOf(k.drawn!, at).length - 1;
  for (const [a, b] of joints(k)) {
    if (a === at && i === last) return { at: b, i: 0 };
    if (b === at && i === 0) return { at: a, i: listOf(k.drawn!, a).length - 1 };
  }
  return undefined;
}

/** What is in the corner this piece fills, or undefined when it is not a corner of two walls. */
export function cornerAt(k: KitchenSpec, spot: Spot): Corner | undefined {
  const here = listOf(k.drawn!, spot.at)[spot.i];
  const there = across(k, spot);
  const other = there && listOf(k.drawn!, there.at)[there.i];
  if (here?.kind !== "corner" || other?.kind !== "corner") return undefined;
  const [a, b] = [here.width > 27, other.width > 27];
  return a && b ? "turn" : a ? "deep" : b ? "other" : "empty";
}

/** Another cabinet in the corner. Both walls stay full. */
export function setCorner(k: KitchenSpec, spot: Spot, to: Corner): Change {
  const there = across(k, spot);
  if (!there || cornerAt(k, spot) === undefined) return { kitchen: k, spot };
  const put = ({ at, i }: Spot, width: number): [Place, DrawnFloor[], DrawnFloor] => {
    const now: DrawnFloor = { kind: "corner", width };
    const list = listOf(k.drawn!, at).map((p, j) => (j === i ? now : p));
    return [at, fill(list, lengthAt(k, at), now, i === 0 ? 1 : i), now];
  };
  const here = put(spot, CORNERS[to][0]);
  const other = put(there, CORNERS[to][1]);
  return { kitchen: withLists(k, [[here[0], here[1]], [other[0], other[1]]]), spot: { at: spot.at, i: here[1].indexOf(here[2]) } };
}

/** Wall cabinets above this wall: on (they follow the base cabinets) or none. */
export function setUppers(k: KitchenSpec, at: number, on: boolean): KitchenSpec {
  // a kitchen with none says so once for every wall: each wall gets its own answer here
  const walls = k.drawn!.walls.map((w, i) => (i !== at ? (k.uppers ? w : { ...w, upper: [] }) : on ? { floor: w.floor } : { floor: w.floor, upper: [] }));
  return { ...k, uppers: on || walls.some((w) => !w.upper || w.upper.length > 0), drawn: { ...k.drawn!, walls } };
}
export const hasUppers = (k: KitchenSpec, at: number): boolean => Boolean(k.uppers && k.drawn && (k.drawn.walls[at]?.upper === undefined || k.drawn.walls[at].upper!.some((u) => u.kind === "wall")));
