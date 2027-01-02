// Price my plans drawings: the front view (elevation) of one run.
//
// Looking at the run from the room: x runs left to right from the run's start
// (layout.ts measures piece x the same way), z is the height above the floor.
// Drawn in output px; text keeps a fixed size so it stays legible.

import { AREA_WORDS, DEFAULT_MATERIALS } from "@plans/catalog.ts";
import { closetSide, deskLegs, hingeSide } from "@plans/layout.ts";
import { splashCells, splashShown } from "@plans/splash.ts";
import { openSides, standsThrough, stoveAt } from "@plans/spans.ts";
import type { Area, AreaLayout, DoorStyle, Materials, Piece, Run } from "@plans/types.ts";
import { isOvenTower, ovenZone } from "../ovenTower";
import { formatFtIn, formatIn, formatSize } from "./format";
import { chainSegs, mergeSlivers, sinkOver, type Drawing } from "./plan";
import {
  PALETTES,
  Sheet,
  chainDim,
  fontScale,
  line,
  n,
  nextId,
  rect,
  textBox,
  textWidth,
  wrapSvg,
  wrapText,
  warnBand,
  fitWarning,
  type Box,
  type DimStyle,
  type Frame,
  type Palette,
  type TextSpec,
  type Theme,
} from "./svg";
import { APPLIANCE_WORDS, drawingTitle, hardwareHex, materialNote, plainLabel, runLetter, runTitle, type LabelMode } from "./words";
import { cornerWallDoors } from "../render3d/corner";
import { counterSegments, type SinkCut } from "../render3d/counters";
import { REVEAL, TOE_SET, doorColumns, hingeToward, pullFor, splitFronts } from "../render3d/fronts";
import { tallFronts } from "../render3d/doors";

export interface ElevationOptions {
  theme?: Theme;
  materials?: Materials;
  width?: number;
  /** The area the layout came from: sink count, paneling style, media wall. Optional. */
  area?: Area;
  /** Title over the drawing. Default: "Wall A", "Island" ... false hides the title block. */
  title?: string | false;
  /** "shop" codes (SB36, DB21) for the owner, or "plain" words (Sink, Drawers 21 in) for customers. Default "shop". */
  labels?: LabelMode;
}

const UPPER_MIN_ELEVATION = 12;
/** Inches written into the drawing for tests and tools (data-shelf, data-rod ...). */
const mark = (v: number) => Math.round(v * 100) / 100;

function isFloor(p: Piece): boolean {
  return p.kind === "vanity" || p.elevation < UPPER_MIN_ELEVATION;
}

function toeFor(layout: AreaLayout, p: Piece): number {
  if (p.elevation > 0.01) return 0;
  if (p.appliance) return 0;
  switch (p.kind) {
    case "closet-hang":
    case "closet-shelves":
    case "closet-drawers":
    case "bench":
      // the 3D view's closet and bench kick
      return TOE_SET;
    case "panel":
    case "desk":
      return 0;
    case "filler":
      // a closet filler is a strip down to the floor
      return layout.kind === "closet" ? 0 : 4.5;
    default:
      return 4.5;
  }
}

export function elevationDrawing(layout: AreaLayout, runIndex: number, opts: ElevationOptions = {}): Drawing {
  const theme: Theme = opts.theme === "dark" ? "dark" : "light";
  const pal = PALETTES[theme];
  const W = Math.max(280, Math.round(opts.width || 800));
  const k = fontScale(W);
  const pad = Math.round(14 * k);
  const run = layout.runs[runIndex];
  const hatchId = nextId("gceh");
  const defs =
    `<pattern id="${hatchId}" patternUnits="userSpaceOnUse" width="5" height="5" patternTransform="rotate(45)">` +
    `<rect width="5" height="5" fill="${pal.wall}"/><line x1="0" y1="0" x2="0" y2="5" stroke="${pal.hatch}" stroke-width="0.9"/></pattern>`;
  if (!run) {
    const sh = new Sheet();
    sh.text({ x: W / 2, y: 40, text: "Nothing to draw yet", size: 12 * k, fill: pal.ink2 });
    const { svg, height } = wrapSvg(sh, W, pal, { pad, title: "Front view", defs, cx: W / 2 });
    return { svg, width: W, height, texts: sh.texts };
  }

  const tops = run.pieces.map((p) => p.elevation + p.height);
  const pieceTop = Math.max(36, ...tops);
  // a hood's pipe ends at the ceiling, however high
  const showCeiling = !run.island && layout.ceiling > 0 && layout.ceiling >= pieceTop && (layout.ceiling - pieceTop <= 18 || run.pieces.some((p) => p.kind === "hood"));
  const cuts = counterSegments(layout).filter((g) => g.run === runIndex).flatMap((g) => g.sinks);
  const sinks = cuts.length ? cuts.map((c) => c.cx) : sinkCenters(layout, run, opts.area);
  const counterTop = counterTopOf(run);
  const zTop = Math.max(pieceTop, showCeiling ? layout.ceiling : 0, sinks.length && counterTop ? counterTop + 14 : 0);
  const xs = run.pieces.flatMap((p) => [p.x, p.x + p.width]);
  const xmin = Math.min(0, ...xs, run.finishedEnds.includes("start") ? -2.5 : 0);
  const xmax = Math.max(run.length, ...xs, run.finishedEnds.includes("end") ? run.length + 2.5 : run.length);

  const maxDrawH = Math.max(220, W * 0.6);
  let sc = Math.min(14 * k, (W - 2 * pad - 90 * k) / (xmax - xmin), maxDrawH / zTop);
  let built = drawElevation(layout, run, runIndex, sc, pal, k, hatchId, opts, { xmin, xmax, zTop, showCeiling, sinks, counterTop, cuts });
  for (let it = 0; it < 4; it++) {
    const cw = built.sheet.x1 - built.sheet.x0;
    const gw = (xmax - xmin) * sc;
    const fixed = cw - gw;
    const target = Math.max(0.5, Math.min(14 * k, ((W - 2 * pad - fixed) / (xmax - xmin)), maxDrawH / zTop));
    if (cw <= W - 2 * pad + 0.5 && Math.abs(target - sc) / sc < 0.02) break;
    sc = cw <= W - 2 * pad + 0.5 ? Math.min(target, sc * 1.2) : target * (it >= 1 ? 0.97 : 1);
    built = drawElevation(layout, run, runIndex, sc, pal, k, hatchId, opts, { xmin, xmax, zTop, showCeiling, sinks, counterTop, cuts });
  }
  const sh = built.sheet;
  const cx = (sh.x0 + sh.x1) / 2;
  const left = cx - (W / 2 - pad);
  const avail = W - 2 * pad;

  const title = opts.title === false ? null : opts.title || runTitle(layout, runIndex);
  if (title) {
    const top = sh.y0 - 14 * k;
    const r = 10 * k;
    const ty = top - 30 * k;
    sh.push(`<circle cx="${n(left + r)}" cy="${n(ty)}" r="${n(r)}" fill="${pal.accent}"/>`);
    sh.text({ x: left + r, y: ty, text: runLetter(runIndex), size: 11 * k, bold: true, fill: pal.onAccent });
    sh.text({ x: left + 2 * r + 8 * k, y: ty, text: title, size: 13 * k, bold: true, fill: pal.ink, anchor: "start" });
    sh.text({ x: left, y: ty + 21 * k, text: "Front view. Sizes in feet and inches.", size: 10 * k, fill: pal.ink2, anchor: "start" });
  }
  warnBand(sh, fitWarning(layout), left, avail, pal, k);
  let noteY = sh.y1 + 12 * k;
  if (opts.materials) {
    const note = materialNote(layout, opts.materials, opts.area);
    for (const l of wrapText(note, 11 * k, avail)) {
      noteY += 15 * k;
      sh.text({ x: left, y: noteY, text: l, size: 11 * k, fill: pal.ink, anchor: "start" });
    }
  }
  // plain words shorten "Dishwasher" to "DW" where it does not fit: the drawing says so itself (on paper too)
  if (opts.labels === "plain" && sh.texts.some((t) => t.text === "DW")) {
    noteY += 15 * k;
    sh.text({ x: left, y: noteY, text: "DW is the dishwasher.", size: 10 * k, fill: pal.ink2, anchor: "start" });
  }
  const areaName = opts.area?.name || AREA_WORDS[layout.kind]?.one || "Area";
  const { svg, height } = wrapSvg(sh, W, pal, { pad, title: `${drawingTitle(areaName, runTitle(layout, runIndex))}, front view`, defs, cx });
  return { svg, width: W, height, texts: sh.texts };
}

