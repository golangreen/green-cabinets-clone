import { beforeEach, describe, expect, it } from "vitest";
import { canReach, completeArea, makeArea, usePlanFlow, STORAGE_KEY } from "../store";
import { resolveMaterials } from "@plans/catalog.ts";
import { layoutArea } from "@plans/layout.ts";

const S = () => usePlanFlow.getState();

beforeEach(() => {
  S().reset();
  try { localStorage.clear(); } catch { /* ignore */ }
});

describe("plan flow store", () => {
  it("starts on the plans step with no rooms", () => {
    expect(S().step).toBe("plans");
    expect(S().spec.areas).toEqual([]);
  });

  it("adds rooms with sizes that lay out and numbered names", () => {
    const k = S().addArea("kitchen");
    const v1 = S().addArea("vanity");
    const v2 = S().addArea("vanity");
    expect(k.name).toBe("Kitchen");
    expect(v1.name).toBe("Bathroom vanity");
    expect(v2.name).toBe("Bathroom vanity 2");
    expect(S().activeAreaId).toBe(k.id);
    for (const kind of ["kitchen", "vanity", "closet", "paneling", "builtin", "bar"] as const) {
      const a = makeArea(kind);
      expect(layoutArea(a).runs.length, kind).toBeGreaterThan(0);
    }
  });

  it("will not skip ahead without rooms", () => {
    S().goTo("materials");
    expect(S().step).toBe("plans");
    S().addArea("closet");
    S().goTo("materials");
    expect(S().step).toBe("materials");
    expect(canReach("sent", S())).toBe(false);
  });

  it("updates and removes rooms, keeping the preview on a room that exists", () => {
    const a = S().addArea("kitchen");
    const b = S().addArea("bar");
    S().updateArea(a.id, { ...a, name: "Main kitchen" });
    expect(S().spec.areas[0].name).toBe("Main kitchen");
    S().removeArea(a.id);
    expect(S().spec.areas.map((x) => x.id)).toEqual([b.id]);
    expect(S().activeAreaId).toBe(b.id);
  });

  it("one material set for everything, with own choices per room", () => {
    const a = S().addArea("kitchen");
    const b = S().addArea("vanity");
    S().setMaterials({ finish: "tafisa-white--" });
    S().setAreaMaterials(b.id, { finish: "shinnoki-s4-pure-walnut" });
    let spec = S().spec;
    expect(resolveMaterials(spec, spec.areas[0]).finish).toBe("tafisa-white--");
    expect(resolveMaterials(spec, spec.areas[1]).finish).toBe("shinnoki-s4-pure-walnut");
    // The shared set still changes the kitchen, not the vanity with its own choices
    S().setMaterials({ door: "shaker" });
    spec = S().spec;
    expect(resolveMaterials(spec, spec.areas[0]).door).toBe("shaker");
    expect(resolveMaterials(spec, spec.areas[1]).door).not.toBe("shaker");
    // Back to the shared set
    S().setAreaMaterials(b.id, null);
    spec = S().spec;
    expect(spec.areas[1].materials).toBeUndefined();
    expect(resolveMaterials(spec, spec.areas[1]).finish).toBe("tafisa-white--");
    expect(a.id).toBeTruthy();
  });

  it("loads a plan read and fills in missing sizes", () => {
    S().loadRead({
      pages: [],
      model: "test",
      notes: ["Finish schedule on page 3"],
      areas: [
        { id: "k1", kind: "kitchen", name: "Kitchen", kitchen: { shape: "U", walls: [96, 144, 96] } as never, confidence: 0.4, check: "Please check the right wall" },
        { id: "", kind: "vanity", name: "" } as never,
      ],
    });
    const [k, v] = S().spec.areas;
    expect(S().source).toBe("upload");
    expect(k.kitchen!.walls).toEqual([96, 144, 96]);
    expect(k.kitchen!.appliances.sink).toBe(true);
    expect(k.check).toBe("Please check the right wall");
    expect(v.id).toBeTruthy();
    expect(v.name).toBe("Bathroom vanity");
    expect(v.vanity!.width).toBe(36);
    expect(S().readNotes).toEqual(["Finish schedule on page 3"]);
  });

  it("completeArea keeps given sizes", () => {
    const a = completeArea({ id: "c", kind: "closet", name: "Hall closet", closet: { type: "walk-in", walls: [60, 80, 60], height: 96, doors: false } });
    expect(a.closet!.walls).toEqual([60, 80, 60]);
    expect(a.closet!.height).toBe(96);
  });

  it("remembers choices across a reload and falls back when rooms are gone", async () => {
    S().addArea("kitchen");
    S().goTo("materials");
    const saved = localStorage.getItem(STORAGE_KEY);
    expect(saved).toContain("\"step\":\"materials\"");
    usePlanFlow.setState({ step: "plans", spec: { version: 1, areas: [], materials: S().spec.materials } });
    localStorage.setItem(STORAGE_KEY, saved!);
    await usePlanFlow.persist.rehydrate();
    expect(S().step).toBe("materials");
    expect(S().spec.areas.length).toBe(1);
    // A saved step that needs rooms, with no rooms, goes back to the start
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ state: { step: "design", spec: { version: 1, areas: [] } }, version: 1 }));
    await usePlanFlow.persist.rehydrate();
    expect(S().step).toBe("plans");
  });

  it("survives storage that throws", async () => {
    const orig = Storage.prototype.setItem;
    Storage.prototype.setItem = () => { throw new Error("blocked"); };
    try {
      expect(() => S().addArea("bar")).not.toThrow();
    } finally {
      Storage.prototype.setItem = orig;
    }
  });
});

describe("own choices for rooms without a countertop", () => {
  it("a closet with its own finish still has no countertop", () => {
    S().reset();
    const c = S().addArea("closet");
    S().setAreaMaterials(c.id, { finish: "tafisa-black" });
    const spec = S().spec;
    expect(resolveMaterials(spec, spec.areas[0]).counter).toBe("none");
    expect(resolveMaterials(spec, spec.areas[0]).finish).toBe("tafisa-black");
  });
});
