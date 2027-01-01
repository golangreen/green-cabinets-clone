// Price my plans: the owner's cost report and the customer sell table. SERVER ONLY.
//
// Never import this file from anything under src/ (a test fails if you do).
//
// One pricing source: rates.ts. sellTable() turns it into sell prices per
// unit (the only numbers that leave the server for customers). costReport()
// prices the same takeoff lines with the full breakdown (material, installation
// and design, outsourced, overhead, contingency, profit) for the owner, and its
// `customer` part is the exact price the browser shows. There are no shop hours:
// cabinets are priced at what they cost us built (rates.ts).
//
// The published units are NOT cost x markup exactly: each one is shifted by a
// private factor between 0.96 and 1.04 (keyed by rates.salt) and rounded to
// whole dollars, so nobody can fit the public table back to our markup and unit
// costs. The owner's report prices with that same table, so the browser and the
// server always agree to the cent; the shift lands in the profit line.

import type { CostLine, CostReport, Line, ProjectSpec } from "./types.ts";
import { RATES, type Rates } from "./rates.ts";
import {
  FLAT_KEYS,
  OPTION_KEYS,
  TIER_DOOR_KEYS,
  TIER_KEYS,
  customerPrice,
  lineSellCents,
  priceCents,
  unitKey,
  type SellTable,
} from "./sell.ts";
import { FLUTED_TIERS } from "./takeoff.ts";

/** cost x markup = sell: (1 + overhead + contingency) x (1 + profit), from rates.ts. */
export function markup(rates: Rates = RATES): number {
  return (1 + rates.overhead + rates.contingency) * (1 + rates.profit);
}

export interface UnitCost {
  /** Cabinets, panels, hardware and fittings, built and finished. */
  material: number;
  /** Our people: installation and design time. */
  labor: number;
  sub: number;
}

/**
 * Cost of one unit, read from the parts of its sell-table key ("base-lf|veneer|shaker").
 * Parts that are "*" do not change the cost, so the table and the report can never disagree.
 */
export function unitCost(key: string, rates: Rates = RATES): UnitCost {
  const [lineKey, tier, door, option] = key.split("|");
  const r = rates.recipes[lineKey as Line["key"]];
  if (!r) throw new Error(`No recipe for ${lineKey}`);
  if (lineKey === "hardware-ea") {
    const h = rates.hardware[(option || "brass") as keyof Rates["hardware"]];
    if (!h) throw new Error(`No hardware price for ${option}`);
    return { material: h.material, labor: 0, sub: 0 };
  }
  if (lineKey === "install-lf") return { material: 0, labor: rates.install.perFt, sub: 0 };
  if (lineKey === "design-hr") return { material: 0, labor: rates.designHour, sub: 0 };
  let material = r.box + r.fronts;
  if (tier && tier !== "*") {
    const mult = rates.tiers[tier as keyof Rates["tiers"]];
    if (typeof mult !== "number") throw new Error(`No finish tier ${tier}`);
    material = r.box + r.fronts * mult;
    // closets and built-ins are painted all over, not only on the doors
    if (tier === "paint") material += rates.paintPerFrontSf * (r.paintSf ?? r.frontSf);
  }
  if (door && door !== "*") {
    const d = rates.doors[door as keyof Rates["doors"]];
    if (!d) throw new Error(`No door style ${door}`);
    material += d.perSf * r.frontSf;
  }
  return { material, labor: 0, sub: r.sub };
}

/** Direct cost of one unit, $. */
export function unitDollars(u: UnitCost): number {
  return u.material + u.labor + u.sub;
}

// ---------------------------------------------------------------- keyed hash (pure TS, runs in Deno, Node and browsers)

const K256 = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

/** SHA-256 of bytes (FIPS 180-4). */
export function sha256(data: Uint8Array): Uint8Array {
  const bitLen = data.length * 8;
  const padded = new Uint8Array((((data.length + 9 + 63) >> 6) << 6));
  padded.set(data);
  padded[data.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(bitLen / 0x100000000));
  view.setUint32(padded.length - 4, bitLen >>> 0);
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + K256[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0;
    h[1] = (h[1] + b) >>> 0;
    h[2] = (h[2] + c) >>> 0;
    h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0;
    h[5] = (h[5] + f) >>> 0;
    h[6] = (h[6] + g) >>> 0;
    h[7] = (h[7] + hh) >>> 0;
  }
  const out = new Uint8Array(32);
  const ov = new DataView(out.buffer);
  for (let i = 0; i < 8; i++) ov.setUint32(i * 4, h[i]);
  return out;
}

