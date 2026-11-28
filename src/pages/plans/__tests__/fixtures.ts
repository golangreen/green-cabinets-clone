// Test data for the proposal and review pages: a kitchen, two vanities and a closet.
// The cost numbers are made up for tests (the real ones only exist on the server).
import type { CostLine, CostReport, CustomerPrice, ProjectSpec } from "@plans/types.ts";
import { takeoff } from "@plans/takeoff.ts";
import { roundPrice } from "@plans/sell.ts";

export const SPEC: ProjectSpec = {
  version: 1,
  materials: { door: "slim-shaker", finish: "tafisa-sheer-beauty", counter: "raphael-calacatta-statuario", hardware: "brass" },
  areas: [
    {
      id: "kitchen",
      kind: "kitchen",
      name: "Kitchen",
      kitchen: {
        shape: "L",
        walls: [156, 120],
        uppers: true,
        upperHeight: 36,
        ceiling: 108,
        tallUnits: 1,
        island: { length: 96, depth: 40, seats: true },
        appliances: { sink: true, dishwasher: true, range: true, rangeWidth: 36, fridge: true, fridgeWidth: 36, hood: true },
      },
      sources: [{ page: 0, box: [200, 150, 600, 700] }],
      confidence: 0.86,
      notes: "Range wall shows a 36 in pro range.",
    },
    {
      id: "primary-vanity",
      kind: "vanity",
      name: "Primary bath vanity",
      vanity: { width: 72, depth: 21, sinks: 2, mount: "floating" },
      materials: { finish: "shinnoki-s4-natural-oak", counter: "raphael-venatino-white" },
      check: "Please check the vanity width.",
      confidence: 0.55,
    },
    { id: "powder", kind: "vanity", name: "Powder room vanity", vanity: { width: 30, depth: 18, sinks: 1, mount: "floating" } },
    { id: "hall-closet", kind: "closet", name: "Hall closet", closet: { type: "reach-in", walls: [60], height: 96, doors: true } },
  ],
  extras: [{ id: "x1", label: "Panel-ready fridge front", price: 1450, cost: 600 }],
};

const UNIT: Record<string, [number, number, number, number]> = {
  // material, shop hrs, install hrs, outsourced (per unit)
  "base-lf": [62, 1.2, 0.4, 0],
  "wall-lf": [38, 0.7, 0.3, 0],
  "tall-lf": [98, 1.8, 0.6, 0],
  "island-back-sf": [9, 0.11, 0.05, 0],
  "end-panel-ea": [70, 1, 0.4, 0],
  "vanity-lf": [70, 1.4, 0.5, 0],
  "vanity-float-ea": [40, 0.5, 1.5, 0],
  "closet-lf": [90, 1.7, 0.6, 0],
  "closet-door-sf": [8, 0.14, 0.05, 0],
  "counter-sf": [0, 0, 0, 40],
  "hardware-ea": [9, 0.05, 0.1, 0],
  "delivery-ea": [180, 0, 4, 0],
  "design-hr": [0, 1, 0, 0],
};
// Example markup only: (1 + 0.1 overhead + 0.05 contingency) x (1 + 0.12 profit), the example rates below.
const F = 1.288;

export function fakeReport(spec: ProjectSpec = SPEC): CostReport & { extras: Array<{ id: string; label: string; price: number; cost: number }> } {
  const lines: CostLine[] = takeoff(spec).map((l) => {
    const [m, s, i, sub] = UNIT[l.key] || [20, 0.3, 0.1, 0];
    // example numbers only: the old example hours are folded into the built cost, like the real rates
    const own = l.key === "install-lf" ? 40 : l.key === "design-hr" ? 65 : 0;
    const material = own ? 0 : l.qty * (m + (s + i) * 65);
    const labor = l.qty * own;
    const cost = material + labor + l.qty * sub;
    return { ...l, material, labor, sub: l.qty * sub, cost, sell: cost * F };
  });
  // Like the server: added items are in the totals (as outsourced cost) and listed in `extras`, not in lines.
  const extras = (spec.extras || []).map((x) => ({ id: x.id, label: x.label, price: x.price, cost: x.cost ?? x.price / F }));
  const sum = (k: keyof CostLine) => lines.reduce((s, l) => s + (Number(l[k]) || 0), 0);
  const material = sum("material");
  const labor = sum("labor");
  const sub = sum("sub") + extras.reduce((s, x) => s + x.cost, 0);
  const direct = material + labor + sub;
  const overhead = direct * 0.1;
  const contingency = direct * 0.05;
  const floor = direct + overhead + contingency;
  const sell = sum("sell") + extras.reduce((s, x) => s + x.price, 0);
  const profit = sell - floor;
  const areaSell = spec.areas.map((a) => lines.filter((l) => l.areaId === a.id).reduce((s, l) => s + l.sell, 0));
  const all = areaSell.reduce((s, v) => s + v, 0) || 1;
  const range = (mid: number) => ({ low: roundPrice(mid * 0.93), high: roundPrice(mid * 1.12), mid });
  const customer: CustomerPrice = {
    areas: spec.areas.map((a, i) => ({ areaId: a.id, name: a.name, ...range((sell * areaSell[i]) / all) })),
    total: range(sell),
  };
  return {
    lines,
    totals: {
      material,
      labor,
      installFt: lines.filter((l) => l.key === "install-lf").reduce((s, l) => s + l.qty, 0),
      install: lines.filter((l) => l.key === "install-lf").reduce((s, l) => s + l.labor, 0),
      designHrs: lines.filter((l) => l.key === "design-hr").reduce((s, l) => s + l.qty, 0),
      sub,
      direct,
      overhead,
      contingency,
      floor,
      profit,
      sell,
      margin: profit / sell,
    },
    rates: { install: { perFt: 40, minimum: 400 }, designHour: 65, overhead: 0.1, contingency: 0.05, profit: 0.12 },
    customer,
    extras,
  };
}

