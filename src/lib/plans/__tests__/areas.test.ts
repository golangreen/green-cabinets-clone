import { beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import type { Area, PlanRead, ProjectSpec } from "@plans/types.ts";
import { DEFAULT_MATERIALS } from "@plans/catalog.ts";
import * as areas from "../areas";
import { completeArea, makeArea, newAreaId, readCoverage, specFromRead } from "../areas";
import * as store from "../store";
import { usePlanFlow } from "../store";

const S = () => usePlanFlow.getState();

beforeEach(() => {
  S().reset();
  try { localStorage.clear(); } catch { /* ignore */ }
});

/** A room that came back with no id: completeArea makes one up, so compare with it blanked. */
function blankGeneratedIds(spec: ProjectSpec, generated: string[]): ProjectSpec {
  return { ...spec, areas: spec.areas.map((a) => (generated.includes(a.name) ? { ...a, id: "<new>" } : a)) };
}

describe("areas.ts (pure area helpers)", () => {
  it("exports the area helpers and specFromRead", () => {
    expect(typeof areas.newAreaId).toBe("function");
    expect(typeof areas.makeArea).toBe("function");
    expect(typeof areas.completeArea).toBe("function");
    expect(typeof areas.specFromRead).toBe("function");
  });

  it("store.ts still exports the same helpers (the website imports them from there)", () => {
    expect(store.newAreaId).toBe(areas.newAreaId);
    expect(store.makeArea).toBe(areas.makeArea);
    expect(store.completeArea).toBe(areas.completeArea);
    expect(store.readCoverage).toBe(areas.readCoverage);
  });

  it("newAreaId gives a different id every time", () => {
    const ids = new Set(Array.from({ length: 50 }, () => newAreaId()));
    expect(ids.size).toBe(50);
  });

  it("makeArea gives a new vanity its starting sizes", () => {
    const v = makeArea("vanity");
    expect(v.vanity).toEqual({ width: 36, depth: 21, sinks: 1, mount: "floating" });
    expect(v.name).toBe("Bathroom vanity");
  });

  it("makeArea numbers a second room of the same kind", () => {
    const first = makeArea("vanity");
    expect(makeArea("vanity", [first]).name).toBe("Bathroom vanity 2");
  });

  it("completeArea fills a room the plan reader left empty", () => {
    const a = completeArea({ id: "", kind: "vanity", name: "" });
    expect(a.id).toBeTruthy();
    expect(a.name).toBe("Bathroom vanity");
    expect(a.vanity!.width).toBe(36);
  });

  it("the source of areas.ts imports neither zustand nor react", () => {
    const text = fs.readFileSync(path.resolve(__dirname, "../areas.ts"), "utf8");
    expect(text).not.toMatch(/zustand/i);
    expect(text).not.toMatch(/react/i);
  });
});

describe("specFromRead", () => {
  // The fixture the store test uses for loadRead.
  const fixture = (): PlanRead => ({
    pages: [],
    model: "test",
    notes: ["Finish schedule on page 3"],
    areas: [
      { id: "k1", kind: "kitchen", name: "Kitchen", kitchen: { shape: "U", walls: [96, 144, 96] } as never, confidence: 0.4, check: "Please check the right wall" },
      { id: "", kind: "vanity", name: "" } as never,
    ],
  });

  it("gives the same spec as the store's loadRead", () => {
    const before = JSON.parse(JSON.stringify(S().spec)) as ProjectSpec;
    S().loadRead(fixture());
    const expected = S().spec;
    const got = specFromRead(before, fixture(), {});
    expect(blankGeneratedIds(got, ["Bathroom vanity"])).toEqual(blankGeneratedIds(expected, ["Bathroom vanity"]));
    expect(got.areas[0].kitchen!.walls).toEqual([96, 144, 96]);
    expect(got.areas[1].id).toBeTruthy();
    expect(got.source).toEqual({ pages: undefined, files: undefined, read: "ai" });
  });

  it("does not change the spec it is given", () => {
    const before = S().spec;
    const snapshot = JSON.parse(JSON.stringify(before));
    specFromRead(before, fixture(), {});
    expect(before).toEqual(snapshot);
  });

  it("adds after the typed rooms and renames a repeat when appending", () => {
    S().addArea("vanity");
    const before = JSON.parse(JSON.stringify(S().spec)) as ProjectSpec;
    const read: PlanRead = { pages: [], model: "", notes: [], areas: [{ id: "v", kind: "vanity", name: "Bathroom vanity" } as Area] };
    S().loadRead(read, { append: true });
    const got = specFromRead(before, read, { append: true });
    expect(got).toEqual(S().spec);
    expect(got.areas.map((a) => a.name)).toEqual(["Bathroom vanity", "Bathroom vanity (from your plans)"]);
  });

  it("starts the home or business question answered from the read, and keeps an answer the person gave", () => {
    const read = { pages: [], areas: [], notes: [], model: "", projectType: "business" } as unknown as PlanRead;
    const empty: ProjectSpec = { version: 1, areas: [], materials: { ...DEFAULT_MATERIALS } };
    expect((specFromRead(empty, read, {}) as { projectType?: string }).projectType).toBe("business");
    const answered = { ...empty, projectType: "home" } as ProjectSpec;
    expect((specFromRead(answered, read, {}) as { projectType?: string }).projectType).toBe("home");
    expect("projectType" in specFromRead(empty, { ...read, projectType: "castle" } as unknown as PlanRead, {})).toBe(false);
  });

  it("says a partial read was partial, with the page and file counts", () => {
    S().setPlanFiles([{ name: "a.pdf", size: 1 }, { name: "b.pdf", size: 2 }]);
    const before = JSON.parse(JSON.stringify(S().spec)) as ProjectSpec;
    const read = { pages: [], areas: [], notes: [], model: "", partial: true, skippedPages: [3] } as PlanRead;
    S().loadRead(read, { totalPages: 4 });
    const got = specFromRead(before, read, { totalPages: 4, planFileCount: 2 });
    expect(got).toEqual(S().spec);
    expect(got.source).toEqual({ pages: 4, files: 2, read: "partial" });
    expect(readCoverage(read, 4)).toEqual({ total: 4, read: 3 });
  });

  it("keeps the source the reader gave, turning a failed read into a partial one", () => {
    const read = { pages: [], areas: [], notes: [], model: "", source: { pages: 9, read: "failed" } } as PlanRead;
    const empty: ProjectSpec = { version: 1, areas: [], materials: { ...DEFAULT_MATERIALS } };
    expect(specFromRead(empty, read, { planFileCount: 3 }).source).toEqual({ pages: 9, files: 3, read: "partial" });
  });
});
