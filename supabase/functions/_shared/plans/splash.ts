// Price my plans: the stone on the wall behind a counter. One truth for the price (takeoff.ts),
// the front view drawings and the 3D: each shows exactly the stone that is priced.
//
// "low" is a 4 in strip along the counters. "full" is stone from the counter to the wall cabinets,
// up to the hood behind the stove, and around a window.

import { counterSpans } from "./spans.ts";
import type { Area, AreaKind, AreaLayout, Materials } from "./types.ts";

/** A kitchen counter gets a stone strip this high, in inches, as part of the countertop. */
export const BACKSPLASH_IN = 4;
/** Top of a kitchen or bar counter above the floor. */
const COUNTER_TOP = 36;
/** Under the wall cabinets, 18 in over the counter: where the stone ends when nothing hangs above it. */
const SPLASH_TOP = 54;

export type SplashKind = "low" | "full" | "none";

/** What a room shows and pays for on the wall. Your own top, no top and a vanity have no stone there; a bar only when "full" is chosen. */
export function splashShown(m: Pick<Materials, "counter" | "splash">, kind: AreaKind): SplashKind {
  if (!m.counter || m.counter === "none" || m.counter === "own") return "none";
  const full = m.splash === "full";
  if (kind === "kitchen") return full ? "full" : "low";
  return kind === "bar" && full ? "full" : "none";
}

/** Plain words for the stone on the wall that is in the price, or undefined when there is none. */
export function splashWords(m: Pick<Materials, "counter" | "splash">, area: Pick<Area, "kind" | "kitchen">): string | undefined {
  const s = splashShown(m, area.kind);
  if (s === "none") return undefined;
  if (s === "low") return `${BACKSPLASH_IN} inch stone backsplash`;
  if (area.kind === "bar") return "Stone up to the shelves";
  return area.kitchen && !area.kitchen.uppers ? `Stone ${SPLASH_TOP - COUNTER_TOP} inches up the wall` : "Stone up to the wall cabinets";
}

/** A piece of stone on the wall: inches along the run, and heights above the floor. */
export interface SplashCell {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/** The stone on the wall behind a run's counter, left to right. */
export function splashCells(layout: AreaLayout, ri: number, splash: SplashKind): SplashCell[] {
  const run = layout.runs[ri];
  const c = run?.counter;
  if (!c || run.island || run.peninsula || splash === "none") return [];
  const ranges = run.pieces.filter((p) => p.kind === "range");
  const over = run.pieces.filter((p) => p.elevation >= 40);
  const w = layout.window?.run === ri ? layout.window : undefined;
  const xs = new Set<number>([c.from, c.to]);
  for (const p of ranges) (xs.add(p.x), xs.add(p.x + p.width));
  if (splash === "full") {
    for (const p of over) (xs.add(p.x), xs.add(p.x + p.width));
    if (w) (xs.add(w.from), xs.add(w.to));
  }
  // a kitchen that follows a plan can have a fridge or bare floor in the middle: no counter, no stone there
  const spans = layout.drawn ? counterSpans(run) : [[c.from, c.to]];
  for (const [a, b] of spans) (xs.add(a), xs.add(b));
  const cuts = [...xs].filter((x) => x >= c.from - 1e-6 && x <= c.to + 1e-6).sort((a, b) => a - b);
  const out: SplashCell[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const [x0, x1] = [cuts[i], cuts[i + 1]];
    if (x1 - x0 < 0.05) continue;
    const m = (x0 + x1) / 2;
    if (!spans.some(([a, b]) => m > a && m < b)) continue;
    const y0 = COUNTER_TOP;
    let y1 = COUNTER_TOP + BACKSPLASH_IN;
    if (splash === "low") {
      // a stove has no counter, and no strip
      if (ranges.some((p) => m > p.x && m < p.x + p.width)) continue;
    } else {
      const above = over.filter((p) => m > p.x && m < p.x + p.width).map((p) => p.elevation);
      y1 = above.length ? Math.min(...above) : SPLASH_TOP;
      if (w && m > w.from && m < w.to) y1 = Math.min(y1, w.sill - 1);
      // a sliver of wall beside the window gets no stone over the sill: it would read as a stray stick
      if (w && !above.length && x1 - x0 < 3 && (Math.abs(x0 - w.to) < 0.06 || Math.abs(x1 - w.from) < 0.06)) y1 = Math.min(y1, w.sill - 1);
      if (y1 - y0 < 1) continue;
    }
    const last = out[out.length - 1];
    if (last && Math.abs(last.x1 - x0) < 0.06 && Math.abs(last.y1 - y1) < 0.06) last.x1 = x1;
    else out.push({ x0, x1, y0, y1 });
  }
  return out;
}

/** Stone on the walls of one run, in sq ft; only behind `top` when given (one stretch of the run's counter). */
export function runSplashArea(layout: AreaLayout, ri: number, splash: SplashKind, top?: { from: number; to: number }): number {
  const wide = (c: SplashCell) => (top ? Math.max(0, Math.min(c.x1, top.to) - Math.max(c.x0, top.from)) : c.x1 - c.x0);
  return splashCells(layout, ri, splash).reduce((s, c) => s + wide(c) * (c.y1 - c.y0), 0) / 144;
}

/** Stone on all the walls of a room, in sq ft. */
export function splashArea(layout: AreaLayout, splash: SplashKind): number {
  return layout.runs.reduce((s, _, ri) => s + runSplashArea(layout, ri, splash), 0);
}
