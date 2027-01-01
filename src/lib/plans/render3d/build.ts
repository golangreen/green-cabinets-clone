// Price my plans 3D: AreaLayout -> three.js objects.
//
// Each run is built in its own frame (X along the run, Y up, Z out from the
// wall into the room) and placed at its plan origin and angle: plan (x, y)
// maps to world (x, z). Pieces become carcasses, fronts, handles,
// appliances, open shelving, counters and finished panels.

import * as THREE from "three";
import { FRIDGE_PANEL_DEPTH, deskLegs, hingeSide } from "@plans/layout.ts";
import type { AreaLayout, Piece, Run } from "@plans/types.ts";
import { boxMesh, projectUVs, shadeFrontFace } from "./geom";
import { addFront, addPull, offset, rod, type Ctx } from "./parts";
import { FRONT_T, REVEAL, TOE_SET, hingeToward, pullFor, splitFronts, toeFor, type FrontRect } from "./fronts";
import { COUNTER_T, counterSegments, runToPlan, type CounterSeg, type SinkCut } from "./counters";
import { tallFronts } from "./doors";
import { roomRect, wallReturns } from "./room";
import { openSides } from "@plans/spans.ts";
import { isOvenTower } from "../ovenTower";
import type { MaterialLib } from "./materials";
import { basin, dishwasher, faucet, fridge, hood, range, wallOven } from "./appliances";
import { bookDecor, foldedStack, garment, stool, bowl, bottles, vase } from "./props";
import { CASING, baseboards, downlights, mirrorWindows, pendants, splash, wallMesh, windowUnit } from "./dressing";

const LOWER = new Set(["base", "drawer-base", "sink-base", "corner-base", "tall", "vanity"]);
/** Pieces from this height up are wall-hung (hidden in the plan view). */
const UPPER_FROM = 40;
const isUpper = (p: Piece) => p.elevation >= UPPER_FROM && (p.kind === "wall" || p.kind === "corner-wall" || p.kind === "hood" || p.kind === "filler" || p.kind === "end-panel");

export function runGroup(run: Run): THREE.Group {
  const g = new THREE.Group();
  g.position.set(run.origin[0], 0, run.origin[1]);
  g.rotation.y = (-run.angle * Math.PI) / 180;
  g.name = run.id;
  return g;
}

/** Vertex shade of a carcass's front edges (they show only through the reveals). */
const CARCASS_EDGE = 0.22;
/** Vertex shade of a toe kick: set back under the doors, near the floor, it stands in shade. */
const TOE_SHADE = 0.42;

/**
 * Body + dark backer (what shows in the 1/8 in reveals) + toe kick. `open`
 * leaves the top off (a sink base: the basin hangs inside).
 */
function carcass(g: THREE.Object3D, ctx: Ctx, x0: number, x1: number, y0: number, y1: number, depth: number, toe: number, open = false, cuts: SinkCut[] = []) {
  const zf = depth - FRONT_T;
  if (open) {
    const F = ctx.front.mat;
    const yb = y0 + toe;
    // a side that falls under a sink stops below the basin
    const top = (xs: number) => {
      const c = cuts.find((k) => xs > k.cx - k.w / 2 - 1.5 && xs < k.cx + k.w / 2 + 1.5);
      return c ? y1 - (c.kind === "vanity" ? 7 : 10) : y1;
    };
    // the carcass edges behind the fronts read dark through the reveals (no light hairline between cabinets)
    g.add(shadeFrontFace(boxMesh(F, x0, yb, 0, x0 + FRONT_T, top(x0 + FRONT_T / 2), zf - 0.1, { vAxis: "y", offset: offset(ctx) }), CARCASS_EDGE));
    g.add(shadeFrontFace(boxMesh(F, x1 - FRONT_T, yb, 0, x1, top(x1 - FRONT_T / 2), zf - 0.1, { vAxis: "y", offset: offset(ctx) }), CARCASS_EDGE));
    g.add(shadeFrontFace(boxMesh(F, x0 + FRONT_T, yb, 0, x1 - FRONT_T, yb + FRONT_T, zf - 0.1, { vAxis: "x", offset: offset(ctx) }), CARCASS_EDGE));
    g.add(boxMesh(ctx.lib.common("reveal"), x0 + FRONT_T, yb + FRONT_T, 0, x1 - FRONT_T, y1 - 0.5, 0.5, { cast: false }));
  } else g.add(shadeFrontFace(boxMesh(ctx.front.mat, x0, y0 + toe, 0, x1, y1, zf - 0.1, { vAxis: "y", offset: offset(ctx) }), CARCASS_EDGE));
  g.add(boxMesh(ctx.lib.common("reveal"), x0 + 0.02, y0 + toe + 0.02, zf - 0.1, x1 - 0.02, y1 - 0.02, zf - 0.004, { cast: false }));
  if (toe > 0) g.add(shadeFrontFace(boxMesh(ctx.front.mat, x0, y0, 0.5, x1, y0 + toe, zf - TOE_SET, { cast: false, vAxis: "x", offset: offset(ctx) }), TOE_SHADE));
}

function fronts(g: THREE.Object3D, ctx: Ctx, p: Piece, list: FrontRect[], zBack = p.depth - FRONT_T) {
  for (const f of list) {
    addFront(g, ctx, f, p.x, p.elevation, zBack);
    const at = g.children.length;
    addPull(g, ctx, pullFor(f, p), p.x + f.x, p.elevation + f.y, zBack + FRONT_T);
    if (g.children[at]) g.children[at].name = "pull";
  }
}

/** Which run end a piece touches (within `tol` in), if any. */
function endOf(run: Run, p: Piece, tol = 1): "left" | "right" | undefined {
  if (p.x < tol) return "left";
  if (p.x + p.width > run.length - tol) return "right";
  return undefined;
}

function blindFor(run: Run, p: Piece, width: number): { side: "left" | "right"; width: number; filler?: number } | undefined {
  if (p.kind !== "corner-base" && p.kind !== "corner-wall") return undefined;
  // a blind corner may be pulled a few inches off the side wall (a return filler)
  const side = endOf(run, p, 7);
  if (!side) return undefined;
  const gap = side === "left" ? Math.max(0, p.x) : Math.max(0, run.length - p.x - p.width);
  return { side, width: Math.max(0, width - gap) };
}

