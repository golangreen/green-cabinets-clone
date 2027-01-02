import { describe, expect, it } from "vitest";
import { JITTER, costReport, hmacSha256, markup, sellTable, sha256, unitCost, unitDollars, unitJitter } from "@plans/engine.ts";
import { RATES, type Rates } from "@plans/rates.ts";
import { HAND_PRICE_OVER, HAND_REASONS, customerPrice, handPricedReason, impossibleLayout, paymentSchedule, roundPrice, unitKey, type SellTable } from "@plans/sell.ts";
import { MIN_TOP_SF, takeoff } from "@plans/takeoff.ts";
import { defaultKitchen, layoutArea } from "@plans/layout.ts";
import { parseCabinetCode } from "@plans/codes.ts";
import type { Area, AreaKind, AreaLayout, DoorStyle, HardwareStyle, KitchenShape, Materials, ProjectSpec } from "@plans/types.ts";

const unit = (t: SellTable, key: string) => {
  const v = t.units[key];
  if (typeof v !== "number") throw new Error(`missing ${key}`);
  return v;
};

const within = (v: number, target: number, pct: number) => {
  expect(Math.abs(v - target) / target, `${v} vs ${target}`).toBeLessThanOrEqual(pct);
};

const between = (v: number, lo: number, hi: number) => {
  expect(v, `${v} not in ${lo}..${hi}`).toBeGreaterThanOrEqual(lo);
  expect(v, `${v} not in ${lo}..${hi}`).toBeLessThanOrEqual(hi);
};

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

// The example rates (CI) are arbitrary numbers: calibration to the published prices only
// means something with the real rates.ts on the owner's Mac.
const REAL_RATES = RATES.version !== "example";