function counterTopOf(run: Run): number {
  if (!run.counter) return 0;
  const under = run.pieces.filter((p) => isFloor(p) && !p.appliance && p.kind !== "tall" && p.x < run.counter!.to - 0.01 && p.x + p.width > run.counter!.from + 0.01);
  const top = under.length ? Math.max(...under.map((p) => p.elevation + p.height)) : 34.5;
  return top + 1.5;
}

function sinkCenters(layout: AreaLayout, run: Run, area?: Area): number[] {
  if (layout.kind === "vanity") {
    const sinks = area?.kind === "vanity" && area.vanity?.sinks ? area.vanity.sinks : run.length >= 60 ? 2 : 1;
    return sinks === 2 ? [run.length / 4, (run.length * 3) / 4] : [run.length / 2];
  }
  return run.pieces.filter((p) => p.kind === "sink-base").map((p) => p.x + p.width / 2);
}

interface Extent {
  xmin: number;
  xmax: number;
  zTop: number;
  showCeiling: boolean;
  sinks: number[];
  counterTop: number;
  /** The sink bowls as the 3D view cuts them (same widths). */
  cuts: SinkCut[];
}

function drawElevation(
  layout: AreaLayout,
  run: Run,
  runIndex: number,
  sc: number,
  pal: Palette,
  k: number,
  hatchId: string,
  opts: ElevationOptions,
  ext: Extent,
): { sheet: Sheet } {
  const sh = new Sheet();
  const X = (x: number) => x * sc;
  const Y = (z: number) => -z * sc;
  const lw = 1;
  const door: DoorStyle = opts.materials?.door || "slab";
  const hw = hardwareHex(opts.materials);
  const F = { label: 9.5 * k, word: 9 * k, dim: 10 * k };
  const floorPieces = run.pieces.filter(isFloor).sort((a, b) => a.x - b.x);
  const upperPieces = run.pieces.filter((p) => !isFloor(p)).sort((a, b) => a.x - b.x);
  const L = run.length;
  const fill = pal.fill;
  const pullW = Math.max(0.6, 1.8 / sc);

  const box = (x: number, z0: number, w: number, h: number, attrs: string) => {
    sh.push(rect(X(x), Y(z0 + h), w * sc, h * sc, attrs));
    sh.extend(X(x), Y(z0 + h), X(x + w), Y(z0));
  };

  const pull = (cx: number, cz: number, len: number, vertical: boolean) => {
    if (!hw) return;
    const w = vertical ? pullW : len;
    const h = vertical ? len : pullW;
    sh.push(rect(X(cx - w / 2), Y(cz + h / 2), w * sc, h * sc, `data-pull="${mark(cx)},${mark(cz)}" rx="${n(Math.min(w, h) * sc * 0.5)}" fill="${hw}" stroke="${pal.ink}" stroke-width="0.5"`));
    // labels keep clear of every pull
    sh.blocks.push({ x0: X(cx - w / 2) - 1, y0: Y(cz + h / 2) - 1, x1: X(cx + w / 2) + 1, y1: Y(cz - h / 2) + 1 });
  };

  /** One door or drawer front with the chosen door style. */
  const front = (x: number, z0: number, w: number, h: number, style: DoorStyle | "plain" = door) => {
    const rv = Math.max(0.0625, 0.7 / sc);
    const fx = x + rv;
    const fz = z0 + rv;
    const fw = w - 2 * rv;
    const fh = h - 2 * rv;
    if (fw <= 0 || fh <= 0) return;
    box(fx, fz, fw, fh, `fill="${fill}" stroke="${pal.ink}" stroke-width="${lw}"`);
    if (style === "shaker" || style === "slim-shaker") {
      let stile = style === "shaker" ? 2.25 : 1;
      if (stile * sc < 2) stile = 2 / sc;
      if (fw - 2 * stile >= 2.5 && fh - 2 * stile >= 2.5 && fw * sc >= 12 && fh * sc >= 9) {
        box(fx + stile, fz + stile, fw - 2 * stile, fh - 2 * stile, `fill="none" stroke="${pal.ink2}" stroke-width="0.8"`);
      }
    }
  };

  /** Pull for a door: on the side toward the run's middle unless told. */
  const doorPull = (x: number, w: number, z0: number, h: number, where: "top" | "bottom" | number, side: "left" | "right") => {
    const len = Math.min(h * 0.5, where === "top" || where === "bottom" ? 5 : 10);
    const px = side === "right" ? x + w - 2.25 : x + 2.25;
    let cz: number;
    if (where === "top") cz = z0 + h - 2.5 - len / 2;
    else if (where === "bottom") cz = z0 + 2.5 + len / 2;
    else cz = Math.min(z0 + h - len / 2 - 2, Math.max(z0 + len / 2 + 2, where));
    pull(px, cz, len, true);
  };

  const sideToward = (p: Piece): "left" | "right" => (hingeSide(run, p) === "left" ? "right" : "left");

  /** A row of doors across [x, x+w] from z0 to z0+h, with pulls. */
  const doors = (p: Piece, x: number, w: number, z0: number, h: number, count: number, where: "top" | "bottom" | number) => {
    const c = Math.max(1, count);
    const dw = w / c;
    for (let i = 0; i < c; i++) {
      const dx = x + i * dw;
      front(dx, z0, dw, h);
      const side: "left" | "right" = c === 1 ? sideToward(p) : i < c / 2 ? "right" : "left";
      doorPull(dx, dw, z0, h, where, side);
    }
  };

  const drawers = (x: number, w: number, z0: number, h: number, count: number) => {
    const shares = count === 3 ? [0.42, 0.33, 0.25] : Array.from({ length: count }, () => 1 / count);
    let z = z0;
    for (const s of shares) {
      const dh = h * s;
      front(x, z, w, dh);
      pull(x + w / 2, z + dh - Math.min(dh / 2, 3), Math.min(w * 0.42, 10), false);
      z += dh;
    }
  };

  const hatch = (x: number, z0: number, w: number, h: number) => box(x, z0, w, h, `fill="url(#${hatchId})" stroke="${pal.ink2}" stroke-width="0.8"`);

  // ------------------------------------------------ backdrop: the stone on the wall, window, ceiling
  const win = layout.window?.run === runIndex ? layout.window : undefined;
  // bare floor the plan leaves between the cabinets
  const bare = (run.gaps || []).map(([a, b]) => ({ x: a, width: b - a }));
  const uppers = upperPieces.filter((p) => p.kind !== "hood");
  const upperBottom = uppers.reduce((m, p) => Math.min(m, p.elevation), Infinity);
  // exactly the stone that is priced (splash.ts); without materials the drawing shows the standard strip
  const splash = splashShown(opts.materials ?? DEFAULT_MATERIALS, layout.kind);
  const stone = splashCells(layout, runIndex, splash);
  for (const c of stone) {
    box(c.x0, c.y0, c.x1 - c.x0, c.y1 - c.y0, `data-splash="${splash}" fill="${pal.splash}" stroke="${pal.faint}" stroke-width="0.7"`);
  }
  if (stone.length) {
    // a quiet word in the widest clear stretch, beside the window and the faucets
    const text = splash === "full" ? "Stone" : "4 in stone";
    const room = Number.isFinite(upperBottom) ? upperBottom : ext.counterTop + 18;
    const low = splash === "full" ? ext.counterTop : stone[0].y1;
    const spans = stone.filter((c) => splash === "low" || c.y1 >= Math.min(room, 50)).flatMap((c): Array<[number, number]> => (win ? [[c.x0, Math.min(c.x1, win.from)], [Math.max(c.x0, win.to), c.x1]] : [[c.x0, c.x1]]));
    const widest = spans.sort((p, q) => q[1] - q[0] - (p[1] - p[0]))[0];
    if (widest && widest[1] > widest[0]) {
      let cx = (widest[0] + widest[1]) / 2;
      if (ext.sinks.some((f) => Math.abs(f - cx) < 10)) cx = widest[0] + (widest[1] - widest[0]) * 0.22;
      const t: TextSpec = { x: X(cx), y: Y((low + room) / 2), text, size: F.word, fill: pal.faint, italic: true };
      const b = textBox(t);
      if (b.x0 > X(widest[0]) && b.x1 < X(widest[1]) && (room - low) * sc > F.word * 1.6) sh.text(t);
    }
  }
  // the window over the counter (no wall cabinets there)
  if (win) {
    const w = win.to - win.from;
    const h = win.head - win.sill;
    box(win.from, win.sill, w, h, `fill="${pal.bg}" stroke="${pal.ink}" stroke-width="${n(lw * 1.2)}"`);
    box(win.from + 2, win.sill + 2, w - 4, h - 4, `fill="none" stroke="${pal.ink2}" stroke-width="0.8"`);
    sh.push(line(X(win.from + 2), Y(win.sill + h / 2), X(win.to - 2), Y(win.sill + h / 2), pal.ink2, 0.8));
    const t: TextSpec = { x: X(win.from + w / 2), y: Y(win.sill + h * 0.72), text: "Window", size: F.word, fill: pal.ink2, halo: pal.bg };
    if (textWidth(t.text, t.size) + 4 < (w - 4) * sc) sh.text(t);
  }
  if (ext.showCeiling) {
    const y = Y(layout.ceiling);
    sh.push(line(X(ext.xmin) - 10 * k, y, X(ext.xmax) + 10 * k, y, pal.faint, 0.9, `stroke-dasharray="10 3 2 3"`));
    sh.extend(X(ext.xmin) - 10 * k, y, X(ext.xmax) + 10 * k, y);
  }

  // ------------------------------------------------ corner zones (where the next run turns the corner)
  const baseTop = ext.counterTop ? ext.counterTop - 1.5 : 34.5;
  if (!run.island && run.counter && layout.kind !== "vanity") {
    const segs = chainSegs(floorPieces, L);
    const covered = (a: number, b: number) => floorPieces.some((p) => p.x < b - 0.1 && p.x + p.width > a + 0.1);
    for (const s of segs) {
      if (covered(s.a, s.b)) continue;
      if (s.b - s.a >= 6 && (s.a <= 0.1 || s.b >= L - 0.1)) hatch(s.a, 0, s.b - s.a, baseTop);
    }
  }
  if (layout.kind === "closet") {
    const segs = chainSegs(floorPieces, L);
    for (const s of segs) {
      const covered = floorPieces.some((p) => p.x < s.b - 0.1 && p.x + p.width > s.a + 0.1);
      if (!covered && s.b - s.a >= 6) hatch(s.a, 0, s.b - s.a, Math.max(...floorPieces.map((p) => p.height), 84));
    }
  }

  // ------------------------------------------------ pieces
  const labels: Array<{ p: Piece; zone: [number, number, number, number]; halo: string; words?: string }> = [];
  const panelStyle = opts.area?.kind === "paneling" ? opts.area.paneling?.style || "flat" : "flat";

  for (const p of [...floorPieces, ...upperPieces]) {
    const x = p.x;
    const w = p.width;
    const z0 = p.elevation;
    const h = p.height;
    const toe = toeFor(layout, p);
    const zb = z0 + toe;
    const zt = z0 + h;
    if (toe > 0) {
      box(x, z0, w, toe, `fill="${pal.toe}" stroke="${pal.ink2}" stroke-width="0.6"`);
    }
    switch (p.kind) {
      case "range":
        drawRange(p);
        labels.push({ p, zone: [x + 3, 9, w - 6, 13], halo: pal.toe, words: APPLIANCE_WORDS.range });
        break;
      case "fridge":
        drawFridge(p);
        labels.push({ p, zone: [x + 1.5, 30, w / 2 - 5, h - 34], halo: pal.appliance, words: APPLIANCE_WORDS.fridge });
        break;
      case "dishwasher":
        box(x, 0, w, h, `fill="${pal.appliance}" stroke="${pal.ink}" stroke-width="${lw}"`);
        box(x, 0, w, 4.5, `fill="${pal.toe}" stroke="${pal.ink2}" stroke-width="0.6"`);
        sh.push(line(X(x), Y(h - 4), X(x + w), Y(h - 4), pal.ink2, 0.8));
        box(x + 3, h - 6.4, w - 6, 0.9, `rx="${n(0.45 * sc)}" fill="${pal.ink2}" stroke="none"`);
        labels.push({ p, zone: [x + 1, 6, w - 2, h - 13], halo: pal.appliance, words: APPLIANCE_WORDS.dishwasher });
        break;
      case "hood":
        drawHood(p);
        break;
      case "corner-base": {
        const blind = Math.min(24, Math.max(0, w - 9));
        const atStart = p.x <= 0.5;
        const atEnd = p.x + p.width >= L - 0.5;
        if (blind > 0 && (atStart || atEnd) && !run.island) {
          const bx = atStart ? x : x + w - blind;
          const vx = atStart ? x + blind : x;
          hatch(bx, 0, blind, zt);
          const vw = w - blind;
          // a lazy susan leaf is one tall door; a blind corner has a drawer over its door
          const dTop = /^LS/i.test(p.label) ? 0 : Math.min(6, (zt - zb) * 0.22);
          if (dTop > 0) {
            front(vx, zt - dTop, vw, dTop);
            pull(vx + vw / 2, zt - dTop / 2, Math.min(vw * 0.42, 8), false);
          }
          front(vx, zb, vw, zt - zb - dTop);
          doorPull(vx, vw, zb, zt - zb - dTop, "top", atStart ? "right" : "left");
          labels.push({ p, zone: [vx, zb, vw, zt - zb - dTop - 8], halo: fill });
        } else {
          baseFronts(p, zb, zt);
        }
        break;
      }
      case "closet-hang":
      case "closet-shelves":
      case "closet-drawers":
        drawCloset(p, zb, zt);
        break;
      case "panel":
        drawPanel(p);
        labels.push({ p, zone: [x, 5, w, Math.min(h - 7, 30)], halo: fill });
        break;
      case "bookcase":
        drawShelves(p);
        break;
      case "wall":
      case "corner-wall":
        box(x, z0, w, h, `fill="${fill}" stroke="${pal.ink}" stroke-width="${lw}"`);
        doors(p, x, w, z0, h, Math.max(1, cornerWallDoors(layout, run, p)), "bottom");
        // above the pulls (they sit near the bottom of wall doors)
        labels.push({ p, zone: [x, z0 + 9, w, h - 11], halo: fill });
        break;
      case "tall": {
        box(x, zb, w, zt - zb, `fill="${fill}" stroke="${pal.ink}" stroke-width="${lw}"`);
        if (isOvenTower(p)) {
          const o = ovenZone(h);
          drawers(x, w, zb, z0 + o.from - zb, Math.max(1, p.drawers));
          box(x + 0.6, z0 + o.from + 0.3, w - 1.2, o.to - o.from - 0.6, `fill="${pal.appliance}" stroke="${pal.ink}" stroke-width="${lw}"`);
          box(x + 3.5, z0 + o.from + 4, w - 7, o.to - o.from - 14, `fill="${pal.toe}" stroke="${pal.ink2}" stroke-width="0.6"`);
          box(x + 3, z0 + o.to - 7.6, w - 6, 0.9, `rx="${n(0.45 * sc)}" fill="${pal.ink2}" stroke="none"`);
          sh.push(line(X(x + 0.6), Y(z0 + o.to - 5), X(x + w - 0.6), Y(z0 + o.to - 5), pal.ink2, 0.8));
          if (zt - z0 - o.to > 6) doors(p, x, w, z0 + o.to, zt - z0 - o.to, Math.max(1, p.doors), "bottom");
          labels.push({ p, zone: [x + 3.5, z0 + o.from + 4, w - 7, o.to - o.from - 14], halo: pal.toe, words: "Oven" });
          break;
        }
        // the same doors and handles as in the 3D view
        for (const f of hingeToward(tallFronts(p, toe), hingeSide(run, p))) {
          front(x + f.x - REVEAL / 2, z0 + f.y - REVEAL / 2, f.w + REVEAL, f.h + REVEAL);
          const pl = pullFor(f, p);
          if (pl) pull(x + f.x + pl.x, z0 + f.y + pl.y, pl.length, true);
        }
        labels.push({ p, zone: [x, zb + 4, w, 24], halo: fill });
        break;
      }
      case "filler":
      case "end-panel":
        front(x, zb, w, zt - zb, "plain");
        break;
      case "desk": {
        const dh = Math.min(5, h * 0.2);
        front(x, zt - dh, w, dh);
        pull(x + w / 2, zt - dh / 2, Math.min(w * 0.4, 8), false);
        sh.extend(X(x), Y(zt), X(x + w), Y(0));
        labels.push({ p, zone: [x, 4, w, zt - dh - 6], halo: pal.bg });
        break;
      }
      default:
        baseFronts(p, zb, zt);
    }
  }

  function baseFronts(p: Piece, zb: number, zt: number) {
    const x = p.x;
    const w = p.width;
    const h = zt - zb;
    // the lazy susan's second leaf: one tall door, no drawer, no pull (one pull on the pair)
    if (/^LS/i.test(p.label) && p.kind === "base") {
      box(x, zb, w, h, `fill="${fill}" stroke="${pal.ink}" stroke-width="${lw}"`);
      front(x, zb, w, h);
      labels.push({ p, zone: [x, zb + 2, w, h - 10], halo: fill });
      return;
    }
    const D = p.doors;
    const N = p.drawers;
    box(x, zb, w, h, `fill="${fill}" stroke="${pal.ink}" stroke-width="${lw}"`);
    if (D === 0 && N === 0) {
      front(x, zb, w, h, "plain");
      return;
    }
    if (D === 0) {
      drawers(x, w, zb, h, N);
      const first = N === 3 ? h * 0.42 : h / N;
      labels.push({ p, zone: [x, zb + 1, w, Math.max(4, first - Math.min(first / 2, 3) - 2.5)], halo: fill });
      return;
    }
    let top = 0;
    if (p.kind === "sink-base" || p.fixedFront) {
      // the bowl is behind it: a front that does not open, no handle
      top = Math.min(6.5, h * 0.22);
      sh.push('<g data-fixed="1">');
      front(x, zt - top, w, top);
      sh.push("</g>");
    } else if (N > 0) {
      top = Math.min(6.5, h * 0.22);
      const per = N === 1 ? 1 : Math.min(N, D);
      const dw = w / per;
      for (let i = 0; i < per; i++) {
        front(x + i * dw, zt - top, dw, top);
        pull(x + i * dw + dw / 2, zt - top / 2, Math.min(dw * 0.42, 8), false);
      }
    }
    doors(p, x, w, zb, h - top, D, "top");
    labels.push({ p, zone: [x, zb + 2, w, h - top - 10], halo: fill });
  }

  function drawRange(p: Piece) {
    const { x, width: w, height: h } = p;
    box(x, 0, w, h, `fill="${pal.appliance}" stroke="${pal.ink}" stroke-width="${lw}"`);
    box(x + 0.5, 0, w - 1, 4, `fill="${pal.toe}" stroke="none"`);
    box(x + 1.5, 5, w - 3, 21.5, `fill="${pal.appliance}" stroke="${pal.ink}" stroke-width="0.9"`);
    box(x + 4, 8.5, w - 8, 14, `rx="${n(1.2 * sc)}" fill="${pal.toe}" stroke="${pal.ink2}" stroke-width="0.8"`);
    box(x + 3, 24, w - 6, 0.9, `rx="${n(0.45 * sc)}" fill="${pal.ink2}" stroke="none"`);
    sh.push(line(X(x), Y(28), X(x + w), Y(28), pal.ink2, 0.8));
    const knobs = w >= 36 ? 6 : 5;
    for (let i = 0; i < knobs; i++) {
      const kx = x + (w * (i + 0.5)) / knobs;
      sh.push(`<circle cx="${n(X(kx))}" cy="${n(Y(31))}" r="${n(Math.max(1.2, 0.95 * sc))}" fill="none" stroke="${pal.ink2}" stroke-width="0.8"/>`);
    }
    box(x, h - 1.2, w, 1.2, `fill="${pal.ink2}" stroke="none"`);
  }

  function drawFridge(p: Piece) {
    const { x, width: w, height: h } = p;
    box(x, 0, w, h, `fill="${pal.appliance}" stroke="${pal.ink}" stroke-width="${lw}"`);
    const split = 27;
    sh.push(line(X(x), Y(split), X(x + w), Y(split), pal.ink, 0.9));
    sh.push(line(X(x + w / 2), Y(split), X(x + w / 2), Y(h), pal.ink, 0.9));
    box(x + w / 2 - 2.2, split + 10, 0.9, 22, `rx="${n(0.45 * sc)}" fill="${pal.ink2}" stroke="none"`);
    box(x + w / 2 + 1.3, split + 10, 0.9, 22, `rx="${n(0.45 * sc)}" fill="${pal.ink2}" stroke="none"`);
    box(x + w * 0.25, split - 3.5, w * 0.5, 0.9, `rx="${n(0.45 * sc)}" fill="${pal.ink2}" stroke="none"`);
  }

  function drawHood(p: Piece) {
    // keep the canopy clear of the wall cabinets next to it
    const left = uppers.filter((u) => u.x + u.width <= p.x + p.width / 2).reduce((m, u) => Math.max(m, u.x + u.width), -Infinity);
    const right = uppers.filter((u) => u.x >= p.x + p.width / 2).reduce((m, u) => Math.min(m, u.x), Infinity);
    const x0 = Math.max(p.x, Number.isFinite(left) ? left + 0.5 : p.x);
    const x1 = Math.min(p.x + p.width, Number.isFinite(right) ? right - 0.5 : p.x + p.width);
    const w = x1 - x0;
    const z0 = p.elevation;
    const z1 = p.elevation + p.height;
    // the pipe goes up to the ceiling, as in the 3D view
    const pipe = Math.max(z1, ext.showCeiling ? layout.ceiling : z1);
    const band = Math.min(3.5, p.height * 0.18);
    const neckZ = z0 + band + (z1 - z0 - band) * 0.42;
    const cw = Math.max(9, w * 0.4);
    const cx = (x0 + x1) / 2;
    box(x0, z0, w, band, `fill="${pal.appliance}" stroke="${pal.ink}" stroke-width="${lw}"`);
    const pts: Array<[number, number]> = [
      [X(x0), Y(z0 + band)],
      [X(x1), Y(z0 + band)],
      [X(cx + cw / 2), Y(neckZ)],
      [X(cx - cw / 2), Y(neckZ)],
    ];
    sh.push(`<polygon points="${pts.map(([a, b]) => `${n(a)},${n(b)}`).join(" ")}" fill="${pal.appliance}" stroke="${pal.ink}" stroke-width="${lw}"/>`);
    box(cx - cw / 2, neckZ, cw, pipe - neckZ, `data-pipe="${mark(pipe)}" fill="${pal.appliance}" stroke="${pal.ink}" stroke-width="${lw}"`);
    labels.push({ p, zone: [cx - cw / 2, neckZ + 1, cw, z1 - neckZ - 2], halo: pal.appliance, words: undefined });
  }

  function drawCloset(p: Piece, zb: number, zt: number) {
    const { x, width: w } = p;
    box(x, zb, w, zt - zb, `fill="${pal.splash}" stroke="${pal.ink}" stroke-width="${lw}"`);
    // a drawer section's drawers sit exactly where the 3D view puts them, doors or not
    const stack = p.kind === "closet-drawers" ? splitFronts(p, { toe: zb - p.elevation }).filter((f) => f.type === "drawer") : [];
    for (const f of stack) {
      const z = p.elevation + f.y - REVEAL / 2;
      const dh = f.h + REVEAL;
      front(x, z, w, dh);
      pull(x + w / 2, z + dh - Math.min(dh / 2, 3), Math.min(w * 0.42, 10), false);
    }
    const top = stack.length ? p.elevation + Math.max(...stack.map((f) => f.y + f.h)) + REVEAL / 2 : zb;
    if (p.doors > 0) {
      // doors over what is left, as in the 3D view
      doors(p, x, w, top, zt - top, doorColumns(w, p.doors), 42);
      labels.push({ p, zone: [x, top + (stack.length ? 14 : 6), w, 24], halo: fill });
      return;
    }
    for (const z of p.shelves || []) shelfLine(x + 0.5, p.elevation + z, w - 1);
    if (p.kind === "closet-hang") {
      const rods = (p.rods || []).map((r) => p.elevation + r);
      let below = zb;
      rods.forEach((rz, ri) => {
        sh.push(line(X(x + 1), Y(rz), X(x + w - 1), Y(rz), pal.ink, Math.max(1.4, 0.9 * sc), `data-rod="${mark(rz)}"`));
        // clothes stop above the hangers of the rod under them, or above the floor board
        const floorOf = ri < rods.length - 1 ? rods[ri + 1] + 2 : zb;
        const len = Math.max(6, Math.min(p.hang === "double" ? 28 : 34, rz - floorOf - 5));
        const count = Math.max(2, Math.floor(w / 8.5));
        for (let i = 0; i < count; i++) {
          const hx = x + (w * (i + 0.5)) / count;
          const hw2 = Math.min(3.6, w / count / 2 - 0.4);
          const path = `M${n(X(hx))},${n(Y(rz))} L${n(X(hx + hw2))},${n(Y(rz - 3.5))} L${n(X(hx - hw2))},${n(Y(rz - 3.5))} Z`;
          sh.push(`<path d="${path}" fill="none" stroke="${pal.faint}" stroke-width="0.8"/>`);
          // garment outline
          sh.push(rect(X(hx - hw2 * 0.92), Y(rz - 3.5), hw2 * 1.84 * sc, (len - 3.5) * sc, `fill="none" stroke="${pal.faint}" stroke-width="0.6" stroke-dasharray="2 2"`));
        }
        below = rz - len;
      });
      // between the two rows of clothes there is no room for words: they go on the lower row
      const words = p.hang === "double" ? "Double hanging" : "Hanging";
      const free = below - zb - 2;
      labels.push({ p, zone: [x, zb + 1, w, free >= 8 ? free : 24], halo: pal.splash, words });
    } else if (p.kind === "closet-shelves") {
      const first = p.shelves?.[0] ?? zt - zb;
      labels.push({ p, zone: [x, zb + 1, w, first - (zb - p.elevation) - 2], halo: pal.splash, words: "Shelves" });
    } else {
      const over = (p.shelves || []).map((v) => p.elevation + v).filter((v) => v > top + 1)[0] ?? zt;
      labels.push({ p, zone: [x, top + 1.75, w, over - top - 2.75], halo: pal.splash, words: "Drawers" });
    }
  }

  function drawPanel(p: Piece) {
    const { x, width: w, height: h } = p;
    const base = Math.min(5, h * 0.12);
    const cap = Math.min(1.5, h * 0.05);
    box(x, 0, w, base, `fill="${fill}" stroke="${pal.ink}" stroke-width="${lw}"`);
    box(x, h - cap, w, cap, `fill="${fill}" stroke="${pal.ink}" stroke-width="${lw}"`);
    box(x, base, w, h - base - cap, `fill="${fill}" stroke="${pal.ink}" stroke-width="${lw}"`);
    const z0 = base;
    const z1 = h - cap;
    if (panelStyle === "fluted") {
      const pitch = Math.max(1.5, 3.2 / sc);
      for (let fx = x + pitch; fx < x + w - pitch * 0.5; fx += pitch) sh.push(line(X(fx), Y(z0 + 0.6), X(fx), Y(z1 - 0.6), pal.ink2, 0.6));
    } else if (panelStyle === "shaker") {
      const st = 3;
      if (h > 60) {
        const mid = Math.min(36, h * 0.45);
        box(x + st, z0 + st, w - 2 * st, mid - 1.5 - z0 - st, `fill="none" stroke="${pal.ink2}" stroke-width="0.8"`);
        box(x + st, mid + 1.5, w - 2 * st, z1 - st - mid - 1.5, `fill="none" stroke="${pal.ink2}" stroke-width="0.8"`);
      } else box(x + st, z0 + st, w - 2 * st, z1 - z0 - 2 * st, `fill="none" stroke="${pal.ink2}" stroke-width="0.8"`);
    }
  }

  /** A shelf board with its underside at `z` over the floor. */
  function shelfLine(x: number, z: number, w: number, t = 0.75) {
    box(x, z, w, t, `data-shelf="${mark(z)}" fill="${pal.ink2}" stroke="none"`);
  }

  /** Open shelves, a mudroom's open back with hooks, the place for a TV, the two shelves of a back bar: what the layout says. */
  function drawShelves(p: Piece) {
    const { x, width: w, height: h, elevation: z0 } = p;
    const shelves = p.shelves || [];
    if (layout.kind === "bar") {
      // two thick shelves on the wall, no case around them
      for (const z of shelves) shelfLine(x, z0 + z, w, 1.75);
      labels.push({ p, zone: [x + 1, z0 + 4, w - 2, 10], halo: pal.bg });
      return;
    }
    const inner = `fill="${pal.splash}" stroke="none"`;
    if (p.hooks) {
      // an open back: side by side units are one place to sit, with uprights only between the shelves
      const row = run.pieces.filter((q) => q.hooks);
      const first = Math.min(...row.map((q) => q.x)) >= x - 0.1;
      const last = Math.max(...row.map((q) => q.x + q.width)) <= x + w + 0.1;
      const low = shelves[0] ?? h;
      box(x, z0, w, h, inner);
      for (const [edge, on] of [[x, first], [x + w, last]] as Array<[number, boolean]>) sh.push(line(X(edge), Y(z0 + (on ? 0 : low)), X(edge), Y(z0 + h), pal.ink, lw));
      box(x, z0 + p.hooks.at - 1.5, w, 3, `fill="${fill}" stroke="${pal.ink2}" stroke-width="0.6"`);
      for (let i = 0; i < p.hooks.count; i++) {
        const hx = x + (w * (i + 0.5)) / p.hooks.count;
        const d = `M${n(X(hx))},${n(Y(z0 + p.hooks.at + 1))} L${n(X(hx))},${n(Y(z0 + p.hooks.at - 2))} Q${n(X(hx))},${n(Y(z0 + p.hooks.at - 3.6))} ${n(X(hx + 1.5))},${n(Y(z0 + p.hooks.at - 2.6))}`;
        sh.push(`<path d="${d}"${i ? "" : ` data-hooks="${mark(z0 + p.hooks.at)}"`} fill="none" stroke="${pal.ink}" stroke-width="${n(Math.max(1.1, 0.5 * sc))}" stroke-linecap="round"/>`);
      }
      labels.push({ p, zone: [x + 1, z0 + p.hooks.at - 20, w - 2, 14], halo: pal.splash });
    } else box(x, z0, w, h, `fill="${pal.splash}" stroke="${pal.ink}" stroke-width="${lw}"`);
    box(x, z0 + h - 0.75, w, 0.75, `fill="${pal.ink2}" stroke="none"`);
    for (const z of shelves) shelfLine(p.hooks ? x : x + 0.4, z0 + z, p.hooks ? w : w - 0.8);
    for (const d of p.dividers || []) if (shelves.length) box(x + d - 0.375, z0 + shelves[0], 0.75, h - shelves[0], `fill="${pal.ink2}" stroke="none"`);
    if (p.tv) {
      const { w: tw, h: th, z } = p.tv;
      const cx = x + w / 2;
      box(cx - tw / 2, z0 + z, tw, th, `data-tv="${p.tv.inches}" rx="${n(0.6 * sc)}" fill="none" stroke="${pal.ink2}" stroke-width="1" stroke-dasharray="5 3"`);
      labels.push({ p, zone: [cx - tw / 2, z0 + z, tw, th], halo: pal.splash, words: "TV" });
    } else if (!p.hooks) labels.push({ p, zone: [x + 1, z0 + 1, w - 2, Math.min(h - 2, (shelves[0] ?? 14) - 1)], halo: pal.splash });
  }

  // a desk's top board, and the side panels it stands on beside an open bay
  const deskTop = layout.variant === "desk" ? Math.max(...run.pieces.map((p) => p.elevation + p.height)) : 0;
  if (deskTop) {
    for (const x of deskLegs(run)) box(x, 0, 0.75, deskTop, `fill="${fill}" stroke="${pal.ink}" stroke-width="${lw}"`);
    box(0, deskTop, L, 0.75, `fill="${fill}" stroke="${pal.ink}" stroke-width="${lw}"`);
  }

  // a walk-in's corner: the other wall's units stand in front of this much of the wall
  const beside = closetSide(layout, run);
  for (const [from, to] of [[0, beside.lo], [L - beside.hi, L]]) {
    if (to - from < 1) continue;
    const top = Math.max(...floorPieces.map((p) => p.elevation + p.height));
    const at = from === 0 ? to : from;
    sh.push(line(X(at), Y(0), X(at), Y(top), pal.ink, 1.1, `data-beside="${mark(to - from)}" stroke-dasharray="6 4"`));
  }

  // ------------------------------------------------ countertop band, faucets, end panels
  if (run.counter && ext.counterTop) {
    const c = run.counter;
    const ends = run.finishedEnds.filter((e) => !stoveAt(run, e));
    const from = c.from - (ends.includes("start") && c.from <= 0.01 ? 1.5 : 0) - (run.island ? 0.5 : 0);
    const to = c.to + (ends.includes("end") && c.to >= L - 0.01 ? 1.5 : 0) + (run.island ? 0.5 : 0);
    const ranges: Array<Pick<Piece, "x" | "width">> = [...floorPieces.filter((p) => p.kind === "range" || (layout.drawn && standsThrough(p))), ...bare].sort((a, b) => a.x - b.x);
    let x = from;
    const bands: Array<[number, number]> = [];
    for (const r of ranges) {
      if (Math.min(r.x, to) > x + 0.1) bands.push([x, Math.min(r.x, to)]);
      x = Math.max(x, r.x + r.width);
    }
    if (x < to - 0.1) bands.push([x, to]);
    for (const [a, b] of bands) box(a, ext.counterTop - 1.5, b - a, 1.5, `data-top="${n(a)} ${n(b)}" fill="${pal.counter}" stroke="${pal.ink}" stroke-width="${lw}"`);
  }
  for (const [si, sx] of ext.sinks.entries()) {
    if (!ext.counterTop) continue;
    const z = ext.counterTop;
    // hidden undermount bowl under the top, as wide as the 3D one
    const bw = ext.cuts[si]?.w ?? (layout.kind === "vanity" ? 15 : 24);
    const bd = layout.kind === "vanity" ? 6 : 7.5;
    box(sx - bw / 2, z - 1.5 - bd, bw, bd, `fill="none" stroke="${pal.ink2}" stroke-width="0.8" stroke-dasharray="3 2"`);
    // faucet: base, stem, gooseneck
    const top = z + (layout.kind === "vanity" ? 9 : 13);
    const reach = layout.kind === "vanity" ? 4.5 : 6.5;
    const d = `M${n(X(sx))},${n(Y(z))} L${n(X(sx))},${n(Y(top - 2.5))} Q${n(X(sx))},${n(Y(top + 1))} ${n(X(sx + reach / 2))},${n(Y(top + 1))} Q${n(X(sx + reach))},${n(Y(top + 1))} ${n(X(sx + reach))},${n(Y(top - 3))}`;
    sh.push(`<path d="${d}" fill="none" stroke="${pal.ink}" stroke-width="${n(Math.min(3.6, Math.max(1.4, 0.6 * sc)))}" stroke-linecap="round"/>`);
    box(sx - 1.3, z, 2.6, 0.9, `fill="${pal.ink}" stroke="none"`);
    sh.extend(X(sx - 2), Y(top + 1.5), X(sx + reach + 1), Y(z));
  }
  for (const end of run.finishedEnds) {
    const atStart = end === "start";
    const edge = floorPieces.filter((p) => p.kind !== "range" && (atStart ? p.x <= 0.5 : p.x + p.width >= L - 0.5));
    if (!edge.length) continue;
    const top = Math.max(...edge.map((p) => p.elevation + p.height));
    const bottom = Math.min(...edge.map((p) => p.elevation));
    if (top <= 0) continue;
    const t = Math.max(0.75, 2.2 / sc);
    box(atStart ? -t : L, bottom, t, top - bottom, `data-end="${end}" fill="${pal.ink2}" stroke="${pal.ink}" stroke-width="0.6"`);
  }

  // the sides that face bare floor are finished too
  for (const s of openSides(run)) {
    const t = Math.max(0.75, 2.2 / sc);
    box(s.side === "right" ? s.at : s.at - t, 0, t, s.piece.elevation + s.piece.height, `fill="${pal.ink2}" stroke="${pal.ink}" stroke-width="0.6"`);
  }

  // ------------------------------------------------ floor line
  const fx0 = X(ext.xmin) - 8 * k;
  const fx1 = X(ext.xmax) + 8 * k;
  sh.push(line(fx0, Y(0), fx1, Y(0), pal.ink, 2));
  sh.extend(fx0, Y(0), fx1, Y(0));

  // ------------------------------------------------ labels
  const plain = opts.labels === "plain";
  for (const lb of labels) {
    const [zx, zz, zw, zh] = lb.zone;
    if (zw <= 0 || zh <= 0) continue;
    const bx: Box = { x0: X(zx), x1: X(zx + zw), y0: Y(zz + zh), y1: Y(zz) };
    if (plain) {
      // customer words: the closet sections' own words first, then the piece's words, first that fits
      const words = [...(lb.words && lb.p.kind.startsWith("closet") ? [lb.words] : []), ...plainLabel(lb.p, sinkOver(lb.p, ext.cuts))];
      for (const t of words) if (placeLines(sh, bx, [{ text: t, size: F.label, bold: true }], pal, lb.halo)) break;
      continue;
    }
    const lines = [{ text: lb.p.label, size: F.label, bold: true }];
    if (lb.words) lines.push({ text: lb.words, size: F.word, bold: false });
    if (!placeLines(sh, bx, lines, pal, lb.halo) && lines.length > 1) placeLines(sh, bx, lines.slice(0, 1), pal, lb.halo);
  }

  // ------------------------------------------------ dimensions
  const st: DimStyle = { pal, size: F.dim, lw: 0.8, halo: pal.bg };
  // left: heights from the floor
  heightLadder(sh, layout, run, floorPieces, upperPieces, ext, X, Y, pal, k, F.dim);

  // bottom: piece widths, then overall
  const bottom: Frame = { o: [0, Y(0)], d: [1, 0], nv: [0, 1] };
  const segs = mergeSlivers(chainSegs(floorPieces, L));
  let off = 14 * k;
  if (segs.length > 1) off = chainDim(sh, bottom, segs.map((s) => ({ a: X(s.a), b: X(s.b), text: formatSize(s.b - s.a) })), 3, off, st) + 8 * k;
  chainDim(sh, bottom, [{ a: 0, b: X(L), text: formatFtIn(L) }], 3, off, st);

  // top: wall cabinet widths when they differ from the lower ones
  if (uppers.length) {
    const u0 = Math.min(...uppers.map((p) => p.x));
    const u1 = Math.max(...uppers.map((p) => p.x + p.width));
    const useg = mergeSlivers(
      chainSegs(
        uppers.map((p) => ({ ...p, x: p.x - u0 })),
        u1 - u0,
      ),
    ).map((s) => ({ a: s.a + u0, b: s.b + u0 }));
    const lowerMarks = new Set(segs.flatMap((s) => [s.a, s.b]).map((v) => v.toFixed(1)));
    const same = useg.every((s) => lowerMarks.has(s.a.toFixed(1)) && lowerMarks.has(s.b.toFixed(1)));
    if (!same && useg.length) {
      const zt = Math.max(...run.pieces.filter((p) => !isFloor(p)).map((p) => p.elevation + p.height));
      const topF: Frame = { o: [0, Y(Math.max(zt, ext.showCeiling ? layout.ceiling : 0))], d: [1, 0], nv: [0, -1] };
      chainDim(sh, topF, useg.map((s) => ({ a: X(s.a), b: X(s.b), text: formatSize(s.b - s.a) })), 4, 12 * k, st);
    }
  }
  void runIndex;
  return { sheet: sh };
}