function cabinet(g: THREE.Object3D, ctx: Ctx, run: Run, p: Piece, cuts: SinkCut[] = []) {
  const toe = toeFor(p);
  const underSink = p.kind === "sink-base" || (p.kind === "vanity" && (run.sinks?.length ?? 1) > 0);
  carcass(g, ctx, p.x, p.x + p.width, p.elevation, p.elevation + p.height, p.depth, toe, underSink, cuts);
  const wall = p.kind === "wall" || p.kind === "corner-wall";
  // a lazy susan (LS36): one door leaf on each run, folding at the inside corner, no drawer, no filler strip
  const lazy = /^LS/i.test(p.label) && !wall;
  const blind = blindFor(run, p, wall ? 12 : 24);
  if (blind && lazy) blind.filler = 0;
  // a standing vanity's sink bay is built like a sink cabinet: a fixed front without a handle over its doors
  let list = p.kind === "tall" ? tallFronts(p, toe) : splitFronts(lazy ? { ...p, doors: 1, drawers: 0, kind: "base" } : p.fixedFront ? { ...p, kind: "sink-base" } : p, { toe, blind });
  // a single door's pull faces the middle of the run
  list = hingeToward(list, blind ? blind.side : hingeSide(run, p));
  if (lazy && !blind) {
    // the second leaf of the fold carries no pull (one pull on the pair)
    for (const f of list) addFront(g, ctx, f, p.x, p.elevation, p.depth - FRONT_T);
    return;
  }
  if (blind && !lazy) {
    // the filler strip beside a blind corner door
    const fx = blind.side === "left" ? blind.width : p.width - blind.width - 1.5;
    list.push({ x: fx + REVEAL / 2, y: toe + REVEAL / 2, w: 1.5 - REVEAL, h: p.height - toe - REVEAL, type: "panel", grain: "v" });
  }
  fronts(g, ctx, p, list);
}

function filler(g: THREE.Object3D, ctx: Ctx, p: Piece) {
  const toe = toeFor(p);
  carcass(g, ctx, p.x, p.x + p.width, p.elevation, p.elevation + p.height, p.depth, toe);
  fronts(g, ctx, p, splitFronts(p, { toe }));
}

/** Finished end panels at a run's exposed ends, sized to what stands there (wall cabinet ends go with the wall cabinets). */
function endPanels(g: THREE.Object3D, up: THREE.Object3D, ctx: Ctx, run: Run) {
  for (const end of run.finishedEnds) {
    const at = (p: Piece) => (end === "start" ? p.x <= 1 : p.x + p.width >= run.length - 1);
    const pcs = run.pieces.filter((p) => at(p) && p.kind !== "hood" && p.kind !== "range" && p.kind !== "panel" && p.kind !== "bookcase");
    if (!pcs.length) continue;
    const spans = pcs.map((p) => ({ y0: p.elevation, y1: p.elevation + p.height, d: p.kind === "fridge" ? FRIDGE_PANEL_DEPTH : p.depth })).sort((a, b) => a.y0 - b.y0);
    const merged: Array<{ y0: number; y1: number; d: number }> = [];
    for (const s of spans) {
      const last = merged[merged.length - 1];
      if (last && s.y0 <= last.y1 + 6) {
        last.y1 = Math.max(last.y1, s.y1);
        last.d = Math.max(last.d, s.d);
      } else merged.push({ ...s });
    }
    const x0 = end === "start" ? -FRONT_T : run.length;
    for (const s of merged) {
      const y0 = s.y0 < 6 ? 0 : s.y0;
      const zb = run.island ? -FRONT_T : 0;
      const board = boxMesh(ctx.front.mat, x0, y0, zb, x0 + FRONT_T, s.y1, s.d, { r: 0.06, vAxis: "y", offset: offset(ctx) });
      board.name = "end-board";
      (y0 >= UPPER_FROM ? up : g).add(board);
    }
  }
}

/** The same panel on a cabinet side that faces bare floor inside a run (a kitchen that follows a plan). */
function sidePanels(g: THREE.Object3D, ctx: Ctx, run: Run) {
  for (const { at, piece: p, side } of openSides(run)) {
    const x0 = side === "right" ? at : at - FRONT_T;
    g.add(boxMesh(ctx.front.mat, x0, 0, 0, x0 + FRONT_T, p.elevation + p.height, p.kind === "fridge" ? 25 : p.depth, { r: 0.06, vAxis: "y", offset: offset(ctx) }));
  }
}

/** The finished back of an island or bar: a panel per cabinet bay, in the door style. */
function islandBack(g: THREE.Object3D, ctx: Ctx, run: Run) {
  const back = new THREE.Group();
  // mirrored frame: local x' = L - X, z' = -Z, so fronts built facing +z' face the back
  back.position.set(run.length, 0, 0);
  back.rotation.y = Math.PI;
  for (const p of run.pieces) {
    if (!LOWER.has(p.kind) && p.kind !== "filler" && p.kind !== "dishwasher") continue;
    const f: FrontRect = { x: REVEAL / 2, y: REVEAL / 2, w: p.width - REVEAL, h: p.height - REVEAL, type: "panel", grain: "v" };
    addFront(back, ctx, f, run.length - p.x - p.width, 0, 0);
    back.add(boxMesh(ctx.lib.common("reveal"), run.length - p.x - p.width, 0.05, -0.02, run.length - p.x, p.height - 0.05, 0.02, { cast: false }));
  }
  g.add(back);
}