describe.skipIf(!REAL_RATES)("calibration to the published prices", () => {
  const t = sellTable();
  it("Tafisa flat matches within 5% (the private shift is up to 4%)", () => {
    within(unit(t, "base-lf|tfl|slab"), 225, 0.05);
    within(unit(t, "wall-lf|tfl|slab"), 125, 0.05);
    within(unit(t, "tall-lf|tfl|slab"), 350, 0.05);
    within(unit(t, "closet-lf|tfl|slab"), 350, 0.05);
    within(unit(t, "vanity-lf|tfl|slab"), 225, 0.05);
    within(unit(t, "counter-sf|*|*|stone"), 65, 0.05);
  });

  it("finishes, door styles, paneling and hardware stay in their bands", () => {
    between(unit(t, "base-lf|veneer|slab"), 320, 400); // Shinnoki flat base
    between(unit(t, "base-lf|paint|shaker"), 280, 350); // painted shaker base
    between(unit(t, "panel-flat-sf|tfl|*"), 18, 30);
    between(unit(t, "panel-shaker-sf|tfl|*"), 30, 45);
    between(unit(t, "panel-fluted-sf|veneer|*"), 55, 100); // veneer slats
    between(unit(t, "panel-fluted-sf|paint|*"), 55, 100); // painted MDF
    for (const s of ["brass", "black", "steel"]) between(unit(t, `hardware-ea|*|*|${s}`), 20, 40);
    between(unit(t, "hardware-ea|*|*|push"), 25, 45);
  });

  it("stone: sink cutouts, small pieces and corner fittings are priced", () => {
    between(unit(t, "sink-cutout-ea|*|*"), 170, 240);
    // the smallest top sells for about $650
    between(MIN_TOP_SF * unit(t, "counter-sf|*|*|stone"), 600, 700);
    // a lazy susan or blind corner pull-out on top of the base cabinet foot price
    between(unit(t, "corner-ea|*|*"), 300, 600);
  });

  it("painted closets and built-ins pay for paint on every surface, not just the doors", () => {
    for (const key of ["closet-lf", "builtin-lf"]) {
      const painted = unit(t, `${key}|paint|slab`);
      const plain = unit(t, `${key}|tfl|slab`);
      expect(painted / plain, key).toBeGreaterThan(1.4);
      expect(painted / plain, key).toBeLessThan(2.2);
      // much more than painting the doors alone would add
      const r = RATES.recipes[key as "closet-lf"];
      expect(r.paintSf ?? 0, key).toBeGreaterThan(r.frontSf * 2);
    }
    between(unit(t, "closet-lf|paint|slab"), 480, 750);
  });

  it("fluted paneling has no flat laminate prices", () => {
    for (const tier of ["tfl", "egger", "hpl", "acrylic"]) expect(t.units[`panel-fluted-sf|${tier}|*`], tier).toBeUndefined();
  });

  it("better finishes and door styles cost more, in order", () => {
    const tiers = ["tfl", "egger", "hpl", "acrylic", "veneer"];
    for (const key of ["base-lf", "wall-lf", "tall-lf", "vanity-lf", "closet-lf"]) {
      for (let i = 1; i < tiers.length; i++) expect(unit(t, `${key}|${tiers[i]}|slab`)).toBeGreaterThan(unit(t, `${key}|${tiers[i - 1]}|slab`));
      expect(unit(t, `${key}|tfl|slim-shaker`)).toBeGreaterThan(unit(t, `${key}|tfl|slab`));
      expect(unit(t, `${key}|tfl|shaker`)).toBeGreaterThan(unit(t, `${key}|tfl|slim-shaker`));
      expect(unit(t, `${key}|paint|slab`)).toBeGreaterThan(unit(t, `${key}|tfl|slab`));
    }
  });

  it("the sell table holds sell prices only, in whole dollars", () => {
    expect(Object.keys(t).sort()).toEqual(["installMinimum", "minimum", "rangeHigh", "rangeLow", "units", "version"]);
    expect(t.rangeLow).toBe(RATES.rangeLow);
    expect(t.rangeHigh).toBe(RATES.rangeHigh);
    expect(t.minimum).toBe(RATES.minimum);
    // the smallest install is sold like every unit: whole dollars, above its cost, never the cost itself
    expect(Number.isInteger(t.installMinimum)).toBe(true);
    expect(t.installMinimum).toBeGreaterThan(RATES.install.minimum);
    const json = JSON.stringify(t);
    expect(json).not.toMatch(/labor|overhead|contingency|profit|shopHrs|installHrs|box|fronts|salt|perFt|designHour|paintPerFrontSf/);
    expect(json).not.toContain(RATES.salt);
    for (const v of Object.values(t.units)) {
      expect(v).toBeGreaterThan(0);
      expect(Number.isInteger(v)).toBe(true);
    }
  });

  it("every unit is cost x markup x its private shift, rounded to whole dollars", () => {
    const k = markup();
    expect(k).toBeCloseTo((1 + RATES.overhead + RATES.contingency) * (1 + RATES.profit), 10);
    for (const [key, v] of Object.entries(t.units)) {
      const j = unitJitter(key);
      expect(j).toBeGreaterThanOrEqual(1 - JITTER);
      expect(j).toBeLessThanOrEqual(1 + JITTER);
      expect(v, key).toBe(Math.max(1, Math.round(unitDollars(unitCost(key)) * k * j)));
    }
  });

  it("a blind fit cannot read the markup back from the table", () => {
    const keys = Object.keys(t.units).filter((key) => unitDollars(unitCost(key)) * markup() > 40);
    const ratios = keys.map((key) => t.units[key] / unitDollars(unitCost(key)));
    // with the exact costs in hand, the units still do not share one markup
    const sorted = [...ratios].sort((a, b) => a - b);
    expect(sorted[sorted.length - 1] / sorted[0]).toBeGreaterThan(1.03);
    const fit = keys.reduce((s, key) => s + t.units[key] * unitDollars(unitCost(key)), 0) / keys.reduce((s, key) => s + unitDollars(unitCost(key)) ** 2, 0);
    const rms = Math.sqrt(keys.reduce((s, key) => s + (t.units[key] / (unitDollars(unitCost(key)) * fit) - 1) ** 2, 0) / keys.length);
    expect(rms).toBeGreaterThan(0.008);
    // another salt or version moves the prices
    const other = sellTable({ ...RATES, salt: `${RATES.salt}-other` });
    expect(Object.keys(other.units).filter((key) => other.units[key] !== t.units[key]).length).toBeGreaterThan(keys.length / 2);
  });

  it("the keyed hash is real SHA-256 and HMAC-SHA256", () => {
    expect(hex(sha256(new TextEncoder().encode("abc")))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(hex(sha256(new Uint8Array(0)))).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    // RFC 4231 test case 2
    expect(hex(hmacSha256("Jefe", "what do ya want for nothing?"))).toBe("5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843");
    // a key longer than the block (RFC 4231 test case 6)
    expect(hex(hmacSha256(new Uint8Array(131).fill(0xaa), "Test Using Larger Than Block-Size Key - Hash Key First"))).toBe(
      "60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54",
    );
  });
});

// ---------------------------------------------------------------- fuzz

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FINISHES = ["tafisa-sheer-beauty", "tafisa-white--", "egger-u961-st2", "wilsonart-7949", "agt-1001", "shinnoki-s4-pure-walnut", "paint:navy", "paint:soft-white"];
const COUNTERS = ["raphael-calacatta-statuario", "raphael-patagonia", "none", "own"];
const DOORS: DoorStyle[] = ["slab", "slim-shaker", "shaker"];
const HARDWARE: HardwareStyle[] = ["brass", "black", "steel", "push"];
const SHAPES: KitchenShape[] = ["one-wall", "L", "U", "galley"];
const KINDS: AreaKind[] = ["kitchen", "vanity", "closet", "paneling", "builtin", "bar"];
const CODES = [
  "B24", "B15", "DB30", "DB18", "DWR24", "SB36", "SB33", "LS36/42", "BLS36", "BBC42", "BC36", "TB18", "W3018", "W3036", "W33X36", "W1542", "W2742",
  "WC2442", "WBC2436", "BWC2430", "WS3036", "W361824", "W304218", "TP302494.8", "TP2496", "OV30", "F3", "UF3", "FV3", 'F3-1/2"32', 'F1"94.8',
  "REF36", "DW", "R30", "RH36", "CRN96", "VDB24",
];

function randomSpec(r: () => number, i: number): ProjectSpec {
  const pick = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)];
  const int = (lo: number, hi: number) => Math.round(lo + r() * (hi - lo));
  const mats = (): Materials => ({ door: pick(DOORS), finish: pick(FINISHES), counter: pick(COUNTERS), hardware: pick(HARDWARE) });
  const n = i % 17 === 0 ? 1 : int(1, 4);
  const areas: Area[] = [];
  for (let j = 0; j < n; j++) {
    const kind = i % 17 === 0 ? "paneling" : pick(KINDS);
    const a: Area = { id: `a${j}`, kind, name: `Area ${j + 1}` };
    if (r() < 0.3) a.materials = r() < 0.5 ? mats() : { finish: pick(FINISHES) };
    switch (kind) {
      case "kitchen": {
        const shape = pick(SHAPES);
        const walls = Array.from({ length: shape === "one-wall" ? 1 : shape === "U" ? 3 : 2 }, () => int(60, 260));
        a.kitchen = {
          ...defaultKitchen(),
          shape,
          walls,
          uppers: r() < 0.8,
          upperHeight: pick([30, 36, 42]),
          ceiling: pick([96, 108, 120]),
          tallUnits: int(0, 2),
          island: r() < 0.5 ? { length: int(48, 144), depth: pick([24, 36, 42]), seats: r() < 0.5 } : undefined,
          peninsula: (shape === "one-wall" || shape === "L") && r() < 0.3 ? { length: int(48, 96), depth: pick([30, 36, 42]), seats: r() < 0.5 } : undefined,
          appliances: {
            sink: r() < 0.9,
            dishwasher: r() < 0.8,
            range: r() < 0.8,
            rangeWidth: pick([30, 36]),
            fridge: r() < 0.8,
            fridgeWidth: pick([30, 36]),
            hood: r() < 0.5,
          },
          cabinets: r() < 0.25 ? Array.from({ length: int(3, 25) }, () => ({ ...parseCabinetCode(pick(CODES))!, qty: int(1, 2) })) : undefined,
        };
        break;
      }
      case "vanity":
        a.vanity = { width: int(18, 96), depth: pick([18, 21, 22]), sinks: pick([1, 2] as const), mount: pick(["floating", "standing"] as const) };
        break;
      case "closet":
        a.closet = { type: pick(["reach-in", "walk-in"] as const), walls: Array.from({ length: int(1, 3) }, () => int(30, 160)), height: int(60, 108), doors: r() < 0.5 };
        break;
      case "paneling":
        a.paneling = i % 17 === 0 ? { length: 24, height: 24, style: "flat" } : { length: int(24, 400), height: int(24, 120), style: pick(["flat", "shaker", "fluted"] as const) };
        break;
      case "builtin":
        a.builtin = { type: pick(["bookcase", "media", "bench", "desk", "pantry", "mudroom"] as const), length: int(24, 220), height: int(18, 108), depth: int(12, 24) };
        break;
      case "bar":
        a.bar = { length: int(48, 240), backBar: r() < 0.5, seats: r() < 0.5 };
        break;
    }
    areas.push(a);
  }
  const spec: ProjectSpec = { version: 1, areas, materials: mats() };
  if (r() < 0.3) spec.install = false;
  if (r() < 0.2) spec.source = { pages: int(1, 60), files: 1, read: "ai" };
  if (r() < 0.35) {
    spec.extras = Array.from({ length: int(1, 3) }, (_, k) => {
      const price = Math.round(r() * 500000) / 100;
      return r() < 0.5 ? { id: `x${k}`, label: "Extra", price } : { id: `x${k}`, label: "Extra", price, cost: Math.round(price * (0.4 + r() * 0.5) * 100) / 100 };
    });
  }
  return spec;
}

