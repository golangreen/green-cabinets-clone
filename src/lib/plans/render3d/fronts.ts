// Price my plans 3D: how a cabinet's face splits into doors, drawers and panels (pure).
//
// Coordinates are local to the piece, facing it: x from its left edge (0) to
// its width, y from its bottom (0, the piece's elevation) to its height.
// Every front is inset half a reveal on each side, so neighbors show a 1/8 in
// gap, like full-overlay frameless cabinets.

import { isOvenTower, ovenZone } from "../ovenTower";
import type { AreaLayout, DoorStyle, Piece, PieceKind, Run } from "@plans/types.ts";

export const REVEAL = 0.125;
export const FRONT_T = 0.75;
export const TOE_BASE = 4.5;
export const TOE_SET = 3;

export type FrontType = "door" | "drawer" | "false" | "panel";

export interface FrontRect {
  x: number;
  y: number;
  w: number;
  h: number;
  type: FrontType;
  /** Doors only: the side the hinges are on. */
  hinge?: "left" | "right";
  /** Grain direction on the front: vertical on doors and panels, horizontal on drawers. */
  grain: "v" | "h";
}

export interface PieceLike {
  kind: PieceKind;
  width: number;
  height: number;
  doors: number;
  drawers: number;
  elevation: number;
  depth?: number;
  label?: string;
}

export interface SplitOpts {
  /** Toe kick height (0 for wall and floating pieces). */
  toe?: number;
  /** Blind corner: the hidden part on one side (inches), not covered by fronts; `filler` is the strip beside it (1.5 in default, 0 on a lazy susan). */
  blind?: { side: "left" | "right"; width: number; filler?: number };
}

/** Does this piece stand on a toe kick? */
export function hasToeKick(p: PieceLike): boolean {
  if (p.elevation > 0.5) return false;
  return ["base", "drawer-base", "sink-base", "corner-base", "tall", "vanity", "closet-hang", "closet-shelves", "closet-drawers", "bench", "filler"].includes(p.kind);
}

export function toeFor(p: PieceLike): number {
  if (!hasToeKick(p)) return 0;
  if (p.kind === "bench" || p.kind.startsWith("closet")) return TOE_SET;
  return p.height < 24 ? TOE_SET : TOE_BASE;
}

/** Drawer heights (bottom to top) that fill `h`: a shallow top drawer, deeper ones below. */
export function drawerHeights(h: number, n: number): number[] {
  if (n <= 0 || h <= 0) return [];
  if (n === 1) return [h];
  if (n === 2) return [h / 2, h / 2];
  const top = Math.min(6.5, h / n);
  const rest = (h - top) / (n - 1);
  return [...Array.from({ length: n - 1 }, () => rest), top];
}

/** Rows of a tall door stack: a taller lower door and a shorter upper one (bottom to top). */
export function tallRows(h: number, rows: number): number[] {
  if (rows <= 1) return [h];
  const lower = Math.min(h * 0.62, Math.max(h * 0.5, 56));
  if (rows === 2) return [lower, h - lower];
  const rest = (h - lower) / (rows - 1);
  return [lower, ...Array.from({ length: rows - 1 }, () => rest)];
}

/** Door columns for a width: two doors from 24 in up, never narrower than 9 in each. */
export function doorColumns(width: number, doors: number): number {
  if (doors <= 1 || width < 18) return 1;
  return width >= 24 ? 2 : 1;
}

function inset(x0: number, y0: number, x1: number, y1: number, type: FrontType, grain: "v" | "h", hinge?: "left" | "right"): FrontRect {
  const r = REVEAL / 2;
  return { x: x0 + r, y: y0 + r, w: Math.max(0.25, x1 - x0 - REVEAL), h: Math.max(0.25, y1 - y0 - REVEAL), type, grain, hinge };
}

/** Doors side by side across [x0, x1] x [y0, y1]. */
function doorRow(x0: number, x1: number, y0: number, y1: number, cols: number): FrontRect[] {
  if (cols <= 1) return [inset(x0, y0, x1, y1, "door", "v", "left")];
  const out: FrontRect[] = [];
  const w = (x1 - x0) / cols;
  for (let i = 0; i < cols; i++) out.push(inset(x0 + i * w, y0, x0 + (i + 1) * w, y1, "door", "v", i < cols / 2 ? "left" : "right"));
  return out;
}

