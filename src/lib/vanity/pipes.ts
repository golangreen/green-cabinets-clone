// Where the pipes of a sink may come out of the wall, and the hole the cabinet leaves for them.
import type { VanityLayout } from "./types";

export const TRAP_DROP = 5.3; // drain center to the lowest point of the trap
export const WATER_UNDER = 0.6875; // hot and cold under the drain center (Kohler rough-in)
/** Width left open around a sink center, in the back, in the rails and in the wall behind them. */
export const PIPE_W = 12;

export interface PipeZone {
  /** Drain center out from the finished wall. */
  fromWall: number;
  /** Lowest and highest drain center above the floor, and the height to aim for. */
  low: number;
  high: number;
  at: number;
  trapBottom: number;
  /** The trap stays inside the cabinet, over its bottom. */
  hidden: boolean;
  /** Hot and cold above the floor. */
  water: number;
  /** The open part behind the sink: 12 wide, from y0 to y1. */
  y0: number;
  y1: number;
}

/** Where the drain may come out of the wall. With an open shelf at the bottom, the trap has to stay over that shelf. */
export function pipeZone(L: VanityLayout): PipeZone {
  const floor = L.base ? L.base.y1 : L.y0;
  const deck = floor + L.t;
  const { fromWall, high } = L.drain;
  const inside = Math.max(L.drain.low, deck + TRAP_DROP + 0.25);
  const at = Math.min(high, Math.max(Math.min(inside, high), L.drain.at));
  // a drawer under the trap is not cut, so the trap may not come down to it
  const whole = L.fronts.flatMap((f) => (f.box && f.box.y1 <= at - TRAP_DROP - 0.5 && L.sinks.some((s) => s.x + 3 > f.box!.x0 && s.x - 3 < f.box!.x1) ? [f.box.y1 + 0.25 + TRAP_DROP] : []));
  const low = Math.max(inside, ...whole);
  const hidden = at - TRAP_DROP >= deck - 0.01;
  // with the trap hanging through the panel over an open shelf, hot and cold would come out inside that panel
  const water = hidden || !L.base ? at - WATER_UNDER : Math.max(at - WATER_UNDER, deck + 1.6875);
  const dn = (v: number) => L.y0 + Math.floor((v - L.y0) * 8 + 1e-6) / 8;
  const up = (v: number) => L.y0 + Math.ceil((v - L.y0) * 8 - 1e-6) / 8;
  const y0 = hidden ? dn(low - WATER_UNDER - 0.75) : L.base ? floor : Math.max(deck, dn(high - WATER_UNDER - 0.75));
  return { fromWall, low, high, at, trapBottom: at - TRAP_DROP, hidden, water, y0, y1: up(Math.max(high, hidden ? 0 : water) + 0.75) };
}