const cents = (v: number) => Math.round(v * 100);

describe("customer price equals the cost report", () => {
  const table = sellTable();
  const k = markup();
  const r = rng(20261127);

  it("for 200 random projects", () => {
    let withMinimum = 0;
    let withExtras = 0;
    let withHand = 0;
    for (let i = 0; i < 200; i++) {
      const spec = randomSpec(r, i);
      const rep = costReport(spec);
      const cust = customerPrice(spec, table);
      const tag = `spec ${i}: ${JSON.stringify(spec).slice(0, 300)}`;

      // the browser's price is the report's customer price, and the internal total matches it to the cent
      expect(rep.customer, tag).toEqual(cust);
      expect(cents(rep.totals.sell), tag).toBe(cents(cust.total.mid));
      expect(cust.areas.reduce((s, a) => s + cents(a.mid), 0), tag).toBe(cents(cust.total.mid));
      expect(cust.areas.map((a) => a.areaId)).toEqual(spec.areas.map((a) => a.id));

      // whole dollars everywhere the customer looks
      for (const p of [...cust.areas, cust.total]) expect(Number.isInteger(p.mid), tag).toBe(true);

      // each line: sell = cost x markup x the unit's private shift (whole-dollar units)
      for (const l of rep.lines) {
        expect(Math.abs(l.cost * k - l.sell), `${tag} ${l.key}`).toBeLessThanOrEqual(l.cost * k * JITTER + 0.5 * l.qty + 0.05);
        const perUnit = l.key === "install-lf" ? RATES.install.perFt : l.key === "design-hr" ? RATES.designHour : 0;
        expect(Math.abs(l.labor - l.qty * perUnit), `${tag} ${l.key}`).toBeLessThan(0.01);
        expect(cents(l.cost)).toBe(cents(l.material + l.labor + l.sub));
      }

      // totals arithmetic
      const t = rep.totals;
      expect(cents(t.direct)).toBe(cents(t.material + t.labor + t.sub));
      expect(cents(t.overhead)).toBe(cents(t.direct * RATES.overhead));
      expect(cents(t.contingency)).toBe(cents(t.direct * RATES.contingency));
      expect(cents(t.floor)).toBe(cents(t.direct + t.overhead + t.contingency));
      expect(cents(t.floor + t.profit)).toBe(cents(t.sell));
      // installation: its lines plus any top-up to the smallest install; the rest of labor is design
      const installLines = rep.lines.filter((l) => l.key === "install-lf").reduce((s, l) => s + l.labor, 0);
      expect(t.install, tag).toBeCloseTo(installLines + rep.installMinimumCost, 1);
      if (t.installFt > 0) expect(t.install, tag).toBeGreaterThanOrEqual(RATES.install.minimum - 0.01);
      expect(t.labor - t.install, tag).toBeCloseTo(t.designHrs * RATES.designHour, 1);
      expect(t.margin).toBeCloseTo(t.sell > 0 ? t.profit / t.sell : 0, 3);
      const lineMaterial = rep.lines.reduce((s, l) => s + l.material, 0);
      expect(Math.abs(lineMaterial - t.material)).toBeLessThan(0.01 * rep.lines.length + 0.01);
      const extrasCost = rep.extras.reduce((s, e) => s + e.cost, 0);
      const lineSub = rep.lines.reduce((s, l) => s + l.sub, 0);
      expect(Math.abs(lineSub + extrasCost - t.sub)).toBeLessThan(0.01 * (rep.lines.length + rep.extras.length) + 0.01);

      // the minimum job
      if (cust.total.mid > 0) expect(cust.total.mid).toBeGreaterThanOrEqual(RATES.minimum);
      if (rep.minimumAdded > 0) withMinimum++;

      // standard markup: profit is RATES.profit on the floor, give or take the private shift
      // (no owner extras at their own cost, no minimum bump)
      const standard = (spec.extras || []).every((e) => e.cost === undefined);
      if (spec.extras?.length) withExtras++;
      if (standard && rep.minimumAdded === 0) {
        const qty = rep.lines.reduce((s, l) => s + l.qty, 0);
        const plain = t.floor * (1 + RATES.profit);
        // a held price (bigger never costs less) goes on top of it, and the report says how much
        expect(Math.abs(t.sell - rep.heldAdded - plain), tag).toBeLessThanOrEqual(plain * JITTER + 0.5 * qty + 0.01 * (rep.lines.length + rep.extras.length) + 1);
      }

      // ranges
      for (const p of cust.areas) {
        expect(p.low).toBeLessThanOrEqual(p.high);
        // one room is the whole job: its range is the total's range, the minimum included
        if (cust.areas.length === 1) expect([p.low, p.high], tag).toEqual([cust.total.low, cust.total.high]);
        else if (rep.minimumAdded === 0) {
          expect(p.low).toBe(roundPrice(p.mid * table.rangeLow));
          expect(p.high).toBe(roundPrice(p.mid * table.rangeHigh));
        }
      }
      // the parts of the price add up to the range shown, and a small part never reads $0
      const gs = cust.groups || [];
      if (gs.length) {
        expect(gs.reduce((t, g) => t + g.low, 0), tag).toBe(cust.total.low);
        expect(gs.reduce((t, g) => t + g.high, 0), tag).toBe(cust.total.high);
        for (const g of gs) expect(g.high, tag).toBeGreaterThan(0);
      }
      // the total's low end never shows under the minimum job
      const tot = cust.total;
      expect(tot.low).toBe(Math.max(roundPrice(tot.mid * table.rangeLow), table.minimum));
      expect(tot.high).toBe(Math.max(roundPrice(tot.mid * table.rangeHigh), table.minimum));

      // hand-priced jobs still carry their numbers (the owner sees them)
      if ((spec.source?.pages || 0) > 30) expect(cust.handPriced, tag).toBeDefined();
      if (cust.total.mid > HAND_PRICE_OVER) expect(cust.handPriced, tag).toBeDefined();
      if (cust.handPriced) {
        withHand++;
        expect(cust.total.mid).toBeGreaterThan(0);
        expect(cust.handPriced.reason).not.toMatch(/\u2014/);
      }
    }
    expect(withMinimum).toBeGreaterThan(0);
    expect(withExtras).toBeGreaterThan(20);
    expect(withHand).toBeGreaterThan(5);
  }, 60_000);

  it("for 120 random projects with copies, business jobs and skipped pages", () => {
    const r2 = rng(20261128);
    let copies = 0;
    let hand = 0;
    for (let i = 0; i < 120; i++) {
      const spec = randomSpec(r2, i);
      for (const a of spec.areas) if (r2() < 0.3) a.count = 1 + Math.floor(r2() * 3);
      if (r2() < 0.15) spec.projectType = r2() < 0.5 ? "business" : "home";
      if (r2() < 0.15) spec.source = { ...(spec.source || {}), read: "partial", skipped: Math.floor(r2() * 3) };
      const rep = costReport(spec);
      const cust = customerPrice(spec, table);
      const tag = `spec ${i}: ${JSON.stringify(spec).slice(0, 300)}`;
      expect(rep.customer, tag).toEqual(cust);
      expect(cents(rep.totals.sell), tag).toBe(cents(cust.total.mid));
      expect(cust.areas.reduce((s, a) => s + cents(a.mid), 0), tag).toBe(cents(cust.total.mid));
      if (spec.areas.some((a) => (a.count || 1) > 1)) copies++;
      if (spec.projectType === "business" || (spec.source?.skipped || 0) > 0 || spec.areas.some((a) => (a.count || 1) > 2)) expect(cust.handPriced, tag).toBeDefined();
      if (cust.handPriced) hand++;
    }
    expect(copies).toBeGreaterThan(20);
    expect(hand).toBeGreaterThan(20);
  });

  it("follows changed rates", () => {
    const install = { perFt: RATES.install.perFt + 15, minimum: RATES.install.minimum };
    const profit = RATES.profit + 0.08;
    const rates: Rates = { ...RATES, install, profit, version: "test" };
    const spec = randomSpec(rng(7), 1);
    const rep = costReport(spec, rates);
    expect(rep.customer).toEqual(customerPrice(spec, sellTable(rates)));
    expect(cents(rep.totals.sell)).toBe(cents(rep.customer.total.mid));
    expect(rep.totals.sell).toBeGreaterThan(costReport(spec).totals.sell);
    expect(rep.rates).toEqual({ install, designHour: RATES.designHour, overhead: RATES.overhead, contingency: RATES.contingency, profit });
  });
});