/** HMAC-SHA256 (RFC 2104). */
export function hmacSha256(key: string | Uint8Array, message: string | Uint8Array): Uint8Array {
  const enc = new TextEncoder();
  let k = typeof key === "string" ? enc.encode(key) : key;
  const m = typeof message === "string" ? enc.encode(message) : message;
  if (k.length > 64) k = sha256(k);
  const block = new Uint8Array(64);
  block.set(k);
  const inner = new Uint8Array(64 + m.length);
  const outer = new Uint8Array(64 + 32);
  for (let i = 0; i < 64; i++) {
    inner[i] = block[i] ^ 0x36;
    outer[i] = block[i] ^ 0x5c;
  }
  inner.set(m, 64);
  outer.set(sha256(inner), 64);
  return sha256(outer);
}

/** A keyed number in [-1, 1) from the first 32 bits of an HMAC. */
function keyedUnit(salt: string, message: string): number {
  const h = hmacSha256(salt, message);
  const v = ((h[0] << 24) | (h[1] << 16) | (h[2] << 8) | h[3]) >>> 0;
  return (v / 0x100000000) * 2 - 1;
}

/** How far a published unit may move from cost x markup, either way. */
export const JITTER = 0.04;

/**
 * The private shift on one published unit, between 1 - JITTER and 1 + JITTER.
 * Most of it (3%) is shared by every finish and door style of one line (base-lf, wall-lf ...),
 * and 1% more varies by finish and option, so better finishes and door styles stay in order
 * while no single markup fits the table. Keyed by rates.salt and rates.version.
 */
export function unitJitter(key: string, rates: Rates = RATES): number {
  if (!rates.salt) throw new Error("rates.salt is missing");
  const [line, tier = "*", , option = ""] = key.split("|");
  const a = keyedUnit(rates.salt, `${rates.version}|line|${line}`);
  const b = keyedUnit(rates.salt, `${rates.version}|unit|${line}|${tier}|${option}`);
  return 1 + 0.03 * a + 0.01 * b;
}

/** Sell price per unit for every line, tier, door style and option, in whole dollars. Safe to send to the browser. */
export function sellTable(rates: Rates = RATES): SellTable {
  const k = markup(rates);
  const units: Record<string, number> = {};
  const add = (line: Pick<Line, "key" | "tier" | "door" | "option">) => {
    const key = unitKey(line);
    const exact = unitDollars(unitCost(key, rates)) * k * unitJitter(key, rates);
    units[key] = Math.max(1, Math.round(exact));
  };
  const tiers = Object.keys(rates.tiers);
  const doors = Object.keys(rates.doors) as Line["door"][];
  for (const key of TIER_DOOR_KEYS) for (const tier of tiers) for (const door of doors) add({ key, tier, door });
  for (const key of TIER_KEYS) {
    // fluted paneling is only made as painted MDF or veneer slats
    const allowed = key === "panel-fluted-sf" ? tiers.filter((t) => (FLUTED_TIERS as readonly string[]).includes(t)) : tiers;
    for (const tier of allowed) add({ key, tier, door: "slab" });
  }
  for (const key of OPTION_KEYS) {
    if (key === "hardware-ea") for (const option of Object.keys(rates.hardware)) add({ key, tier: "tfl", door: "slab", option });
    else add({ key, tier: "tfl", door: "slab", option: "stone" });
  }
  for (const key of FLAT_KEYS) add({ key, tier: "tfl", door: "slab" });
  // the smallest install, sold like every unit: cost x markup x its own private shift
  const installMinimum = Math.max(0, Math.round(rates.install.minimum * k * unitJitter("install-min|*|*", rates)));
  return { version: rates.version, units, rangeLow: rates.rangeLow, rangeHigh: rates.rangeHigh, minimum: rates.minimum, installMinimum };
}

