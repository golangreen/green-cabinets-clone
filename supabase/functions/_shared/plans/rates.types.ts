// Price my plans: the SHAPE of our rates (no numbers). Shared by rates.ts (real,
// not in git) and rates.example.ts (made-up numbers for CI).

import type { FinishTier } from "./catalog.ts";
import type { DoorStyle, HardwareStyle, LineKey } from "./types.ts";

export interface Recipe {
  /** What the unit is, for the owner's report. */
  what: string;
  unit: "ft" | "sq ft" | "each" | "hour" | "trip";
  /** Material that does not change with the finish (box, back, shelves, hinges, slides, screws, glue), $ per unit. */
  box: number;
  /** Fronts in the base finish (Tafisa, flat): doors, drawer fronts and visible panels, cut and edged, with waste. $ per unit. A better finish multiplies this. */
  fronts: number;
  /** Door and drawer-front area per unit, sq ft. Door styles and paint add work per sq ft of this. */
  frontSf: number;
  /**
   * Painted surface per unit in sq ft, counted like fronts, when more than the fronts get paint.
   * Closets and built-ins are painted all over (sides, shelves, shelf edges), not just on the doors.
   * Leave it out and paint hours use frontSf.
   */
  paintSf?: number;
  /** Building hours per unit. */
  shopHrs: number;
  /** Install hours per unit. */
  installHrs: number;
  /** Outsourced $ per unit (stone, trucking). */
  sub: number;
}

export interface Rates {
  /** Bump when you change numbers, so saved quotes show which prices they used. */
  version: string;
  /**
   * Private key for the small per-price shift in the public sell table (see engine.ts unitJitter).
   * A long random string. Never sent anywhere; change it and every published unit moves a little.
   */
  salt: string;
  /** Labor, $ per hour, building and install: the burdened cost (wage + payroll tax + workers comp + insurance). */
  labor: number;
  /** Overhead on direct cost (rent, insurance, trucks, office). 0.1 = 10%. */
  overhead: number;
  /** Contingency on direct cost (surprises, site conditions). 0.05 = 5% (example). */
  contingency: number;
  /** Profit on the price before profit. 0.2 = 20%. */
  profit: number;
  /** Finish multipliers on the fronts' material only. */
  tiers: Record<FinishTier, number>;
  /** Painted finishes: extra hours per sq ft of fronts (sanding, primer, two top coats, both faces). */
  paintHrsPerFrontSf: number;
  /** Door styles: extra material and building hours per sq ft of fronts. */
  doors: Record<DoorStyle, { materialPerSf: number; shopHrsPerSf: number }>;
  /** One handle, pull or push latch: what it costs us and the time to fit it. */
  hardware: Record<HardwareStyle, { material: number; shopHrs: number; installHrs: number }>;
  recipes: Record<LineKey, Recipe>;
  /** Customer range around the computed price. */
  rangeLow: number;
  rangeHigh: number;
  /** Smallest job, $ sell. */
  minimum: number;
}