/** Center a line block in a box, horizontal first, then turned. */
function placeLines(sh: Sheet, box: Box, lines: Array<{ text: string; size: number; bold?: boolean }>, pal: Palette, halo: string): boolean {
  const bw = box.x1 - box.x0;
  const bh = box.y1 - box.y0;
  const cx = (box.x0 + box.x1) / 2;
  const cy = (box.y0 + box.y1) / 2;
  const lh = lines.map((l) => l.size * 1.12);
  const total = lh.reduce((s, v) => s + v, 0);
  const wide = Math.max(...lines.map((l) => textWidth(l.text, l.size, l.bold)));
  for (const rot of [0, -90] as const) {
    const along = rot === 0 ? bw : bh;
    const across = rot === 0 ? bh : bw;
    if (wide + 3 > along || total > across) continue;
    let acc = -total / 2;
    const specs: TextSpec[] = lines.map((l, i) => {
      const mid = acc + lh[i] / 2;
      acc += lh[i];
      return { x: rot === 0 ? cx : cx + mid, y: rot === 0 ? cy + mid : cy, text: l.text, size: l.size, bold: l.bold, fill: i === 0 ? pal.ink2 : pal.ink2, rotate: rot, halo };
    });
    if (specs.every((s) => sh.free(textBox(s), 1))) {
      // a small backing in the cabinet's color, so door seams and pulls never run through the code
      const boxes = specs.map((s) => textBox(s));
      sh.backing({ x0: Math.min(...boxes.map((b) => b.x0)), y0: Math.min(...boxes.map((b) => b.y0)), x1: Math.max(...boxes.map((b) => b.x1)), y1: Math.max(...boxes.map((b) => b.y1)) }, halo, 2);
      specs.forEach((s) => sh.text(s));
      return true;
    }
  }
  return false;
}

