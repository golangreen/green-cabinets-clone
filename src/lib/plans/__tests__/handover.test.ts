// How the customer gets it: we install it, we deliver it, or they pick it up.
import { describe, expect, it } from "vitest";
import { forZip, handover, needsDeliveryCheck, withHandover } from "@plans/area.ts";
import { DEFAULT_MATERIALS } from "@plans/catalog.ts";
import { costReport, sellTable } from "@plans/engine.ts";
import { defaultKitchen } from "@plans/layout.ts";
import { customerPrice, paymentSchedule, priceCents } from "@plans/sell.ts";
import { takeoff } from "@plans/takeoff.ts";
import type { Area, ProjectSpec } from "@plans/types.ts";

const kitchen = (walls = [144, 120]): Area => ({ id: "k", kind: "kitchen", name: "Kitchen", kitchen: { ...defaultKitchen(), shape: "L", walls } });
const spec = (over: Partial<ProjectSpec> = {}): ProjectSpec => ({ version: 1, areas: [kitchen()], materials: { ...DEFAULT_MATERIALS }, ...over });
const table = sellTable();
const mid = (s: ProjectSpec) => customerPrice(s, table).total.mid!;
const keys = (s: ProjectSpec) => new Set(priceCents(s, table).lines.map((l) => l.key));

describe("how the customer gets it", () => {
  it("is installed unless they say otherwise, and a pick up never comes with installation", () => {
    expect(handover(spec())).toBe("install");
    expect(handover(spec({ install: false }))).toBe("deliver");
    expect(handover(spec({ install: false, pickup: true }))).toBe("pickup");
    expect(handover(spec({ install: true, pickup: true }))).toBe("install");
    expect(handover(withHandover(spec(), "pickup"))).toBe("pickup");
    expect(withHandover(withHandover(spec(), "pickup"), "install")).not.toHaveProperty("pickup");
    expect(withHandover(withHandover(spec(), "pickup"), "deliver")).not.toHaveProperty("pickup");
  });

  it("takes delivery out of the price for a pick up, and keeps the design", () => {
    const [install, deliver, pickup] = (["install", "deliver", "pickup"] as const).map((h) => withHandover(spec(), h));
    expect([keys(install).has("install-lf"), keys(install).has("delivery-ea")]).toEqual([true, true]);
    expect([keys(deliver).has("install-lf"), keys(deliver).has("delivery-ea")]).toEqual([false, true]);
    expect([keys(pickup).has("install-lf"), keys(pickup).has("delivery-ea"), keys(pickup).has("design-hr")]).toEqual([false, false, true]);
    expect(takeoff(pickup).some((l) => l.key === "delivery-ea")).toBe(false);
    expect(mid(install)).toBeGreaterThan(mid(deliver));
    expect(mid(deliver)).toBeGreaterThan(mid(pickup));
  });

  it("costs us no van either", () => {
    const deliver = costReport(withHandover(spec(), "deliver"));
    const pickup = costReport(withHandover(spec(), "pickup"));
    expect(pickup.totals.sub).toBeLessThan(deliver.totals.sub);
    expect(pickup.totals.sell).toBe(priceCents(withHandover(spec(), "pickup"), table).total / 100);
  });

  it("a bigger kitchen never costs less when it is picked up", () => {
    let last = 0;
    for (let w = 96; w <= 192; w += 6) {
      const now = priceCents(withHandover(spec({ areas: [kitchen([w, 120])] }), "pickup"), table).total;
      expect(now, `${w} in`).toBeGreaterThanOrEqual(last);
      last = now;
    }
  });

  it("with or without stone, at every way to get it", () => {
    for (const h of ["install", "deliver", "pickup"] as const) {
      const stone = withHandover(spec(), h);
      const bare = { ...stone, materials: { ...stone.materials, counter: "none" } };
      expect(mid(stone)).toBeGreaterThan(mid(bare));
      expect(keys(bare).has("counter-sf")).toBe(false);
    }
  });

  it("asks nobody who picks it up about the distance", () => {
    expect(needsDeliveryCheck({ install: false }, "33101")).toBe(true);
    expect(needsDeliveryCheck({ install: false, pickup: true }, "33101")).toBe(false);
  });

  it("outside New York City no delivery money is in the price: we tell its price after we check the distance", () => {
    const deliver = withHandover(spec(), "deliver");
    const far = forZip(deliver, "33101");
    expect(far.far).toBe(true);
    expect(keys(far).has("delivery-ea")).toBe(false);
    expect(takeoff(far).some((l) => l.key === "delivery-ea")).toBe(false);
    expect(mid(far)).toBeLessThan(mid(deliver));
    // the same work as a pick up, to the cent
    expect(priceCents(far, table).total).toBe(priceCents(withHandover(spec(), "pickup"), table).total);
    expect(costReport(far).totals.sub).toBeLessThan(costReport(deliver).totals.sub);
  });

  it("the ZIP decides it, whatever was sent, and only for delivery", () => {
    expect(forZip({ ...withHandover(spec(), "deliver"), far: true }, "11222")).not.toHaveProperty("far");
    expect(forZip(spec(), "33101")).not.toHaveProperty("far");
    expect(forZip(withHandover(spec(), "pickup"), "33101")).not.toHaveProperty("far");
    // a mark left from before never takes the delivery out of an installed job
    expect(mid({ ...spec(), far: true })).toBe(mid(spec()));
  });

  it("the payment steps say pick up, never delivery", () => {
    for (const role of ["homeowner", "designer", "contractor"] as const) {
      const rows = paymentSchedule(role, 10000, "pickup");
      expect(rows.map((r) => `${r.label} ${r.when}`).join(" ")).not.toMatch(/deliver|install/i);
      expect(rows.reduce((t, r) => t + r.amount, 0)).toBe(10000);
      expect(paymentSchedule(role, 10000, "install")).toEqual(paymentSchedule(role, 10000));
      expect(paymentSchedule(role, 10000, "deliver")).toEqual(paymentSchedule(role, 10000, false));
    }
  });
});
