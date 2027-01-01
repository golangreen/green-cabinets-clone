// Many made-up kitchens, the same ones on every run.
import type { Area, KitchenSpec } from "@plans/types.ts";

/** A small random number maker that always gives the same row of numbers for a seed. */
export function dice(seed: number) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    num: next,
    pick: <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)],
    yes: (chance: number) => next() < chance,
  };
}

export const kitchenArea = (kitchen: KitchenSpec): Area => ({ id: "a1", kind: "kitchen", name: "Kitchen", kitchen });

/** Kitchen number `n`: every shape, short and long walls, odd inches, islands, peninsulas, windows, side walls. */
export function someKitchen(n: number): KitchenSpec {
  const d = dice(n * 7919 + 13);
  const shape = d.pick(["one-wall", "L", "U", "galley"] as const);
  const step = d.pick([1, 1, 3, 6, 0.5]);
  const wall = (lo: number, hi: number) => Math.round((lo + d.num() * (hi - lo)) / step) * step;
  const count = shape === "one-wall" ? 1 : shape === "U" ? 3 : 2;
  const k: KitchenSpec = {
    shape,
    walls: Array.from({ length: count }, () => wall(72, 220)),
    uppers: d.yes(0.85),
    upperHeight: d.pick([30, 36, 42]),
    ceiling: d.pick([96, 96, 108, 90]),
    tallUnits: d.pick([0, 0, 0, 1, 2]),
    appliances: {
      sink: true,
      dishwasher: d.yes(0.85),
      range: d.yes(0.95),
      rangeWidth: d.pick([24, 30, 30, 36, 48]),
      fridge: d.yes(0.95),
      fridgeWidth: d.pick([24, 30, 36, 36, 42, 48]),
      hood: d.yes(0.7),
    },
  };
  if (shape !== "galley" && d.yes(0.4)) k.island = { length: wall(48, 108), depth: d.pick([24, 36, 42]), seats: d.yes(0.5) };
  if ((shape === "one-wall" || shape === "L") && !k.island && d.yes(0.4)) k.peninsula = { length: wall(30, 84), depth: d.pick([24, 30, 36]), seats: d.yes(0.5) };
  if (d.yes(0.4)) k.window = { wall: Math.floor(d.num() * count), width: d.pick([30, 36, 48, 60]) };
  if (d.yes(0.4)) k.stops = { left: d.yes(0.5), right: d.yes(0.5) };
  if (d.yes(0.3)) k.across = wall(90, 170);
  return k;
}