function heightLadder(
  sh: Sheet,
  layout: AreaLayout,
  run: Run,
  floor: Piece[],
  upper: Piece[],
  ext: Extent,
  X: (x: number) => number,
  Y: (z: number) => number,
  pal: Palette,
  k: number,
  size: number,
) {
  const marks: number[] = [];
  const add = (z: number) => {
    if (z > 0.2 && !marks.some((m) => Math.abs(m - z) < 0.3)) marks.push(z);
  };
  for (const p of floor) {
    const toe = toeFor(layout, p);
    if (toe) add(toe);
    if (p.kind === "vanity" && p.elevation > 0) add(p.elevation);
    if (!p.appliance && p.kind !== "filler" && layout.variant !== "desk") add(p.elevation + p.height);
    if (p.kind === "panel") add(Math.min(5, p.height * 0.12));
  }
  if (ext.counterTop) add(ext.counterTop);
  if (layout.variant === "desk" && floor.length) add(Math.max(...floor.map((p) => p.elevation + p.height)) + 0.75);
  for (const p of upper) {
    if (p.kind === "hood") {
      add(p.elevation);
      continue;
    }
    add(p.elevation);
    add(p.elevation + p.height);
  }
  if (ext.showCeiling) add(layout.ceiling);
  marks.sort((a, b) => a - b);
  if (!marks.length) return;

  const xl = X(ext.xmin) - 16 * k;
  const top = marks[marks.length - 1];
  sh.push(line(xl, Y(0), xl, Y(top), pal.ink2, 0.8));
  sh.push(line(xl - 3, Y(0), xl + 3, Y(0), pal.ink, 1.2));
  // label positions, pushed apart so they never touch
  const gap = size * 1.2;
  const ys = marks.map((z) => Y(z));
  const pos = [...ys];
  for (let pass = 0; pass < 30; pass++) {
    let moved = false;
    for (let i = 1; i < pos.length; i++) {
      // marks are sorted bottom to top: pos[i] must sit at least `gap` above pos[i-1]
      const need = pos[i - 1] - gap;
      if (pos[i] > need) {
        const shift = (pos[i] - need) / 2;
        pos[i] -= shift;
        pos[i - 1] += shift;
        moved = true;
      }
    }
    // keep the lowest label off the floor dimension area
    if (pos[0] > Y(0) - size * 0.2) {
      const d = pos[0] - (Y(0) - size * 0.2);
      for (let i = 0; i < pos.length; i++) pos[i] -= d;
      moved = true;
    }
    if (!moved) break;
  }
  marks.forEach((z, i) => {
    const y = Y(z);
    sh.push(line(xl - 3, y, xl + 3, y, pal.ink, 1.1));
    sh.push(line(xl + 4, y, X(ext.xmin) - 3, y, pal.faint, 0.6, `stroke-dasharray="1.5 2.5"`));
    const lx = xl - 7 * k;
    if (Math.abs(pos[i] - y) > 0.8) sh.push(`<polyline points="${n(xl - 3)},${n(y)} ${n(lx + 2)},${n(pos[i])}" fill="none" stroke="${pal.faint}" stroke-width="0.7"/>`);
    sh.text({ x: lx, y: pos[i], text: formatIn(z), size, fill: pal.ink2, anchor: "end" });
  });
}