describe("minimum, extras and spreading", () => {
  const table = sellTable();
  const mats: Materials = { door: "slab", finish: "tafisa-sheer-beauty", counter: "raphael-calacatta-statuario", hardware: "brass" };

  it("small jobs are raised to the minimum, split over the areas", () => {
    const spec: ProjectSpec = {
      version: 1,
      materials: mats,
      // delivery only, so the smallest install does not lift the job over the minimum by itself
      install: false,
      areas: [
        { id: "p1", kind: "paneling", name: "Panel 1", paneling: { length: 24, height: 24, style: "flat" } },
        { id: "p2", kind: "paneling", name: "Panel 2", paneling: { length: 48, height: 24, style: "flat" } },
      ],
    };
    const rep = costReport(spec);
    expect(rep.customer.total.mid).toBe(RATES.minimum);
    expect(rep.totals.sell).toBe(RATES.minimum);
    expect(rep.minimumAdded).toBeGreaterThan(0);
    const [a, b] = rep.customer.areas;
    expect(cents(a.mid + b.mid)).toBe(cents(RATES.minimum));
    expect(b.mid).toBeGreaterThan(a.mid); // bigger area, bigger share
    expect(rep.totals.profit).toBeGreaterThan(rep.totals.floor * RATES.profit);
  });

  it("owner extras add their price and spread over the areas", () => {
    const base: ProjectSpec = {
      version: 1,
      materials: mats,
      areas: [
        { id: "k", kind: "kitchen", name: "Kitchen", kitchen: defaultKitchen() },
        { id: "v", kind: "vanity", name: "Vanity", vanity: { width: 36, depth: 21, sinks: 1, mount: "floating" } },
      ],
    };
    const before = customerPrice(base, table);
    const after = customerPrice({ ...base, extras: [{ id: "x", label: "Wine fridge panel", price: 1234 }] }, table);
    expect(after.total.mid - before.total.mid).toBe(1234);
    expect(after.areas[0].mid).toBeGreaterThan(before.areas[0].mid);
    expect(after.areas[1].mid).toBeGreaterThan(before.areas[1].mid);
    // cents on an extra still land on a whole-dollar total
    const cents56 = customerPrice({ ...base, extras: [{ id: "x", label: "Wine fridge panel", price: 1234.56 }] }, table);
    expect(Math.abs(cents56.total.mid - before.total.mid - 1234.56)).toBeLessThanOrEqual(1); // two whole-dollar roundings
    expect(Number.isInteger(cents56.total.mid)).toBe(true);
    const rep = costReport({ ...base, extras: [{ id: "x", label: "Wine fridge panel", price: 1234.56 }] });
    expect(rep.extras[0].cost).toBeCloseTo(1234.56 / markup(), 2);
    const own = costReport({ ...base, extras: [{ id: "x", label: "Stone sink", price: 1000, cost: 400 }] });
    expect(own.extras[0].cost).toBe(400);
  });

  it("a line with no price in the table fails loudly", () => {
    const spec: ProjectSpec = { version: 1, materials: mats, areas: [{ id: "k", kind: "kitchen", name: "Kitchen" }] };
    const broken: SellTable = { ...table, units: { ...table.units } };
    delete broken.units[unitKey({ key: "base-lf", tier: "tfl", door: "slab" })];
    expect(() => customerPrice(spec, broken)).toThrow(/No price/);
  });
});