const img = (name: string) => `https://files.test/${name}`;
const files = () => ({
  plan: [{ name: "Example St plans.pdf", url: img("plans.pdf"), type: "application/pdf", size: 2_000_000 }],
  // The flow names marked pages page-<page no>-<file slug>.jpg (submit.ts).
  marked: [{ name: "page-1-Example-St-plans.jpg", url: img("marked-1.jpg"), type: "image/jpeg", size: 200_000 }],
  render3d: [
    { name: "kitchen-angle.png", url: img("kitchen-angle.png"), type: "image/png", size: 300_000 },
    { name: "kitchen-front.png", url: img("kitchen-front.png"), type: "image/png", size: 300_000 },
    { name: "primary-vanity-angle.png", url: img("primary-vanity-angle.png"), type: "image/png", size: 300_000 },
  ],
  drawing: [],
});

/** The server's customer view rounds every mid to whole hundreds (plan-quote publicPrice). */
export function publicPrice(cp: CustomerPrice): CustomerPrice {
  const r = (x: { low: number; high: number; mid?: number }) => ({ low: x.low, high: x.high, mid: Math.round((x.mid ?? (x.low + x.high) / 2) / 100) * 100 });
  return { ...cp, areas: cp.areas.map((a) => ({ ...a, ...r(a) })), total: r(cp.total) };
}

/** What `get` returns to the customer. `noMid`: the server leaves `mid` out; `hand`: priced by hand. */
export function customerView(opts: { final?: boolean; noMid?: boolean; hand?: boolean; spec?: ProjectSpec } = {}) {
  const base = opts.spec || SPEC;
  const report = fakeReport(base);
  report.customer = publicPrice(report.customer);
  if (opts.noMid) {
    report.customer = {
      areas: report.customer.areas.map(({ mid: _m, ...a }) => a as typeof a & { mid: number }),
      total: (({ mid: _m, ...t }) => t as typeof t & { mid: number })(report.customer.total),
    };
  }
  if (opts.hand) report.customer = { ...report.customer, handPriced: { reason: "A project this size gets a price from us by hand." } };
  const spec = { ...base, areas: base.areas.map(({ notes: _n, ...a }) => a), extras: (base.extras || []).map(({ id, label, price }) => ({ id, label, price })) };
  return {
    id: "8b7f3a52-4c1d-4e9a-9b7e-2f1c0d9a6e11",
    status: opts.final ? ("sent" as const) : ("new" as const),
    createdAt: "2026-11-27T15:30:00.000Z",
    firstName: "Sarah",
    role: "homeowner" as const,
    spec,
    customerPrice: report.customer,
    final: opts.final
      ? {
          price: 48_500,
          schedule: "homeowner" as const,
          rows: [
            { label: "Deposit", pct: 50, amount: 24_250, when: "To start" },
            { label: "Delivery", pct: 40, amount: 19_400, when: "When your cabinets are delivered" },
            { label: "Final", pct: 10, amount: 4_850, when: "When the install is done" },
          ],
          note: "Thank you for sending your plans. We can measure the week of December 7.",
          sentAt: "2026-11-28T14:00:00.000Z",
        }
      : null,
    files: files(),
    photos: [{ key: "kitchen-angle", areaId: "kitchen", view: "angle", url: img("photo-kitchen-angle.png"), createdAt: "2026-11-27T15:32:00.000Z" }],
  };
}

/** A draft: the owner made the island longer and added a room the customer has not been sent yet. */
export const DRAFT_SPEC: ProjectSpec = {
  ...SPEC,
  areas: [
    ...SPEC.areas.map((a) => (a.id === "kitchen" && a.kitchen ? { ...a, kitchen: { ...a.kitchen, island: { length: 120, depth: 40, seats: true } } } : a)),
    { id: "owner-closet-2", kind: "closet", name: "Coat closet", closet: { type: "reach-in", walls: [48], height: 96, doors: true } },
  ],
};

/**
 * What `review` returns to the owner (exact mids, never rounded). `draft`: the owner has unsent
 * edits, so spec, pricing and customerPrice are the draft's and livePrice / liveSpec the customer's.
 */
export function reviewView(opts: { final?: boolean; hand?: boolean; draft?: boolean } = {}) {
  const c = customerView(opts);
  const live = fakeReport();
  const report = opts.draft ? fakeReport(DRAFT_SPEC) : live;
  if (opts.hand) report.customer = { ...report.customer, handPriced: { reason: "A project this size gets a price from us by hand." } };
  if (opts.hand) live.customer = report.customer;
  return {
    id: c.id,
    status: c.status,
    createdAt: c.createdAt,
    updatedAt: c.createdAt,
    role: c.role,
    customer: { name: "Sarah Chen", email: "delivered@resend.dev", phone: "(347) 555-0142", address: "100 Example Ave, Brooklyn", zip: "11217", timing: "In the next 3 months", notes: "We love the natural oak look." },
    spec: opts.draft ? DRAFT_SPEC : SPEC,
    read: null,
    pricing: report,
    customerPrice: report.customer,
    submittedPrice: live.customer,
    hasDraft: Boolean(opts.draft),
    livePrice: live.customer,
    liveSpec: opts.draft ? SPEC : null,
    final: c.final,
    files: c.files,
    photos: c.photos,
    flags: [{ areaId: "primary-vanity", area: "Primary bath vanity", kind: "check", text: "Please check the vanity width." }],
    customerUrl: `https://greencabinetsny.com/price-my-plans/p/${c.id}#k=view-token`,
    emails: {},
  };
}
