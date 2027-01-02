// What the emails say about plans sent alone, business jobs and delivery outside the city.
import { beforeAll, describe, expect, it } from "vitest";
import { costReport, sellTable } from "@plans/engine.ts";
import { customerPrice } from "@plans/sell.ts";
import { RATES } from "@plans/rates.example.ts";
import type { ProjectSpec } from "@plans/types.ts";
import { forZip, needsDeliveryCheck } from "@plans/area.ts";
import { DEFAULT_MATERIALS } from "@plans/catalog.ts";
import { makeArea } from "../areas";
import { quoteFlags } from "../../../../supabase/functions/_shared/plans-server/flags.ts";
import { drawnKitchen } from "./fixtures/drawnWords";
import { kitchenArea } from "./fixtures/kitchenSpecs";
import { finalEmail, ownerEmail, receiptEmail } from "../../../../supabase/functions/_shared/plans-server/emails.ts";

beforeAll(() => {
  (globalThis as unknown as { Deno: unknown }).Deno = { env: { get: () => undefined } };
});

const spec = (patch: Partial<ProjectSpec> = {}): ProjectSpec => ({ version: 1, areas: [makeArea("kitchen")], materials: { ...DEFAULT_MATERIALS }, ...patch });
const table = sellTable(RATES);
const receipt = (s: ProjectSpec, away = false, reason?: string) =>
  receiptEmail({ firstName: "Rosa", spec: s, price: { ...customerPrice(s, table), ...(reason ? { handPriced: { reason } } : {}) }, pageUrl: "https://x", away }).html;

describe("the customer's receipt", () => {
  it("plans alone: no design, no empty table", () => {
    const html = receipt(spec({ areas: [] }), false, "plans");
    expect(html).toContain("thank you for sending your plans");
    expect(html).toContain("We price your plans by hand.");
    expect(html).not.toMatch(/your design|everything you picked/);
  });
  it("business: the reason is the business, not the size", () => {
    expect(receipt(spec({ projectType: "business" }), false, "business")).toContain("We price business projects by hand.");
  });
  it("outside the city: no delivery promised in the price", () => {
    const html = receipt(spec({ install: false }), true);
    expect(html).toContain("We tell you the delivery price before you pay anything.");
    expect(html).not.toContain("building and delivery");
    expect(receipt(spec({ install: false }))).toContain("It includes design, building and delivery.");
  });
});

describe("the owner's email", () => {
  const mail = (zip: string) => {
    const s = spec({ install: false });
    return ownerEmail({ quoteId: "12345678-1", role: "homeowner", customer: { name: "R", email: "r@x.co", zip }, spec: s, report: costReport(s, RATES), flags: [], files: [], reviewUrl: "https://x", test: false }).html;
  };
  it("says at the top that it goes outside the city", () => {
    expect(mail("90210")).toContain("Outside New York City, ZIP 90210: delivery only.");
    expect(mail("11221")).not.toContain("Outside New York City");
  });
  it("names only what is in the price", () => {
    const html = (patch: Partial<ProjectSpec>, zip = "11221") => {
      const s = forZip(spec(patch), zip);
      return ownerEmail({ quoteId: "12345678-1", role: "homeowner", customer: { name: "R", email: "r@x.co", zip }, spec: s, report: costReport(s, RATES), flags: [], files: [], reviewUrl: "https://x", test: false }).html;
    };
    const bare = { materials: { ...DEFAULT_MATERIALS, counter: "none" } };
    expect(html({})).toContain("Project lines (design, delivery)");
    expect(html({})).toContain("Stone and delivery (outsourced)");
    expect(html(bare)).toContain(">Delivery (outsourced)");
    for (const far of [html({ install: false, pickup: true }), html({ install: false }, "90210")]) {
      expect(far).toContain("Project lines (design)");
      expect(far).toContain(">Stone (outsourced)");
    }
    expect(html({ ...bare, install: false, pickup: true })).not.toContain("(outsourced)");
  });
  it("only delivery jobs outside our four boroughs need the check", () => {
    expect(needsDeliveryCheck({ install: false }, "10451")).toBe(true);
    expect(needsDeliveryCheck({ install: false }, "11221")).toBe(false);
    expect(needsDeliveryCheck({ install: true }, "90210")).toBe(false);
    expect(needsDeliveryCheck({ install: false }, "")).toBe(false);
  });
});

