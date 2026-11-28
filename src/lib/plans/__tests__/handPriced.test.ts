import { describe, expect, it } from "vitest";
import { HAND_REASONS, handPricedReason } from "@plans/sell.ts";
import { takeoff } from "@plans/takeoff.ts";
import { defaultKitchen } from "@plans/layout.ts";
import { DEFAULT_MATERIALS } from "@plans/catalog.ts";
import type { Area, ProjectSpec } from "@plans/types.ts";

const spec = (areas: Area[], extra: Partial<ProjectSpec> = {}): ProjectSpec => ({ version: 1, areas, materials: DEFAULT_MATERIALS, projectType: "home", ...extra });
const reason = (s: ProjectSpec) => handPricedReason(s, takeoff(s), 20000);

describe("jobs priced by hand", () => {
  it("an island that was asked for but does not fit is never priced without it", () => {
    const k: Area = { id: "k", kind: "kitchen", name: "Kitchen", kitchen: { ...defaultKitchen(), shape: "U", walls: [120, 168, 120], island: { length: 96, depth: 40, seats: true } } };
    expect(reason(spec([k]))).toBe(HAND_REASONS.island);
  });
  it("long banquettes are restaurant work", () => {
    const b: Area = { id: "b", kind: "builtin", name: "Banquette", builtin: { type: "bench", length: 55 * 12, height: 18, depth: 20 } };
    expect(reason(spec([b]))).toBe(HAND_REASONS.banquette);
  });
  it("three or more rooms that are not kitchens or vanities", () => {
    const p = (id: string): Area => ({ id, kind: "paneling", name: `Wall ${id}`, paneling: { length: 96, height: 40, style: "flat" } });
    expect(reason(spec([p("a"), p("b"), p("c")]))).toBe(HAND_REASONS.manyRooms);
  });
  it("a big plan set with a bar is commercial", () => {
    const bar: Area = { id: "r", kind: "bar", name: "Bar", bar: { length: 120, backBar: false, seats: true } };
    expect(reason(spec([bar], { source: { pages: 22 } }))).toBe(HAND_REASONS.business);
  });
  it("a normal home kitchen still gets an instant price", () => {
    const k: Area = { id: "k", kind: "kitchen", name: "Kitchen", kitchen: defaultKitchen() };
    expect(reason(spec([k]))).toBeUndefined();
  });
});