function counterGeo(seg: CounterSeg): THREE.BufferGeometry {
  const bev = 0.07;
  const shape = new THREE.Shape();
  const { x0, x1, z0, z1 } = seg;
  shape.moveTo(x0 + bev, z0 + bev);
  shape.lineTo(x1 - bev, z0 + bev);
  shape.lineTo(x1 - bev, z1 - bev);
  shape.lineTo(x0 + bev, z1 - bev);
  shape.closePath();
  for (const s of seg.sinks) {
    const r = s.kind === "vanity" ? 2.5 : 1.2;
    const hx0 = s.cx - s.w / 2 - bev;
    const hx1 = s.cx + s.w / 2 + bev;
    const hz0 = s.cz - s.d / 2 - bev;
    const hz1 = s.cz + s.d / 2 + bev;
    const h = new THREE.Path();
    h.moveTo(hx0 + r, hz0);
    h.lineTo(hx1 - r, hz0);
    h.quadraticCurveTo(hx1, hz0, hx1, hz0 + r);
    h.lineTo(hx1, hz1 - r);
    h.quadraticCurveTo(hx1, hz1, hx1 - r, hz1);
    h.lineTo(hx0 + r, hz1);
    h.quadraticCurveTo(hx0, hz1, hx0, hz1 - r);
    h.lineTo(hx0, hz0 + r);
    h.quadraticCurveTo(hx0, hz0, hx0 + r, hz0);
    shape.holes.push(h);
  }
  const geo = new THREE.ExtrudeGeometry(shape, { depth: COUNTER_T - 2 * bev, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: 2, curveSegments: 6 });
  // shape (x, y) -> run (X, Z); extrusion -> down
  geo.rotateX(Math.PI / 2);
  geo.translate(0, seg.base + COUNTER_T - bev, 0);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Photo coordinates (inches of the photo, the material repeats every `tile`) for one
 * counter piece: the whole piece maps inside a single copy of the photo, so a top never
 * shows a seam, a tone step or a repeated vein. The photo is enlarged when the piece is
 * longer than it, turned when its long side runs the other way, and each piece takes
 * its own window. Exported for tests.
 */
export function slabWindow(len: number, depth: number, tile: [number, number], rand: () => number): { scale: number; turn: boolean; offset: [number, number] } {
  const [tu, tv] = tile;
  // a portrait photo on a long piece (or the reverse) is turned a quarter
  const turn = (tv > tu * 1.05 && len > depth) || (tu > tv * 1.05 && depth > len);
  // photo inches along the piece's length and across it
  const along = turn ? tv : tu;
  const across = turn ? tu : tv;
  // keep a hair of the photo free at its edges: no filtering across the wrap
  const keep = 0.985;
  const scale = Math.max(1, len / (along * keep), depth / (across * keep));
  const oA = rand() * Math.max(0, along * keep - len / scale) + along * (1 - keep) * 0.5;
  const oD = rand() * Math.max(0, across * keep - depth / scale) + across * (1 - keep) * 0.5;
  return { scale, turn, offset: turn ? [oD, oA] : [oA, oD] };
}

function counters(g: THREE.Object3D, ctx: Ctx, segs: CounterSeg[]) {
  if (!ctx.stone) return;
  for (const seg of segs) {
    const run = ctx.layout.runs[seg.run];
    const mat = !run.island && run.pieces.some((p) => p.kind === "wall") ? ctx.lib.shaded(ctx.stone, "under") : ctx.stone.mat;
    const geo = counterGeo(seg);
    // one continuous slab per piece: run (X, Z) maps into a single window of the photo
    projectUVs(geo, { vAxis: "z" });
    const w = slabWindow(seg.x1 - seg.x0, seg.z1 - seg.z0, ctx.stone.tile, ctx.rand);
    const uv = geo.getAttribute("uv") as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) {
      // top: (u, v) = (X, Z), measured from the piece's corner; edges follow the same window
      const a = (uv.getX(i) - seg.x0) / w.scale;
      const b = (uv.getY(i) - seg.z0) / w.scale;
      uv.setXY(i, (w.turn ? b : a) + w.offset[0], (w.turn ? a : b) + w.offset[1]);
    }
    uv.needsUpdate = true;
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
    for (const s of seg.sinks) {
      basin(g, ctx, s, seg.base);
      faucet(g, ctx, s, seg.base + COUNTER_T);
    }
  }
}

// ---------------------------------------------------------------- closets

function gable(g: THREE.Object3D, ctx: Ctx, x: number, y0: number, y1: number, d: number) {
  g.add(boxMesh(ctx.front.mat, x, y0, 0, x + FRONT_T, y1, d, { r: 0.05, vAxis: "y", offset: offset(ctx) }));
}

/** A shelf board; `name` marks the shelves the layout asked for. */
function shelf(g: THREE.Object3D, ctx: Ctx, x0: number, x1: number, y: number, z0: number, z1: number, name = "shelf", t = FRONT_T) {
  const m = boxMesh(ctx.front.mat, x0, y, z0, x1, y + t, z1, { r: 0.05, vAxis: "x", offset: offset(ctx) });
  m.name = name;
  g.add(m);
}

const FABRICS = ["#EAE5DB", "#B8C2CB", "#2F3744", "#8C8278", "#F3F1EC", "#5A5D60", "#C7B497", "#9AA3A8", "#D9CBB8"];