describe("the stone on the wall", () => {
  it("both emails say which backsplash is in the price", () => {
    expect(receipt(spec())).toContain("4 inch stone backsplash");
    expect(receipt(spec({ materials: { ...DEFAULT_MATERIALS, splash: "full" } }))).toContain("stone up to the wall cabinets");
    expect(receipt(spec({ materials: { ...DEFAULT_MATERIALS, counter: "own" } }))).not.toMatch(/backsplash|stone up/);
  });
});

describe("a job they pick up", () => {
  const s = spec({ install: false, pickup: true });
  it("the customer is told where and that nothing is delivered or installed", () => {
    const html = receipt(s);
    expect(html).toContain("It includes design and building. Delivery and installation are not included.");
    expect(html).toContain("You pick it up in Brooklyn, by appointment.");
    expect(html).not.toContain("building and delivery");
  });
  it("the owner sees it first, also for a ZIP far away", () => {
    const html = ownerEmail({ quoteId: "12345678-1", role: "homeowner", customer: { name: "R", email: "r@x.co", zip: "90210" }, spec: s, report: costReport(s, RATES), flags: [], files: [], reviewUrl: "https://x", test: false }).html;
    expect(html).toContain("They pick it up.");
    expect(html).not.toContain("Outside New York City");
    expect(html).toContain("Left out: they pick it up");
  });
  it("the final price also says what is not in it", () => {
    const html = (how: "install" | "deliver" | "pickup", away = false) => finalEmail({ firstName: "Rosa", price: 9000, rows: [], pageUrl: "https://x", how, away }).html;
    expect(html("install")).not.toContain("not included");
    expect(html("deliver")).toContain("Installation is not included.");
    expect(html("pickup")).toContain("Delivery and installation are not included.");
    expect(html("pickup")).toContain("You pick it up in Brooklyn, by appointment.");
    const far = html("deliver", true);
    expect(far).toContain("Design and building<");
    expect(far).not.toContain("building and delivery");
    expect(far).toContain("Delivery and installation are not included.");
    expect(far).toContain("We tell you the delivery price before you pay anything.");
  });
  it("the final price says what it covers", () => {
    const html = (how: "install" | "deliver" | "pickup") => finalEmail({ firstName: "Rosa", price: 9000, rows: [], pageUrl: "https://x", how }).html;
    expect(html("install")).toContain("Design, building, delivery and installation");
    expect(html("deliver")).toContain("Design, building and delivery<");
    expect(html("pickup")).toContain("Design and building<");
  });
});

describe("what the shop should look at on a plan we follow", () => {
  const flags = (k: Parameters<typeof kitchenArea>[0]) => quoteFlags(spec({ areas: [kitchenArea(k)] })).filter((f) => f.kind === "check").map((f) => f.text);
  const list = "sink:36 dishwasher:24 base:36 range:30 base:30 fridge:36";
  it("the island's place, and what does not add up", () => {
    const island = { island: { length: 72, depth: 36, seats: false } } as never;
    const spot = "The plan does not say how far the island stands from the cabinets. We put it where every walkway is comfortable: check its place";
    expect(flags(drawnKitchen("one-wall", [192], [list], island))).toEqual([spot]);
    expect(flags(drawnKitchen("one-wall", [192], [list]))).toEqual([]);
    expect(flags(drawnKitchen("one-wall", [180], [list]))).toEqual(["Plan, wall 1: These pieces are 12 in longer than the wall. Make one smaller, or take one out."]);
    expect(flags({ ...drawnKitchen("one-wall", [192], [list], island), drawn: undefined })).toEqual([]);
  });
});