function drawerStack(x0: number, x1: number, y0: number, y1: number, n: number, type: FrontType = "drawer"): FrontRect[] {
  const hs = drawerHeights(y1 - y0, n);
  const out: FrontRect[] = [];
  let y = y0;
  for (const h of hs) {
    out.push(inset(x0, y, x1, y + h, type, "h"));
    y += h;
  }
  return out;
}

/** Split a piece's face into fronts. Open pieces (shelves, hanging) return []. */
export function splitFronts(p: PieceLike, opts: SplitOpts = {}): FrontRect[] {
  const toe = opts.toe ?? toeFor(p);
  let x0 = 0;
  let x1 = p.width;
  if (opts.blind && opts.blind.width > 0 && opts.blind.width < p.width - 6) {
    const f = opts.blind.filler ?? 1.5;
    if (opts.blind.side === "left") x0 = opts.blind.width + f;
    else x1 = p.width - opts.blind.width - f;
  }
  const y0 = toe;
  const y1 = p.height;
  const H = y1 - y0;
  switch (p.kind) {
    case "drawer-base":
      return drawerStack(x0, x1, y0, y1, Math.max(1, p.drawers || 3));
    case "sink-base": {
      const top = Math.min(6.5, H * 0.22);
      return [inset(x0, y1 - top, x1, y1, "false", "h"), ...doorRow(x0, x1, y0, y1 - top, doorColumns(x1 - x0, p.doors || 2))];
    }
    case "base":
    case "corner-base": {
      if ((p.drawers || 0) >= 1 && H > 16) {
        const top = Math.min(6.5, H * 0.22);
        return [inset(x0, y1 - top, x1, y1, "drawer", "h"), ...doorRow(x0, x1, y0, y1 - top, doorColumns(x1 - x0, p.doors || 1))];
      }
      if ((p.doors || 0) === 0 && (p.drawers || 0) > 0) return drawerStack(x0, x1, y0, y1, p.drawers);
      return doorRow(x0, x1, y0, y1, doorColumns(x1 - x0, p.doors || 1));
    }
    case "vanity": {
      if ((p.doors || 0) === 0) return drawerStack(x0, x1, y0, y1, Math.max(1, p.drawers || 2));
      if ((p.drawers || 0) >= 1 && H > 16) {
        const top = Math.min(6.5, H * 0.24);
        return [inset(x0, y1 - top, x1, y1, "drawer", "h"), ...doorRow(x0, x1, y0, y1 - top, doorColumns(x1 - x0, p.doors))];
      }
      return doorRow(x0, x1, y0, y1, doorColumns(x1 - x0, p.doors));
    }
    case "wall":
    case "corner-wall": {
      const cols = doorColumns(x1 - x0, p.doors || 1);
      if (H > 44 && (p.doors || 0) >= 3) {
        // stacked wall cabinet: tall lower doors, short upper ones
        const lower = H * 0.7;
        return [...doorRow(x0, x1, y0, y0 + lower, cols), ...doorRow(x0, x1, y0 + lower, y1, cols)];
      }
      return doorRow(x0, x1, y0, y1, cols);
    }
    case "tall": {
      if (isOvenTower(p)) {
        const { from, to } = ovenZone(p.height);
        return [...drawerStack(x0, x1, y0, from, Math.max(1, p.drawers)), ...(y1 - to > 6 ? doorRow(x0, x1, to, y1, doorColumns(x1 - x0, p.doors || 2)) : [])];
      }
      const doors = Math.max(1, p.doors || 2);
      const rows = doors >= 3 || H > 80 ? 2 : 1;
      const cols = doorColumns(x1 - x0, Math.ceil(doors / rows)) > 1 && (x1 - x0) / 2 >= 15 ? 2 : 1;
      const out: FrontRect[] = [];
      let y = y0;
      for (const h of tallRows(H, rows)) {
        out.push(...doorRow(x0, x1, y, y + h, cols));
        y += h;
      }
      return out;
    }
    case "closet-drawers": {
      const n = Math.max(1, p.drawers || 4);
      const top = Math.min(y1, y0 + n * 8.5);
      return drawerStack(x0, x1, y0, top, n);
    }
    case "closet-hang":
    case "closet-shelves":
      return (p.doors || 0) > 0 ? doorRow(x0, x1, y0, y1, doorColumns(x1 - x0, p.doors)) : [];
    case "bench":
      return (p.drawers || 0) > 0 ? drawerStack(x0, x1, y0, y1 - 1, p.drawers) : [inset(x0, y0, x1, y1 - 1, "panel", "h")];
    case "desk":
      // kneehole: a shallow pencil drawer under the top
      return [inset(x0, y1 - 4.5, x1, y1, "drawer", "h")];
    case "filler":
    case "end-panel":
    case "panel":
    case "bar-front":
      return [inset(x0, y0, x1, y1, "panel", "v")];
    default:
      return [];
  }
}