function closetSection(g: THREE.Object3D, ctx: Ctx, run: Run, p: Piece, i: number, last: boolean) {
  const H = p.height;
  const D = p.depth;
  const x0 = p.x;
  const x1 = p.x + p.width;
  if (p.doors > 0) {
    // closed closet: carcass and doors (drawers below on a drawer section)
    carcass(g, ctx, x0, x1, 0, H, D, TOE_SET);
    if (p.kind === "closet-drawers") {
      const drawers = splitFronts(p, { toe: TOE_SET });
      const top = Math.max(...drawers.map((f) => f.y + f.h)) + REVEAL / 2;
      const doors = splitFronts({ ...p, kind: "closet-hang", height: H - top }, { toe: 0 }).map((f) => ({ ...f, y: f.y + top }));
      fronts(g, ctx, p, hingeToward([...drawers, ...doors], hingeSide(run, p)));
    } else fronts(g, ctx, p, hingeToward(splitFronts(p, { toe: TOE_SET }), hingeSide(run, p)));
    return;
  }
  const F = ctx.front.mat;
  // gables stop under the top, which runs the full length
  gable(g, ctx, x0, 0, H - FRONT_T, D);
  if (last) gable(g, ctx, x1 - FRONT_T, 0, H - FRONT_T, D);
  const ix0 = x0 + FRONT_T;
  const ix1 = last ? x1 - FRONT_T : x1;
  g.add(boxMesh(F, ix0, TOE_SET, 0, ix1, H - FRONT_T, 0.5, { vAxis: "y", offset: offset(ctx) })); // back
  g.add(boxMesh(F, x0, H - FRONT_T, 0, x1, H, D, { r: 0.05, vAxis: "x", offset: offset(ctx) })); // top
  g.add(boxMesh(ctx.lib.common("toe"), ix0, 0, 1, ix1, TOE_SET, D - 1.5, { cast: false }));
  shelf(g, ctx, ix0, ix1, TOE_SET, 0.5, D, "floor-board");
  // every shelf and every rod stands where the layout says: the drawings show the same ones
  const shelves = p.shelves || [];
  for (const y of shelves) shelf(g, ctx, ix0, ix1, y, 0.5, D);
  const rnd = ctx.rand;
  const iw = ix1 - ix0;
  /** Folded clothes on a shelf: not on every one, never higher than the opening. */
  const folded = (y: number, next: number, stacks: number) => {
    const most = Math.floor((next - y - FRONT_T - 1.5) / 2.2);
    for (let n = 0; n < stacks && most >= 2; n++) {
      const col = FABRICS[Math.floor(rnd() * FABRICS.length)];
      foldedStack(g, ctx.lib.common(`fabric:${col}`), ix0 + (iw * (n + 0.5)) / stacks, y + FRONT_T, D * 0.55, Math.min(11, iw / stacks - 2), Math.min(most, 2 + Math.floor(rnd() * 3)), rnd);
    }
  };
  if (p.kind === "closet-hang") {
    const rods = p.rods || [];
    for (const [k, ry] of rods.entries()) {
      const rz = D * 0.52;
      const bar = rod(ctx.faucet, new THREE.Vector3(ix0, ry, rz), new THREE.Vector3(ix1, ry, rz), 0.55, 16);
      bar.name = "rod";
      g.add(bar);
      const n = Math.max(2, Math.min(9, Math.floor((iw - 3) / 2.6)));
      const used = Math.max(2, Math.round(n * (0.55 + rnd() * 0.25)));
      const step = Math.min(2.8, (iw - 4) / Math.max(1, used));
      let gx = ix0 + 2 + rnd() * 1.5;
      // clothes end over the hangers of the rod under them, or over the floor board
      const most = ry - 1.4 - (k + 1 < rods.length ? rods[k + 1] + 3.5 : TOE_SET + FRONT_T + 1.5);
      const len = Math.min(most, rods.length > 1 ? 28 + rnd() * 4 : 38 + rnd() * 10);
      for (let j = 0; j < used && gx < ix1 - 2; j++) {
        const col = FABRICS[Math.floor(rnd() * FABRICS.length)];
        garment(g, ctx.lib.common(`fabric:${col}`), ctx.lib.common("oak-prop"), gx, ry, rz, Math.min(D - 3, 17.5), len - rnd() * 4, 0.7 + rnd() * 0.5);
        gx += step + rnd() * 0.6;
      }
    }
  } else if (p.kind === "closet-shelves") {
    shelves.forEach((y, k) => {
      if (rnd() < 0.75) folded(y, shelves[k + 1] ?? H - FRONT_T, iw >= 24 ? 2 : 1);
    });
  } else if (p.kind === "closet-drawers") {
    const list = splitFronts(p, { toe: TOE_SET });
    const top = Math.max(...list.map((f) => f.y + f.h)) + REVEAL / 2;
    g.add(boxMesh(ctx.lib.common("reveal"), ix0, TOE_SET + FRONT_T, 0.5, ix1, top, D - FRONT_T - 0.01, { cast: false }));
    // inset between the gables
    const inner = list.map((f) => {
      const a = Math.max(f.x, FRONT_T + REVEAL / 2);
      const b = Math.min(f.x + f.w, ix1 - p.x - REVEAL / 2);
      return { ...f, x: a, w: b - a };
    });
    fronts(g, ctx, p, inner, D - FRONT_T);
    shelves.forEach((y, k) => {
      if (k > 0 && rnd() < 0.6) folded(y, shelves[k + 1] ?? H - FRONT_T, 1);
    });
  }
}

/** Open shelving above lower cabinets: a bookcase, a media wall with its place for the TV, the open back of a mudroom. All of it from the layout. */
function bookcases(g: THREE.Object3D, ctx: Ctx, run: Run) {
  const bays = run.pieces.filter((p) => p.kind === "bookcase").sort((a, b) => a.x - b.x);
  const n = bays.length;
  const F = ctx.front.mat;
  const rnd = ctx.rand;
  bays.forEach((p, i) => {
    const y0 = p.elevation;
    const y1 = p.elevation + p.height;
    const d = p.depth;
    const shelves = p.shelves || [];
    const last = i === n - 1;
    // over a bench the back stays open from end to end: uprights between two units start at the lowest shelf
    const from = p.hooks && i > 0 ? (shelves.length ? y0 + shelves[0] : y1) : y0;
    if (y1 - from > 1) gable(g, ctx, p.x, from, y1, d);
    if (last) gable(g, ctx, p.x + p.width - FRONT_T, y0, y1, d);
    const ix0 = p.x + (from >= y1 ? 0 : FRONT_T);
    const ix1 = p.x + p.width - (last ? FRONT_T : 0);
    g.add(boxMesh(F, p.hooks && i > 0 ? p.x : ix0, y0, 0, ix1, y1 - FRONT_T, 0.5, { vAxis: "y", offset: offset(ctx) }));
    g.add(boxMesh(F, p.x, y1 - FRONT_T, 0, p.x + p.width, y1, d, { r: 0.05, vAxis: "x", offset: offset(ctx) }));
    for (const z of shelves) shelf(g, ctx, ix0, ix1, y0 + z, 0.5, d);
    const edges = [ix0];
    if (shelves.length)
      for (const x of p.dividers || []) {
        gable(g, ctx, p.x + x - FRONT_T / 2, y0 + shelves[0] + FRONT_T, y1 - FRONT_T, d);
        edges.push(p.x + x + FRONT_T / 2);
      }
    edges.push(ix1 + FRONT_T / 2);
    if (p.hooks) hookRail(g, ctx, p, y0 + p.hooks.at, i > 0 ? p.x : ix0, ix1);
    if (p.tv) {
      const cx = p.x + p.width / 2;
      const tv = boxMesh(ctx.lib.common("tv"), cx - p.tv.w / 2, y0 + p.tv.z, 0.5, cx + p.tv.w / 2, y0 + p.tv.z + p.tv.h, 1.9, { r: 0.15 });
      tv.name = "tv";
      g.add(tv);
    }
    // restrained styling: books on some shelves, a vase or bowl on others, some left empty; nothing in front of the TV, nothing on a bench
    const rows = [...(p.tv || p.hooks ? [] : [0]), ...shelves];
    rows.forEach((z, k) => {
      const room = (rows[k + 1] ?? p.height - FRONT_T) - z;
      for (let c = 0; c + 1 < edges.length; c++) {
        const x0 = edges[c];
        const x1 = edges[c + 1] - FRONT_T / 2;
        const roll = rnd();
        const sy = y0 + z + (z > 0 ? FRONT_T : 0.05);
        const deco = new THREE.Group();
        if (roll < 0.42) bookDecor(deco, ctx.lib, x0 + 0.6, x1 - 0.6, sy, d * 0.55, Math.min(room - 2.25, 11), rnd);
        else if (roll < 0.62) vase(deco, ctx.lib, x0 + (x1 - x0) * (0.3 + rnd() * 0.4), sy, d * 0.5, Math.min(room - 2.75, 9), rnd);
        else if (roll < 0.75) bowl(deco, ctx.lib, x0 + (x1 - x0) / 2, sy, d * 0.5, Math.min(5, (x1 - x0) / 4));
        deco.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) o.name = "decor";
        });
        g.add(deco);
      }
    });
  });
}

