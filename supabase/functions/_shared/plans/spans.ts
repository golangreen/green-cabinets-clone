// Price my plans: where a run's countertop really is, and which cabinet sides show.
//
// Pure TypeScript with no imports but types (browser and Deno). Sizes are inches along the run.
// A kitchen we plan ourselves has its fridge and tall cabinets at the ends, so its countertop is
// one stretch (Run.counter). A kitchen that follows a plan can have a fridge in the middle, an oven
// tower between two counters or bare floor beside a cabinet: the stone stops there and goes on
// after it. Price, 3D and drawings all ask here, so they agree.

import type { AreaLayout, Piece, Run } from "./types.ts";

export type Span = [number, number];

/** Higher than this a floor piece stands through the countertop. */
const THROUGH = 48;

/** A floor piece no countertop runs over: a fridge, a tall cabinet, a full-height panel or filler. */
export function standsThrough(p: Piece): boolean {
  if (p.elevation >= 1) return false;
  return p.kind === "fridge" || p.kind === "tall" || ((p.kind === "filler" || p.kind === "end-panel") && p.height >= THROUGH);
}

/** `spans` without [from, to]. */
export function without(spans: Span[], from: number, to: number): Span[] {
  const out: Span[] = [];
  for (const [a, b] of spans) {
    if (to <= a || from >= b) out.push([a, b]);
    else {
      if (from > a) out.push([a, from]);
      if (to < b) out.push([to, b]);
    }
  }
  return out;
}

/** The stretches of countertop on a run (a stove's opening still counts here), left to right. */
export function counterSpans(run: Run): Span[] {
  const c = run.counter;
  if (!c || c.to <= c.from) return [];
  let spans: Span[] = [[c.from, c.to]];
  for (const p of run.pieces) if (standsThrough(p)) spans = without(spans, p.x, p.x + p.width);
  for (const [a, b] of run.gaps || []) spans = without(spans, a, b);
  return spans.length === 1 ? spans : spans.filter(([a, b]) => b - a > 0.5);
}

/** A stove is the last thing on the floor at this end: no stone runs past it and no panel stands beside it. */
export function stoveAt(run: Run, end: "start" | "end"): boolean {
  return run.pieces.some((p) => p.kind === "range" && (end === "start" ? p.x <= 0.5 : p.x + p.width >= run.length - 0.5));
}

export interface OpenSide {
  /** Where the side is, inches along the run. */
  at: number;
  /** The cabinet whose side shows. */
  piece: Piece;
  /** The bare floor is on this side of it. */
  side: "left" | "right";
}

/** Cabinet sides that face bare floor inside a run (drawn kitchens only): they get a finished panel like a run end does. */
export function openSides(run: Run): OpenSide[] {
  const out: OpenSide[] = [];
  const floor = run.pieces.filter((p) => p.elevation < 1 && p.kind !== "end-panel" && p.kind !== "range");
  for (const [a, b] of run.gaps || []) {
    const left = floor.find((p) => Math.abs(p.x + p.width - a) < 0.6);
    const right = floor.find((p) => Math.abs(p.x - b) < 0.6);
    if (left) out.push({ at: a, piece: left, side: "right" });
    if (right) out.push({ at: b, piece: right, side: "left" });
  }
  return out;
}

/**
 * Every countertop of a room with the run it belongs to (`of`, its index in layout.runs): a kitchen that
 * follows a plan has one for every stretch of counter. Any other layout: its runs as they are.
 */
export function tops(layout: AreaLayout): Array<{ run: Run; of: number }> {
  return layout.runs.flatMap((run, of) => {
    if (!layout.drawn) return [{ run, of }];
    const spans = counterSpans(run);
    return spans.length ? spans.map(([from, to]) => ({ of, run: { ...run, counter: { from, to, depth: run.counter!.depth } } })) : [{ of, run: { ...run, counter: undefined } }];
  });
}