describe("jobs we price by hand", () => {
  const table = sellTable();
  const mats: Materials = { door: "slab", finish: "tafisa-sheer-beauty", counter: "raphael-calacatta-statuario", hardware: "brass" };
  const kitchenArea: Area = { id: "k", kind: "kitchen", name: "Kitchen", kitchen: defaultKitchen() };
  const job = (areas: Area[], extra: Partial<ProjectSpec> = {}): ProjectSpec => ({ version: 1, materials: mats, areas, ...extra });

  it("a normal kitchen gets an instant range", () => {
    const p = customerPrice(job([kitchenArea], { source: { pages: 12, files: 1, read: "ai" } }), table);
    expect(p.handPriced).toBeUndefined();
  });

  it("big plan sets, long bars, lots of paneling and very big totals are priced by hand", () => {
    const cases: Array<[string, ProjectSpec]> = [
      ["31 pages", job([kitchenArea], { source: { pages: 31, files: 2, read: "ai" } })],
      ["21 ft bar", job([{ id: "b", kind: "bar", name: "Bar", bar: { length: 252, backBar: false, seats: true } }])],
      [
        "410 sq ft of paneling",
        job([
          { id: "p1", kind: "paneling", name: "Lobby", paneling: { length: 360, height: 96, style: "flat" } },
          { id: "p2", kind: "paneling", name: "Hall", paneling: { length: 300, height: 96, style: "shaker" } },
        ]),
      ],
      ["a very big job", job(Array.from({ length: 8 }, (_, i) => ({ ...kitchenArea, id: `k${i}`, name: `Kitchen ${i + 1}`, kitchen: { ...defaultKitchen(), shape: "U" as const, walls: [180, 240, 180], tallUnits: 2, island: { length: 120, depth: 42, seats: true } } })))],
    ];
    for (const [what, spec] of cases) {
      const p = customerPrice(spec, table);
      expect(p.handPriced, what).toBeDefined();
      expect(p.handPriced!.reason, what).toMatch(/by hand/);
      expect(p.handPriced!.reason).not.toMatch(/\u2014|\$|\d{3}/);
      // the numbers are still there for the owner, and the report agrees
      expect(p.total.mid, what).toBeGreaterThan(0);
      expect(costReport(spec).customer).toEqual(p);
    }
    // just under each line: instant
    expect(customerPrice(job([kitchenArea], { source: { pages: 30 } }), table).handPriced).toBeUndefined();
    expect(customerPrice(job([{ id: "b", kind: "bar", name: "Bar", bar: { length: 240, backBar: false, seats: true } }]), table).handPriced).toBeUndefined();
    const panels = job([{ id: "p", kind: "paneling", name: "Wall", paneling: { length: 600, height: 96, style: "flat" } }]);
    expect(takeoff(panels).find((l) => l.key === "panel-flat-sf")!.qty).toBe(400);
    expect(customerPrice(panels, table).handPriced).toBeUndefined();
  });

  // Round 2: a 22 page restaurant split into areas that are each under the limits got an
  // instant price about 3x too low. Commercial jobs and big mixes are priced by hand now.
  const restaurant: Area[] = [
    { id: "b1", kind: "bar", name: "Main bar", bar: { length: 240, backBar: true, seats: true } },
    { id: "b2", kind: "bar", name: "Service bar", bar: { length: 144, backBar: true, seats: false } },
    { id: "b3", kind: "paneling", name: "Dining wainscot", paneling: { length: 1100, height: 48, style: "shaker" } },
    { id: "b4", kind: "builtin", name: "Banquette", builtin: { type: "bench", length: 480, height: 18, depth: 24 } },
    { id: "b5", kind: "builtin", name: "Host stand", builtin: { type: "desk", length: 60, height: 42, depth: 24 } },
    { id: "b6", kind: "builtin", name: "Wine display", builtin: { type: "bookcase", length: 192, height: 108, depth: 16 } },
    { id: "b7", kind: "kitchen", name: "Server station", kitchen: { ...defaultKitchen(), shape: "one-wall", walls: [144], appliances: { sink: true, dishwasher: false, range: false, fridge: false, hood: false } } },
  ];
  const bar = (id: string, length: number): Area => ({ id, kind: "bar", name: "Bar", bar: { length, backBar: false, seats: true } });
  const vanity = (id: string): Area => ({ id, kind: "vanity", name: "Vanity", vanity: { width: 36, depth: 21, sinks: 1, mount: "floating" } });

  it("the split-up restaurant is priced by hand, for more than one reason", () => {
    const read = { pages: 22, files: 1, read: "ai" as const };
    const typed = customerPrice(job(restaurant, { source: read }), table);
    expect(typed.handPriced).toBeDefined(); // two bars, 32 ft, and a bar with other woodwork
    const business = customerPrice(job(restaurant, { source: read, projectType: "business" }), table);
    expect(business.handPriced!.reason).toBe(HAND_REASONS.business);
    expect(business.total.mid).toBe(typed.total.mid); // the numbers are still there for the owner
    expect(costReport(job(restaurant, { source: read, projectType: "business" })).customer).toEqual(business);
  });

  it("business jobs, skipped pages, long bars added up, a bar with other woodwork, many areas and repeated units", () => {
    const cases: Array<[string, ProjectSpec, string]> = [
      ["business kitchen", job([kitchenArea], { projectType: "business" }), HAND_REASONS.business],
      ["skipped pages", job([kitchenArea], { source: { pages: 12, read: "partial", skipped: 3 } }), HAND_REASONS.skipped],
      ["two bars, 21 ft together", job([bar("a", 132), bar("b", 120)]), HAND_REASONS.bars],
      ["one bar used twice", job([{ ...bar("a", 132), count: 2 }]), HAND_REASONS.bars],
      [
        "bar, banquette and paneling",
        job([bar("a", 96), { id: "s", kind: "builtin", name: "Banquette", builtin: { type: "bench", length: 120, height: 18, depth: 20 } }, { id: "p", kind: "paneling", name: "Wainscot", paneling: { length: 240, height: 42, style: "shaker" } }]),
        HAND_REASONS.barAndMore,
      ],
      ["9 vanities", job(Array.from({ length: 9 }, (_, i) => vanity(`v${i}`))), HAND_REASONS.areas],
      ["5 vanities, 2 of each", job(Array.from({ length: 5 }, (_, i) => ({ ...vanity(`v${i}`), count: 2 }))), HAND_REASONS.areas],
      ["8 typical units", job([{ ...kitchenArea, name: "Typical unit kitchen", count: 8 }]), HAND_REASONS.copies],
      ["3 typical units", job([{ ...kitchenArea, count: 3 }]), HAND_REASONS.copies],
    ];
    for (const [what, spec, reason] of cases) {
      const p = customerPrice(spec, table);
      expect(p.handPriced?.reason, what).toBe(reason);
      expect(p.handPriced!.reason).not.toMatch(/\u2014|\$|\d/);
      expect(p.total.mid, what).toBeGreaterThan(0);
      expect(costReport(spec).customer, what).toEqual(p);
    }
    // just under each line: instant
    const instant: Array<[string, ProjectSpec]> = [
      ["a home kitchen", job([kitchenArea], { projectType: "home" })],
      ["a partial read with nothing skipped", job([kitchenArea], { source: { pages: 12, read: "partial", skipped: 0 } })],
      ["two bars, 20 ft together", job([bar("a", 120), bar("b", 120)])],
      ["a bar and one other area", job([bar("a", 96), vanity("v"), kitchenArea])],
      ["8 vanities", job(Array.from({ length: 8 }, (_, i) => vanity(`v${i}`)))],
      ["2 typical units", job([{ ...kitchenArea, count: 2 }])],
    ];
    for (const [what, spec] of instant) expect(customerPrice(spec, table).handPriced, what).toBeUndefined();
  });

  it("two of an area cost twice the area", () => {
    const one = customerPrice(job([vanity("v"), kitchenArea]), table);
    const two = customerPrice(job([{ ...vanity("v"), count: 2 }, kitchenArea]), table);
    const lines1 = costReport(job([vanity("v"), kitchenArea])).lines.filter((l) => l.areaId === "v");
    const lines2 = costReport(job([{ ...vanity("v"), count: 2 }, kitchenArea])).lines.filter((l) => l.areaId === "v");
    const sum = (ls: typeof lines1) => ls.reduce((s, l) => s + cents(l.sell), 0);
    expect(Math.abs(sum(lines2) - 2 * sum(lines1))).toBeLessThanOrEqual(lines1.length);
    expect(two.total.mid).toBeGreaterThan(one.total.mid);
  });

  it("sizes that cannot fit together are not priced as if they did", () => {
    const words = HAND_REASONS.sizes;
    expect(words).toBe("Some sizes do not fit together. We will check them with you.");
    const lay = (checks: AreaLayout["checks"]): AreaLayout => ({ ...layoutArea(kitchenArea), checks });
    const spec = job([kitchenArea]);
    const lines = takeoff(spec);
    const reason = (checks: AreaLayout["checks"]) => handPricedReason(spec, lines, 20000, [lay(checks)]);
    // a walkway under 30 in (today's "aisle" check and the "walkway" check), from its value or its words
    expect(reason([{ id: "walkway", ok: false, text: "Walkway", why: "The tightest walkway is 22 in; 42 in is comfortable." }])).toBe(words);
    expect(reason([{ id: "aisle", ok: false, text: "42 in walkway between counters", why: "The tightest walkway is 5 in; 42 in is comfortable." }])).toBe(words);
    expect(reason([{ id: "walkway", ok: false, text: "Walkway", value: 29 }])).toBe(words);
    // the layout's "fit" check
    expect(reason([{ id: "fit", ok: false, text: "Everything fits", why: "The island is longer than the room." }])).toBe(words);
    // tight but buildable, or passed: instant
    expect(reason([{ id: "walkway", ok: false, text: "Walkway", why: "The tightest walkway is 36 in; 42 in is comfortable." }])).toBeUndefined();
    expect(reason([{ id: "walkway", ok: false, text: "Walkway", value: 30 }])).toBeUndefined();
    expect(reason([{ id: "fit", ok: true, text: "Everything fits" }, { id: "aisle", ok: true, text: "42 in walkway" }])).toBeUndefined();
    expect(reason([{ id: "triangle", ok: false, text: "Work triangle", why: "The walk between them is 1.4 ft" }])).toBeUndefined();
    // and every real layout that says so prices by hand, browser and server alike
    const tight: Area = { id: "k", kind: "kitchen", name: "Kitchen", kitchen: { ...defaultKitchen(), shape: "L", walls: [60, 120], peninsula: { length: 72, depth: 36, seats: true } } };
    const real = job([tight]);
    const p = customerPrice(real, table);
    if (impossibleLayout(layoutArea(tight))) expect(p.handPriced?.reason).toBe(words);
    else expect(p.handPriced?.reason).not.toBe(words);
    expect(costReport(real).customer).toEqual(p);
  });
});