/** A board on the open back with coat hooks in the handle metal. */
function hookRail(g: THREE.Object3D, ctx: Ctx, p: Piece, y: number, x0: number, x1: number) {
  g.add(boxMesh(ctx.front.mat, x0, y - 1.75, 0.5, x1, y + 1.75, 1.25, { r: 0.08, vAxis: "x", offset: offset(ctx) }));
  const metal = ctx.hw ?? ctx.faucet;
  const n = p.hooks!.count;
  for (let i = 0; i < n; i++) {
    const x = p.x + (p.width * (i + 0.5)) / n;
    const hook = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([new THREE.Vector3(x, y + 0.9, 1.2), new THREE.Vector3(x, y + 0.4, 2.1), new THREE.Vector3(x, y - 0.9, 2.5), new THREE.Vector3(x, y - 1.1, 3.4), new THREE.Vector3(x, y - 0.1, 3.9)]),
      18,
      0.22,
      8,
    );
    const m = new THREE.Mesh(hook, metal);
    m.name = "hook";
    m.castShadow = true;
    g.add(m);
  }
}

function bench(g: THREE.Object3D, ctx: Ctx, p: Piece) {
  const seat = 1.25;
  carcass(g, ctx, p.x, p.x + p.width, 0, p.height - seat, p.depth, TOE_SET);
  fronts(g, ctx, { ...p, height: p.height - seat }, splitFronts({ ...p, height: p.height - seat + 1 }, { toe: TOE_SET }));
  g.add(boxMesh(ctx.front.mat, p.x, p.height - seat, 0, p.x + p.width, p.height, p.depth + 0.75, { r: 0.08, vAxis: "x", offset: offset(ctx) }));
  g.add(boxMesh(ctx.lib.common("cushion"), p.x + 0.6, p.height, 1, p.x + p.width - 0.6, p.height + 2.2, p.depth - 0.3, { r: 0.9 }));
}

function lowerWithTop(g: THREE.Object3D, ctx: Ctx, run: Run, p: Piece) {
  // built-in lower cabinet: carcass and fronts under a finished top board
  const top = 1;
  const q = { ...p, height: p.height - top };
  cabinet(g, ctx, run, q);
  g.add(boxMesh(ctx.front.mat, p.x, p.height - top, 0, p.x + p.width, p.height, p.depth + 0.5, { r: 0.08, vAxis: "x", offset: offset(ctx) }));
}

function desk(g: THREE.Object3D, ctx: Ctx, run: Run) {
  const pieces = run.pieces.filter((p) => p.kind === "desk" || p.kind === "drawer-base");
  if (!pieces.length) return;
  const H = Math.max(...pieces.map((p) => p.height));
  const D = Math.max(...pieces.map((p) => p.depth));
  for (const p of pieces) {
    if (p.kind === "drawer-base") {
      carcass(g, ctx, p.x, p.x + p.width, 0, p.height, p.depth, toeFor(p));
      fronts(g, ctx, p, splitFronts(p));
    } else {
      g.add(boxMesh(ctx.front.mat, p.x, H - 14, 0, p.x + p.width, H - 4.6, 0.75, { vAxis: "y", offset: offset(ctx) })); // modesty panel
      g.add(boxMesh(ctx.lib.common("reveal"), p.x + 0.1, H - 4.6, 0.5, p.x + p.width - 0.1, H - 0.02, p.depth - FRONT_T - 0.01, { cast: false }));
      fronts(g, ctx, p, splitFronts(p));
    }
  }
  const x0 = Math.min(...pieces.map((p) => p.x));
  const x1 = Math.max(...pieces.map((p) => p.x + p.width));
  for (const x of deskLegs(run)) gable(g, ctx, x, 0, H, D - FRONT_T);
  g.add(boxMesh(ctx.front.mat, x0, H, 0, x1, H + 0.75, D + 0.75, { r: 0.08, vAxis: "x", offset: offset(ctx) }));
}

// ---------------------------------------------------------------- paneling

