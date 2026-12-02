// The server's spec validator keeps every field that changes a price. Zod drops unknown
// keys, so a field missing here would make the server price a different job than the screen.
import { describe, expect, it } from "vitest";
import { createSchema, customerSpecSchema, ownerSpecSchema } from "../../../../supabase/functions/_shared/plans-server/validate.ts";
import type { ProjectSpec } from "@plans/types.ts";

const spec: ProjectSpec = {
  version: 1,
  projectType: "business",
  install: false,
  source: { pages: 12, files: 1, read: "partial", skipped: 3 },
  materials: { door: "shaker", finish: "tafisa-white--", counter: "raphael-patagonia", hardware: "black" },
  areas: [
    {
      id: "k1",
      kind: "kitchen",
      name: "Kitchen",
      count: 2,
      kitchen: {
        shape: "L",
        walls: [144, 120],
        uppers: true,
        upperHeight: 36,
        ceiling: 108,
        tallUnits: 1,
        peninsula: { length: 72, depth: 30, seats: true },
        appliances: { sink: true, dishwasher: true, range: true, fridge: true, hood: true },
        cabinets: [{ code: "B24", kind: "base", width: 24, qty: 2, confidence: 0.4 }],
      },
    },
  ],
};

describe("server spec validator", () => {
  it("keeps installation, home or business, skipped pages, copies, peninsulas and code confidence", () => {
    const out = customerSpecSchema.parse(spec) as unknown as ProjectSpec;
    expect(out.install).toBe(false);
    expect(out.projectType).toBe("business");
    expect(out.source?.skipped).toBe(3);
    expect(out.areas[0].count).toBe(2);
    expect(out.areas[0].kitchen?.peninsula).toEqual({ length: 72, depth: 30, seats: true });
    expect(out.areas[0].kitchen?.cabinets?.[0].confidence).toBe(0.4);
  });

  it("keeps the same fields for the owner, plus extras", () => {
    const out = ownerSpecSchema.parse({ ...spec, extras: [{ id: "x1", label: "Crown", price: 400 }] }) as unknown as ProjectSpec;
    expect(out.install).toBe(false);
    expect(out.areas[0].kitchen?.peninsula?.length).toBe(72);
    expect(out.extras?.[0].price).toBe(400);
  });

  it("refuses a wrong installation value and silly copies", () => {
    expect(customerSpecSchema.safeParse({ ...spec, install: "yes" }).success).toBe(false);
    expect(customerSpecSchema.safeParse({ ...spec, areas: [{ ...spec.areas[0], count: 0 }] }).success).toBe(false);
  });
});

describe("create body channel", () => {
  const body = {
    spec,
    customer: { name: "Sam", email: "sam@example.com" },
    role: "homeowner",
    guard: { hp: "", elapsedMs: 5000 },
  };

  it("keeps channel app so the server can leave app designs free", () => {
    expect(createSchema.parse({ ...body, channel: "app" }).channel).toBe("app");
    expect(createSchema.parse({ ...body, channel: "web" }).channel).toBe("web");
  });

  it("gives web when the channel is missing, and refuses any other channel", () => {
    expect(createSchema.parse(body).channel).toBe("web");
    expect(createSchema.safeParse({ ...body, channel: "kiosk" }).success).toBe(false);
  });
});