describe("roundPrice and payment schedules", () => {
  it("rounds to friendly steps", () => {
    expect(roundPrice(0)).toBe(0);
    expect(roundPrice(2549)).toBe(2500);
    expect(roundPrice(9949)).toBe(9900);
    expect(roundPrice(12380)).toBe(12500);
    expect(roundPrice(12370)).toBe(12250);
    expect(roundPrice(51499)).toBe(51000);
    expect(roundPrice(51500)).toBe(52000);
  });

  it("homeowner and designer: 50 / 40 / 10", () => {
    for (const role of ["homeowner", "designer"] as const) {
      const rows = paymentSchedule(role, 18533.33);
      expect(rows.map((r) => r.pct)).toEqual([50, 40, 10]);
      expect(rows.reduce((s, r) => s + r.amount, 0)).toBe(18533);
      for (const r of rows) expect(Number.isInteger(r.amount)).toBe(true);
      expect(rows[0].amount).toBe(9267);
    }
  });

  it("contractor: 35 / 30 / 30 / 5, net 30", () => {
    const rows = paymentSchedule("contractor", 100001);
    expect(rows.map((r) => r.pct)).toEqual([35, 30, 30, 5]);
    expect(rows.reduce((s, r) => s + r.amount, 0)).toBe(100001);
    expect(rows.slice(1).every((r) => /net 30/.test(r.when))).toBe(true);
    for (const r of rows) expect(`${r.label} ${r.when}`).not.toMatch(/\u2014/);
  });
});

