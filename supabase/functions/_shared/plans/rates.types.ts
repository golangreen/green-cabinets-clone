// Price my plans: the SHAPE of our rates (no numbers). Shared by rates.ts (real,
// not in git) and rates.example.ts (made-up numbers for CI).
//
// No shop hours: cabinets are made by our millwork suppliers, so a recipe's dollars
// are what a unit costs us ready to install. The only labor in a price is installation
// (per foot, optional per job) and design time.

import type { FinishTier } from "./catalog.ts";
import type { DoorStyle, HardwareStyle, LineKey } from "./types.ts";

export interface Recipe {
  /** What the unit is, for the owner's report. */
  what: string;
  unit: "ft" | "sq ft" | "each" | "hour" | "trip";
  /**
   * Everything that does not change with the finish, $ per unit: box, back, shelves, hinges,
   * slides, and the building and finishing our suppliers charge for.
   */
  box: number;
  /** Fronts in the base finish (Tafisa, flat): doors, drawer fronts and visible panels, cut and edged, with waste. $ per unit. A better finish multiplies this. */
  fronts: number;
  /** Door and drawer-front area per unit, sq ft. Door styles and paint add $ per sq ft of this. */
  frontSf: number;
  /**
   * Painted surface per unit in sq ft, counted like fronts, when more than the fronts get paint.
   * Closets and built-ins are painted all over (sides, shelves, shelf edges), not just on the doors.
   * Leave it out and paint uses frontSf.
   */
  paintSf?: number;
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
  /**
   * Installation, our cost: $ per foot of cabinets, base and wall cabinets over it counted once,
   * and the smallest install we do, $. Customers can leave installation out (delivery only).
   */
  install: { perFt: number; minimum: number };
  /** Measuring, design and drawings, our cost per hour. */
  designHour: number;
  /** Overhead on direct cost (rent, insurance, trucks, office). 0.1 = 10%. */
  overhead: number;
  /** Contingency on direct cost (surprises, site conditions). 0.05 = 5% (example). */
  contingency: number;
  /** Profit on the price before profit. 0.2 = 20%. */
  profit: number;
  /** Finish multipliers on the fronts' material only. */
  tiers: Record<FinishTier, number>;
  /** Painted finishes: extra $ per sq ft of painted surface (sanding, primer, two top coats, both faces). */
  paintPerFrontSf: number;
  /** Door styles: extra $ per sq ft of fronts. */
  doors: Record<DoorStyle, { perSf: number }>;
  /** One handle, pull or push latch: what it costs us, drilled and fitted. */
  hardware: Record<HardwareStyle, { material: number }>;
  recipes: Record<LineKey, Recipe>;
  /** Customer range around the computed price. */
  rangeLow: number;
  rangeHigh: number;
  /** Smallest job, $ sell. */
  minimum: number;
}