function paneling(g: THREE.Object3D, ctx: Ctx, run: Run, style: string) {
  const bays = run.pieces.filter((p) => p.kind === "panel").sort((a, b) => a.x - b.x);
  if (!bays.length) return;
  const H = Math.max(...bays.map((p) => p.height));
  const L = run.length;
  const F = ctx.front.mat;
  const R = ctx.lib.common("reveal");
  if (style === "fluted") {
    const plinth = 4;
    const cap = 1.5;
    g.add(boxMesh(F, 0, 0, 0, L, plinth, 0.9, { r: 0.06, vAxis: "x", offset: offset(ctx) }));
    g.add(boxMesh(F, -0.25, H - cap, 0, L + 0.25, H, 1.25, { r: 0.08, vAxis: "x", offset: offset(ctx) }));
    for (const p of bays) {
      const x0 = p.x + 0.08;
      const x1 = p.x + p.width - 0.08;
      const pitch = 1;
      const n = Math.max(1, Math.round((x1 - x0) / pitch));
      const step = (x1 - x0) / n;
      const rr = step / 2;
      const zb = 0.25;
      const shape = new THREE.Shape();
      // profile in (X, -Z): reeds bulge out toward the room
      shape.moveTo(x0, 0);
      shape.lineTo(x0, -zb);
      for (let i = 0; i < n; i++) {
        const cx = x0 + step * (i + 0.5);
        for (let k = 1; k <= 8; k++) {
          const a = Math.PI - (k / 8) * Math.PI;
          shape.lineTo(cx + Math.cos(a) * rr, -(zb + Math.sin(a) * rr * 0.9));
        }
      }
      shape.lineTo(x1, 0);
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, { depth: H - plinth - cap, bevelEnabled: false, curveSegments: 4 });
      geo.rotateX(-Math.PI / 2);
      geo.translate(0, plinth, 0);
      geo.computeVertexNormals();
      projectUVs(geo, { vAxis: "y", offset: offset(ctx) });
      const m = new THREE.Mesh(geo, F);
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
      g.add(boxMesh(R, p.x, plinth, 0, p.x + p.width, H - cap, 0.05, { cast: false }));
    }
    return;
  }
  if (style === "shaker") {
    const stile = 3.5;
    const rail = 3.5;
    const base = 5.5;
    const rows = H <= 48 ? 1 : H <= 84 ? 2 : 3;
    // row splits: a lower panel about a third of the wall, the rest equal
    const capH = 1.25;
    const inner = H - base - capH - rows * rail;
    const heights = rows === 1 ? [inner] : rows === 2 ? [inner * 0.4, inner * 0.6] : [inner * 0.3, inner * 0.35, inner * 0.35];
    const recess = 0.5;
    const T = FRONT_T + 0.125;
    const er = 0.14; // eased frame edges catch the light and draw the profile
    g.add(boxMesh(F, 0, 0, 0, L, base, T, { r: 0.06, vAxis: "x", offset: offset(ctx) }));
    g.add(boxMesh(F, -0.4, H - 1.25, 0, L + 0.4, H, T + 0.9, { r: 0.1, vAxis: "x", offset: offset(ctx) })); // cap
    const xs = [0, ...bays.map((p) => p.x + p.width)];
    for (let i = 0; i < xs.length; i++) {
      const sx = i === 0 ? 0 : i === xs.length - 1 ? L - stile : xs[i] - stile / 2;
      g.add(boxMesh(F, sx, base, 0, sx + stile, H - 1.25, T, { r: er, vAxis: "y", offset: offset(ctx) }));
    }
    for (let i = 0; i < bays.length; i++) {
      const a = i === 0 ? stile : xs[i] + stile / 2;
      const b = i === bays.length - 1 ? L - stile : xs[i + 1] - stile / 2;
      let y = base;
      for (let r = 0; r < rows; r++) {
        const top = y + heights[r];
        // recessed panel, then the rail above it
        g.add(boxMesh(F, a - 0.1, y - 0.1, 0, b + 0.1, top + 0.1, T - recess, { r: 0.03, vAxis: "y", offset: offset(ctx) }));
        const ry1 = r === rows - 1 ? H - 1.25 : top + rail;
        g.add(boxMesh(F, a, top, 0, b, ry1, T, { r: er, vAxis: "x", offset: offset(ctx) }));
        y = ry1;
      }
    }
    return;
  }
  // flat: slab panels with 1/4 in reveals
  g.add(boxMesh(R, 0, 0, 0, L, H, 0.05, { cast: false }));
  for (const p of bays) {
    g.add(boxMesh(F, p.x + 0.125, 0.125, 0.05, p.x + p.width - 0.125, H - 0.125, 0.05 + FRONT_T, { r: 0.08, vAxis: "y", offset: offset(ctx) }));
  }
}

// ---------------------------------------------------------------- bar

function barShelves(g: THREE.Object3D, ctx: Ctx, run: Run) {
  const bays = run.pieces.filter((p) => p.kind === "bookcase");
  if (!bays.length) return;
  const x0 = Math.min(...bays.map((p) => p.x)) + 1;
  const x1 = Math.max(...bays.map((p) => p.x + p.width)) - 1;
  const y0 = Math.min(...bays.map((p) => p.elevation));
  const d = Math.max(...bays.map((p) => p.depth));
  const rnd = ctx.rand;
  for (const y of (bays[0].shelves || []).map((z) => y0 + z)) {
    shelf(g, ctx, x0, x1, y, 0, d, "shelf", 1.75);
    let x = x0 + 3 + rnd() * 4;
    while (x < x1 - 6) {
      if (rnd() < 0.62) {
        const n = 2 + Math.floor(rnd() * 3);
        bottles(g, ctx.lib, x, y + 1.75, d * 0.5, n, rnd);
        x += n * 3.6 + 6 + rnd() * 8;
      } else {
        vase(g, ctx.lib, x + 2, y + 1.75, d * 0.5, 7, rnd);
        x += 10 + rnd() * 8;
      }
    }
  }
}

function footRail(g: THREE.Object3D, ctx: Ctx, run: Run, zBack: number) {
  const M = ctx.faucet;
  const z = zBack - 7;
  const y = 7.5;
  g.add(rod(M, new THREE.Vector3(2, y, z), new THREE.Vector3(run.length - 2, y, z), 0.95, 20));
  for (let x = 6; x < run.length - 4; x += Math.max(24, (run.length - 12) / Math.max(1, Math.round((run.length - 12) / 36)))) {
    g.add(rod(M, new THREE.Vector3(x, y, z), new THREE.Vector3(x, y + 1, zBack), 0.4, 12));
  }
  g.add(rod(M, new THREE.Vector3(run.length - 6, y, z), new THREE.Vector3(run.length - 6, y + 1, zBack), 0.4, 12));
}

// ---------------------------------------------------------------- area

export interface Built {
  content: THREE.Group;
  /** Plan-space facings of the runs (for camera and lights). */
  facings: Array<{ n: [number, number]; dir: [number, number]; length: number; island?: boolean }>;
  /** Plan points (world x/z) of tall things: fridges, pantries, tall closet ends. */
  talls: Array<[number, number]>;
  /** Objects that must stay live (not merged), e.g. mirrors. Run-local, with their run group. */
  live: THREE.Object3D[];
}