describe("installation", () => {
  const table = sellTable();
  const mats: Materials = { door: "slab", finish: "tafisa-sheer-beauty", counter: "raphael-calacatta-statuario", hardware: "brass" };
  const oneWall = (length: number): Area => ({
    id: "k",
    kind: "kitchen",
    name: "Kitchen",
    kitchen: { ...defaultKitchen(), shape: "one-wall", walls: [length], uppers: true, island: undefined, tallUnits: 0 },
  });
  const job = (areas: Area[], install?: boolean): ProjectSpec => ({ version: 1, materials: mats, areas, ...(install === undefined ? {} : { install }) });
  const installFt = (spec: ProjectSpec) => takeoff(spec).filter((l) => l.key === "install-lf").reduce((s, l) => s + l.qty, 0);

  it("costs $50 a foot of cabinets, base and the wall cabinets over it counted once", () => {
    const spec = job([oneWall(144)]);
    const lines = takeoff(spec);
    const base = lines.find((l) => l.key === "base-lf")!.qty;
    const wall = lines.find((l) => l.key === "wall-lf")?.qty || 0;
    const ft = installFt(spec);
    expect(wall).toBeGreaterThan(0);
    // one wall of 12 ft: the installer is paid for the wall once, not for base plus wall
    expect(ft).toBeLessThanOrEqual(12.01);
    expect(ft).toBeGreaterThanOrEqual(Math.min(base, 12) - 0.01);
    expect(ft).toBeLessThan(base + wall - 1);
    const rep = costReport(spec);
    const line = rep.lines.find((l) => l.key === "install-lf")!;
    expect(line.labor).toBeCloseTo(line.qty * RATES.install.perFt, 2);
    expect(line.material).toBe(0);
    expect(rep.totals.installFt).toBeCloseTo(ft, 2);
  });

  it("never costs less than the smallest install", () => {
    const vanity: Area = { id: "v", kind: "vanity", name: "Vanity", vanity: { width: 30, depth: 21, sinks: 1, mount: "standing" } };
    const spec = job([vanity]);
    const ft = installFt(spec);
    expect(ft * RATES.install.perFt).toBeLessThan(RATES.install.minimum);
    const rep = costReport(spec);
    expect(rep.totals.install).toBeCloseTo(RATES.install.minimum, 2);
    expect(rep.installMinimumCost).toBeCloseTo(RATES.install.minimum - ft * RATES.install.perFt, 2);
    const installSell = rep.lines.filter((l) => l.key === "install-lf").reduce((s, l) => s + l.sell, 0) + rep.installMinimumAdded;
    expect(installSell).toBeCloseTo(table.installMinimum!, 2);
    expect(cents(rep.totals.sell)).toBe(cents(rep.customer.total.mid));
  });

  it("can be left out, and the price says what it adds", () => {
    const areas = [oneWall(168), { id: "c", kind: "closet", name: "Closet", closet: { type: "reach-in", walls: [96], height: 96, doors: true } } as Area];
    const withIt = customerPrice(job(areas), table);
    const without = customerPrice(job(areas, false), table);
    expect(withIt.install).toEqual({ included: true, amount: withIt.total.mid - without.total.mid });
    expect(without.install).toEqual({ included: false, amount: withIt.install!.amount });
    expect(withIt.install!.amount).toBeGreaterThan(0);
    expect(takeoff(job(areas, false)).some((l) => l.key === "install-lf")).toBe(false);
    // every other line keeps its price
    const sells = (spec: ProjectSpec) => costReport(spec).lines.filter((l) => l.key !== "install-lf").map((l) => [l.key, l.areaId, l.sell]);
    expect(sells(job(areas, false))).toEqual(sells(job(areas)));
    const rep = costReport(job(areas, false));
    expect(rep.totals.install).toBe(0);
    expect(rep.totals.installFt).toBe(0);
    expect(rep.installMinimumAdded).toBe(0);
  });

  it("counts every copy of a room", () => {
    const one = installFt(job([oneWall(120)]));
    const two = installFt(job([{ ...oneWall(120), count: 2 }]));
    expect(two).toBeCloseTo(one * 2, 1);
  });

  it("a cabinet list shares the wall between base and wall cabinets", () => {
    const k = oneWall(144);
    k.kitchen!.cabinets = ["B24", "B24", "SB36", "B36", "W3036", "W3036", "W2436"].map((code) => ({ ...parseCabinetCode(code)!, qty: 1 }));
    const ft = installFt(job([k]));
    // 10 ft of base, 7 ft of wall above it: 10 ft to install
    expect(ft).toBeCloseTo(10, 1);
  });
});
