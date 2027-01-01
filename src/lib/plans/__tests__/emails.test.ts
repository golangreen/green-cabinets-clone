// What the emails say about plans sent alone, business jobs and delivery outside the city.
import { beforeAll, describe, expect, it } from "vitest";
import { costReport, sellTable } from "@plans/engine.ts";
import { customerPrice } from "@plans/sell.ts";
import { RATES } from "@plans/rates.example.ts";
import type { ProjectSpec } from "@plans/types.ts";
import { needsDeliveryCheck } from "@plans/area.ts";
import { DEFAULT_MATERIALS } from "@plans/catalog.ts";
import { makeArea } from "../areas";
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
  it("the final price says what it covers", () => {
    const html = (how: "install" | "deliver" | "pickup") => finalEmail({ firstName: "Rosa", price: 9000, rows: [], pageUrl: "https://x", how }).html;
    expect(html("install")).toContain("Design, building, delivery and installation");
    expect(html("deliver")).toContain("Design, building and delivery<");
    expect(html("pickup")).toContain("Design and building<");
  });
});