/** `rest` lets the page breathe between pieces (see breaths() in index.ts). */
export async function buildArea(ctx: Ctx, rest: () => Promise<void> = async () => {}): Promise<Built> {
  const { layout } = ctx;
  const content = new THREE.Group();
  const segs = counterSegments(layout);
  const facings: Built["facings"] = [];
  const talls: Built["talls"] = [];
  const live: THREE.Object3D[] = [];
  for (const [ri, run] of layout.runs.entries()) {
    for (const p of run.pieces) if (p.kind === "fridge" || p.kind === "tall") talls.push(runToPlan(run, p.x + p.width / 2, p.depth / 2));
    const run0 = runGroup(run);
    run0.userData.run = ri;
    const up = runGroup(run);
    up.userData.run = ri;
    up.userData.upper = true;
    const a = (run.angle * Math.PI) / 180;
    facings.push({ n: [-Math.sin(a), Math.cos(a)], dir: [Math.cos(a), Math.sin(a)], length: run.length, island: run.island });
    const sorted = [...run.pieces].sort((p, q) => p.x - q.x);
    const cuts = segs.filter((s) => s.run === ri).flatMap((s) => s.sinks);
    const closet = sorted.filter((p) => p.kind.startsWith("closet") || (layout.kind === "closet" && p.kind === "filler"));
    for (const p of run.pieces) {
      await rest();
      const g = isUpper(p) && layout.kind !== "closet" ? up : run0;
      switch (p.kind) {
        case "base":
        case "drawer-base":
        case "sink-base":
        case "corner-base":
        case "tall":
        case "vanity":
        case "wall":
        case "corner-wall":
          if (layout.kind === "builtin" && p.kind === "base") lowerWithTop(g, ctx, run, p);
          else if (layout.kind === "builtin" && (p.kind === "drawer-base")) break;
          else cabinet(g, ctx, run, p, cuts);
          if (isOvenTower(p)) wallOven(g, ctx, p);
          break;
        case "filler":
          if (layout.kind === "closet") {
            // a strip down to the floor at the fronts of the sections
            g.add(boxMesh(ctx.front.mat, p.x, 0, p.depth - FRONT_T, p.x + p.width, p.height - FRONT_T, p.depth, { r: 0.05, vAxis: "y", offset: offset(ctx) }));
            g.add(boxMesh(ctx.front.mat, p.x, p.height - FRONT_T, 0, p.x + p.width, p.height, p.depth, { r: 0.05, vAxis: "x", offset: offset(ctx) }));
          } else filler(g, ctx, p);
          break;
        case "dishwasher":
          dishwasher(g, ctx, p);
          break;
        case "range":
          range(g, ctx, p);
          break;
        case "fridge":
          // the opening is 1/2 in wider than the fridge
          fridge(g, ctx, { ...p, x: p.x + 0.25, width: p.width - 0.5 });
          break;
        case "hood":
          hood(g, ctx, p, layout.ceiling);
          break;
        case "closet-hang":
        case "closet-shelves":
        case "closet-drawers": {
          const idx = closet.indexOf(p);
          const next = closet[idx + 1];
          closetSection(g, ctx, run, p, idx, !next || next.x > p.x + p.width + 0.5 || next.kind === "filler");
          break;
        }
        case "bench":
          bench(g, ctx, p);
          break;
        case "end-panel":
        case "bar-front":
          filler(g, ctx, p);
          break;
        default:
          break;
      }
    }
    const g = run0;
    if (layout.kind === "builtin" && run.pieces.some((p) => p.kind === "desk")) desk(g, ctx, run);
    if (layout.kind === "bar") barShelves(g, ctx, run);
    else bookcases(g, ctx, run);
    if (layout.kind === "paneling") paneling(g, ctx, run, layout.variant || "flat");
    if (layout.kind !== "paneling" && layout.kind !== "closet") endPanels(g, up, ctx, run);
    sidePanels(g, ctx, run);
    if (run.island) islandBack(g, ctx, run);
    counters(g, ctx, segs.filter((s) => s.run === ri));
    splash(g, ctx, ri, slabWindow);
    // props on and around islands and bars (their own group: the angle view frames the cabinets, a stool may crop)
    const seg = segs.find((s) => s.run === ri);
    const props = runGroup(run);
    props.userData.run = ri;
    props.userData.prop = true;
    if (run.island && seg) {
      const overhang = -seg.z0;
      const seatH = layout.kind === "bar" ? 30 : 25;
      if (run.seats && overhang >= 4 && (layout.kind === "bar" || overhang >= 9)) {
        const span = seg.x1 - seg.x0;
        const n = Math.max(2, Math.min(6, Math.floor(span / 26)));
        // a bar's stools stand about 17 1/2 in off the bar face, clear of the foot rail
        const sz = layout.kind === "bar" ? Math.min(seg.z0 - 5, -FRONT_T - 17.5) : seg.z0 - 5;
        for (let k = 0; k < n; k++) {
          const sx = seg.x0 + (span * (k + 0.5)) / n;
          stool(props, ctx.lib, sx, sz, seatH, ctx.hwStyle, ctx.rand);
        }
      }
      if (layout.kind === "bar") footRail(g, ctx, run, -FRONT_T);
      else if (seg.x1 - seg.x0 > 60) bowl(props, ctx.lib, seg.x0 + (seg.x1 - seg.x0) * 0.62, seg.base + COUNTER_T, (seg.z0 + seg.z1) / 2 + 2, 6, true);
    }
    const lamps = runGroup(run);
    Object.assign(lamps.userData, { run: ri, lamp: true });
    if (run.island && !run.peninsula && seg) pendants(lamps, ctx, seg, roomRect(layout).height);
    const deco = runGroup(run);
    deco.userData.run = ri;
    deco.userData.decor = true;
    if (layout.kind === "vanity" && ri === 0) {
      const lg = runGroup(run);
      vanityExtras(g, deco, lg, ctx, run, seg);
      live.push(lg);
    }
    content.add(g);
    if (up.children.length) content.add(up);
    if (deco.children.length) content.add(deco);
    if (props.children.length) content.add(props);
    if (lamps.children.length) content.add(lamps);
  }
  return { content, facings, talls, live };
}

/**
 * Mirrors over the sinks: a thin frame in the handle metal (decor: the framing for
 * small pictures may crop it) and the live reflection of the room.
 */
function vanityExtras(g: THREE.Object3D, deco: THREE.Object3D, liveGroup: THREE.Object3D, ctx: Ctx, run: Run, seg: CounterSeg | undefined) {
  const top = seg ? seg.base + COUNTER_T : 34.5;
  const centers = run.sinks?.length ? run.sinks : [run.length / 2];
  const each = run.length / centers.length;
  for (const c of centers) {
    const mw = Math.min(each * 0.78, 36);
    const mh = Math.min(36, Math.max(26, mw * 1.05));
    const y0 = top + 9;
    const frame = ctx.hw ?? ctx.faucet;
    deco.add(boxMesh(frame, c - mw / 2 - 0.5, y0 - 0.5, 0, c + mw / 2 + 0.5, y0 + mh + 0.5, 0.9, { r: 0.3 }));
    const mirror = ctx.mirror ? ctx.mirror(mw, mh) : new THREE.Mesh(new THREE.PlaneGeometry(mw, mh), ctx.lib.common("mirror"));
    mirror.position.set(c, y0 + mh / 2, 0.95);
    liveGroup.add(mirror);
  }
  if (seg) vase(g, ctx.lib, Math.min(run.length - 4, seg.x1 - 5), top, 4.5, 7, ctx.rand);
}