function r2(v: number) {
  return Math.round(v * 100) / 100;
}

export interface CostExtra {
  id: string;
  label: string;
  price: number;
  /** The owner's cost, or price / markup when not given. */
  cost: number;
}

/** The cost report plus what the owner needs to explain the total. */
export interface EngineReport extends CostReport {
  /** Owner extras (in the totals as outsourced cost). */
  extras: CostExtra[];
  /** Added to reach the minimum job, $ (0 when the job is bigger). */
  minimumAdded: number;
  /** Added to reach the smallest install, $ sell (0 when the install is bigger or left out). */
  installMinimumAdded: number;
  /** The same top-up at cost, $ (in totals.labor and totals.install). */
  installMinimumCost: number;
  /** Added so a kitchen never costs less than the same one a little smaller, $ sell, no cost (see sell.ts). Usually 0. */
  heldAdded: number;
  /** Sell table version the customer price used. */
  tableVersion: string;
}

/**
 * The owner's private cost report. `customer` is exactly what the browser
 * shows for the same spec, and totals.sell equals customer.total.mid to the cent
 * (whole dollars). Lines are sold at the published (shifted, whole-dollar) units.
 */
export function costReport(spec: ProjectSpec, rates: Rates = RATES): EngineReport {
  const table = sellTable(rates);
  const k = markup(rates);
  const customer = customerPrice(spec, table);
  const p = priceCents(spec, table);

  let material = 0;
  let labor = 0;
  let sub = 0;
  let installFt = 0;
  let installCost = 0;
  let designHrs = 0;
  const lines: CostLine[] = p.lines.map((l) => {
    const u = unitCost(unitKey(l), rates);
    const m = l.qty * u.material;
    const lb = l.qty * u.labor;
    const s = l.qty * u.sub;
    const lineSell = lineSellCents(l, table);
    material += m;
    labor += lb;
    sub += s;
    if (l.key === "install-lf") {
      installFt += l.qty;
      installCost += lb;
    }
    if (l.key === "design-hr") designHrs += l.qty;
    // rounded parts, and a cost that adds up from them, so every row of the report sums on paper
    const row = { material: r2(m), labor: r2(lb), sub: r2(s) };
    return {
      ...l,
      material: row.material,
      labor: row.labor,
      sub: row.sub,
      cost: r2(row.material + row.labor + row.sub),
      sell: lineSell / 100,
    };
  });
  // the smallest install: priceCents tops the sell up, and the cost follows
  const installMinimumCost = p.installMinimumAdded > 0 ? r2(Math.max(0, rates.install.minimum - installCost)) : 0;
  labor += installMinimumCost;
  installCost += installMinimumCost;

  const extras: CostExtra[] = (spec.extras || []).map((e) => {
    const price = Number(e.price) || 0;
    const cost = typeof e.cost === "number" && isFinite(e.cost) ? e.cost : price / k;
    return { id: e.id, label: e.label, price, cost: r2(cost) };
  });
  for (const e of extras) sub += e.cost;

  // the same total the customer sees: minimum job applied, whole dollars
  const sell = p.total / 100;

  const tMaterial = r2(material);
  const tLabor = r2(labor);
  const tSub = r2(sub);
  const direct = r2(tMaterial + tLabor + tSub);
  const overhead = r2(direct * rates.overhead);
  const contingency = r2(direct * rates.contingency);
  const floor = r2(direct + overhead + contingency);
  const profit = r2(sell - floor);

  return {
    lines,
    totals: {
      material: tMaterial,
      labor: tLabor,
      installFt: r2(installFt),
      install: r2(installCost),
      designHrs: r2(designHrs),
      sub: tSub,
      direct,
      overhead,
      contingency,
      floor,
      profit,
      sell,
      margin: sell > 0 ? Math.round((profit / sell) * 10000) / 10000 : 0,
    },
    rates: { install: { ...rates.install }, designHour: rates.designHour, overhead: rates.overhead, contingency: rates.contingency, profit: rates.profit },
    customer,
    extras,
    minimumAdded: p.minimumAdded / 100,
    installMinimumAdded: p.installMinimumAdded / 100,
    heldAdded: p.heldAdded / 100,
    installMinimumCost,
    tableVersion: table.version,
  };
}
