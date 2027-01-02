import { describe, expect, it } from "vitest";
import type { Area, AreaLayout } from "@plans/types.ts";
import { layoutArea } from "@plans/layout.ts";
import { cornerCovered } from "../corner";

const appliances = { sink: true, dishwasher: true, range: true, rangeWidth: 36, fridge: true, fridgeWidth: 36, hood: true };
/** A U that follows a plan. The right wall's cabinets start `gap` inches from the corner. */
const plan = (gap: number) =>
  layoutArea({
    id: "a1",
    kind: "kitchen",
    name: "Kitchen",
    kitchen: {
      shape: "U",
      walls: [114, 156, 114],
      uppers: true,
      upperHeight: 36,
      ceiling: 96,
      tallUnits: 0,
      appliances,
      drawn: {
        walls: [
          { floor: [{ kind: "base", width: 18 }, { kind: "range", width: 36 }, { kind: "drawers", width: 18 }, { kind: "corner", width: 42, code: "BBC42" }], upper: [{ kind: "wall", width: 18 }, { kind: "hood", width: 36 }, { kind: "wall", width: 24 }, { kind: "wall", width: 24 }] },
          { floor: [{ kind: "corner", width: 24 }, { kind: "base", width: 21 }, { kind: "dishwasher", width: 24 }, { kind: "sink", width: 36 }, { kind: "base", width: 15 }, { kind: "corner", width: 36, code: "LS36" }], upper: [{ kind: "wall", width: 39 }, { kind: "wall", width: 30 }, { kind: "open", width: 36 }, { kind: "wall", width: 24 }, { kind: "wall", width: 27 }] },
          { floor: [{ kind: "corner", width: 36, code: "LS36" }, { kind: "drawers", width: 24 }, { kind: "base", width: 18 }, { kind: "fridge", width: 36 }], upper: [{ kind: "open", width: gap }, { kind: "wall", width: 60 - gap }, { kind: "wall", width: 18 }, { kind: "wall", width: 36 }] },
        ],
      },
    },
  } as unknown as Area);

const corners = (l: AreaLayout, kind: string) => l.runs.flatMap((run) => run.pieces.filter((p) => p.kind === kind).map((p) => cornerCovered(l, run, p)));

describe("cornerCovered: does the other wall hide the end of a corner cabinet?", () => {
  it("a wall cabinet in a corner where the next wall's cabinets start further along is not hidden", () => {
    // left corner: the other wall reaches it; right corner: it starts 36 in away
    expect(corners(plan(36), "corner-wall")).toEqual([true, false]);
  });
  it("the same corner is hidden once the next wall's cabinets reach it", () => {
    expect(corners(plan(12), "corner-wall")).toEqual([true, true]);
  });
  it("floor cabinets that turn the corner hide the end of the corner cabinet", () => {
    expect(corners(plan(36), "corner-base")).toEqual([true, true]);
  });
});