/** Shaker frame width for a style and front size (0 = slab). Small drawer fronts stay slab. */
export function frameWidth(style: DoorStyle, w: number, h: number): number {
  if (style === "slab") return 0;
  const want = style === "shaker" ? 2.5 : 1;
  const minSide = Math.min(w, h);
  if (style === "shaker" && minSide < 7.5) return 0;
  if (minSide < 4) return 0;
  return Math.min(want, minSide * 0.22);
}

/** A pull's center sits at least this far inside its door's edge (the bar never hangs over a seam or a run end). */
export const PULL_INSET = 2.25;

/**
 * Single doors at a run end or a corner hinge on that side, so their pull sits
 * toward the middle of the run: no pulls crowding an inside corner or reading
 * as hanging off an open end. Rows with two doors keep their pair. Returns a copy.
 */
export function hingeToward(list: FrontRect[], side: "left" | "right"): FrontRect[] {
  const doors = list.filter((f) => f.type === "door");
  return list.map((f) => {
    if (f.type !== "door") return f;
    const row = doors.filter((d) => Math.abs(d.y - f.y) < 0.5 && Math.abs(d.h - f.h) < 0.5);
    return row.length === 1 ? { ...f, hinge: side } : f;
  });
}

export interface PullSpec {
  /** Center of the pull on the front, front-local (x from the left edge, y from the bottom). */
  x: number;
  y: number;
  /** Bar along the front's width (h) or height (v). */
  along: "h" | "v";
  /** Bar length in inches. */
  length: number;
}

/**
 * Where the handle goes. Base doors: vertical bar near the top on the opening
 * side; wall doors: near the bottom; tall doors: at counter height; drawers:
 * centered horizontal bar.
 */
export function pullFor(f: FrontRect, piece: { kind: PieceKind; elevation: number; height: number }): PullSpec | null {
  if (f.type === "panel" || f.type === "false") return null;
  if (f.type === "drawer") {
    const length = Math.max(3.5, Math.min(f.w >= 30 ? 12 : 8, f.w * 0.42, f.w - 2 * PULL_INSET));
    return { x: f.w / 2, y: f.h > 9 ? f.h - 2.5 : f.h / 2, along: "h", length };
  }
  const inset = Math.min(PULL_INSET, f.w / 2);
  const edge = f.hinge === "right" ? inset : f.w - inset;
  const length = Math.max(3.5, Math.min(f.h * 0.42, f.h > 40 ? 12 : 6));
  const absBottom = piece.elevation + f.y;
  if (piece.elevation >= 30) return { x: edge, y: Math.min(f.h - 2, length / 2 + 2.2), along: "v", length }; // wall: bottom
  // a door that starts over drawers or another door: reached from below
  if (absBottom > 40 || (absBottom > 20 && f.h <= 62)) return { x: edge, y: Math.min(f.h - length / 2 - 2, length / 2 + 2.2), along: "v", length }; // upper tall door
  if (f.h > 50) {
    // tall lower door: pull at about counter height
    const y = Math.min(f.h - length / 2 - 2, Math.max(length / 2 + 2, 38 - absBottom));
    return { x: edge, y, along: "v", length };
  }
  return { x: edge, y: f.h - length / 2 - 2.2, along: "v", length }; // base: top corner
}

/**
 * Single or double hanging for an open closet section, the same in the 3D view and the
 * drawings: the layout's own `hang` field when it sets one, else every second hanging
 * section of a run is double when the closet is tall enough for two rods.
 */
export function hangOf(layout: Pick<AreaLayout, "kind">, run: Pick<Run, "pieces">, p: Piece): "single" | "double" {
  const field = (p as Piece & { hang?: "single" | "double" }).hang;
  if (field) return field === "double" && p.height >= 60 ? "double" : "single";
  const sections = [...run.pieces].sort((a, b) => a.x - b.x).filter((q) => q.kind.startsWith("closet") || (layout.kind === "closet" && q.kind === "filler"));
  return sections.indexOf(p) % 2 === 1 && p.height >= 78 ? "double" : "single";
}

/** Rod heights (from the section's floor) for a hanging section: the 3D view and the drawings use these. */
export function rodHeights(height: number, hang: "single" | "double"): number[] {
  return hang === "double" ? [height - 15, (height - 15) / 2 + 4] : [height - 15];
}