/**
 * The room around the cabinets: walls on the four sides of roomRect (the
 * cabinet walls behind the wall runs, end walls 36 in past open run ends),
 * all facing in and one-sided, so a camera outside a side sees through it like
 * a cutaway. A ceiling with downlights (hidden in the plan view), baseboards,
 * the window, and wall tops for the plan.
 */
export function buildRoom(layout: AreaLayout, lib: MaterialLib, include: Array<[number, number]> = []): { group: THREE.Group } {
  const out = new THREE.Group();
  const r = roomRect(layout, include);
  const H = r.height;
  const w = r.x1 - r.x0;
  const d = r.z1 - r.z0;
  const wallMat = lib.common("wall");
  // the window stands in the wall behind its run
  const win = layout.window;
  const winRun = win ? layout.runs[win.run] : undefined;
  const ends = win && winRun ? [runToPlan(winRun, win.from + CASING, 0), runToPlan(winRun, win.to - CASING, 0)] : [];
  const wall = (len: number, cx: number, cz: number, rotY: number) => {
    // the window's ends along this wall, when it is this wall's
    const along = ends.map(([x, z]) => (x - cx) * Math.cos(rotY) - (z - cz) * Math.sin(rotY));
    const off = ends.map(([x, z]) => Math.abs((x - cx) * Math.sin(rotY) + (z - cz) * Math.cos(rotY)));
    const facing = winRun ? Math.cos(rotY + (winRun.angle * Math.PI) / 180) > 0.99 : false;
    const hole = win && facing && Math.max(...off) < 3 ? { x0: Math.min(...along), x1: Math.max(...along), y0: win.sill, y1: win.head - CASING } : undefined;
    const m = wallMesh(wallMat, len, H, hole);
    m.position.set(cx, 0, cz);
    m.rotation.y = rotY;
    out.add(m);
    if (hole && winRun) {
      const unit = windowUnit(lib, win!);
      const frame = runGroup(winRun);
      frame.add(...unit.children.slice());
      out.add(frame);
    }
  };
  // wall normals face +z before rotation: back (z0) faces +z, front (z1) faces -z, left (x0) faces +x, right (x1) faces -x
  wall(w, (r.x0 + r.x1) / 2, r.z0 - 0.06, 0);
  wall(w, (r.x0 + r.x1) / 2, r.z1 + 0.06, Math.PI);
  wall(d, r.x0 - 0.06, (r.z0 + r.z1) / 2, Math.PI / 2);
  wall(d, r.x1 + 0.06, (r.z0 + r.z1) / 2, -Math.PI / 2);
  // a wall that stops the cabinets where the room has to stay open for the camera: cut to the
  // outline of what stands against it, so it hides none of the doors
  for (const e of wallReturns(layout, r)) {
    const first = e.out[0] * (runToPlan(e.run, 1, 0)[0] - runToPlan(e.run, 0, 0)[0]) + e.out[1] * (runToPlan(e.run, 1, 0)[1] - runToPlan(e.run, 0, 0)[1]) < 0;
    const [a, b] = first ? [-4.5, -0.06] : [e.run.length + 0.06, e.run.length + 4.5];
    const near = e.run.pieces.filter((p) => (first ? p.x < 8 : p.x + p.width > e.run.length - 8));
    const low = near.filter((p) => p.elevation < 40);
    const top = Math.max(0, ...low.map((p) => p.elevation + p.height)) + (e.run.counter && low.every((p) => p.height < 48) ? COUNTER_T : 0);
    const deep = Math.max(4, ...low.map((p) => p.depth), top < 48 ? (e.run.counter?.depth ?? 0) : 0);
    const over = Math.max(4, ...near.filter((p) => p.elevation >= 40).map((p) => p.depth + FRONT_T));
    const g = runGroup(e.run);
    for (const [y0, y1, z1] of [[0, top, deep], [top, H, top > 48 ? deep : over]]) {
      if (y1 - y0 < 1) continue;
      const m = boxMesh(wallMat, a, y0, 0, b, y1, z1, { cast: false });
      m.geometry.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(m.geometry.getAttribute("position").count * 3).fill(1), 3));
      g.add(m);
    }
    out.add(g);
  }
  const main = layout.runs[0];
  if (layout.kind === "vanity" && main) out.add(mirrorWindows(lib, r, runToPlan(main, main.length / 2, 0)[0]));
  // wall panels lie flat on the wall: no baseboard shows past them
  if (layout.kind !== "paneling") out.add(baseboards(lib, r));
  // ceiling: one big plane facing down (it reaches over a camera standing outside the room too)
  const reach = 1600;
  const over = new THREE.Group();
  over.userData.ceiling = true;
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(w + 2 * reach, d + 2 * reach), lib.common("ceiling"));
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set((r.x0 + r.x1) / 2, H, (r.z0 + r.z1) / 2);
  over.add(ceiling, downlights(lib, r));
  out.add(over);
  // plan view only: wall tops (poche) and a plain surround, so nothing outside the room shows
  const T = 4.5;
  const caps = new THREE.Group();
  caps.userData.cap = true;
  caps.visible = false;
  const q = roomRect(layout);
  const cap = (name: "wall-cap" | "surround", x0: number, z0: number, x1: number, z1: number, h: number) => caps.add(boxMesh(lib.common(name), x0, h - 1, z0, x1, h, z1, { cast: false, receive: false }));
  cap("wall-cap", q.x0 - T, q.z0 - T, q.x1 + T, q.z0, H);
  cap("wall-cap", q.x0 - T, q.z1, q.x1 + T, q.z1 + T, H);
  cap("wall-cap", q.x0 - T, q.z0, q.x0, q.z1, H);
  cap("wall-cap", q.x1, q.z0, q.x1 + T, q.z1, H);
  const far = 3000;
  cap("surround", q.x0 - far, q.z0 - far, q.x1 + far, q.z0 - T, H - 0.5);
  cap("surround", q.x0 - far, q.z1 + T, q.x1 + far, q.z1 + far, H - 0.5);
  cap("surround", q.x0 - far, q.z0 - T, q.x0 - T, q.z1 + T, H - 0.5);
  cap("surround", q.x1 + T, q.z0 - T, q.x1 + far, q.z1 + T, H - 0.5);
  out.add(caps);
  return { group: out };
}
