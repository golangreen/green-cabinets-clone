// Price my plans: the supplier tabs of the "All finishes" list, in plain words.
// No screen or store code in here: the website and the iPhone app's bundled engine share it.
import { PAINT_COLORS } from "@plans/catalog.ts";
import { finishGroups, lookupFinish, type FinishInfo } from "./finishLookup";

export type FinishTab = "Tafisa" | "Shinnoki" | "Egger" | "More" | "Painted";

/** Tab names in plain words ("More" is the tough laminates and high gloss). */
export const FINISH_TAB_LABELS: Record<FinishTab, string> = { Tafisa: "Tafisa", Shinnoki: "Shinnoki", Egger: "Egger", More: "Laminate and gloss", Painted: "Painted" };

/** One line under the tabs. */
export const FINISH_TAB_BLURBS: Record<FinishTab, string> = {
  Tafisa: "Durable panels in warm wood looks and solid colors.",
  Shinnoki: "Real wood veneer, ready to use. Oak, walnut and more.",
  Egger: "European panels with deep textures.",
  More: "Extra-tough laminate from Wilsonart, and high-gloss acrylic from AGT. Easy to clean.",
  Painted: "Painted doors. We can match any paint color you like.",
};

/** The tabs that have something in them, each with its finishes. */
export function finishTabs(groups: Array<{ brand: string; items: FinishInfo[] }> = finishGroups()): Array<{ id: FinishTab; items: FinishInfo[] }> {
  const by = (b: string) => groups.find((g) => g.brand === b)?.items || [];
  const paint = PAINT_COLORS.map((p) => lookupFinish(p.id)).filter(Boolean) as FinishInfo[];
  const out: Array<{ id: FinishTab; items: FinishInfo[] }> = [
    { id: "Tafisa", items: by("Tafisa") },
    { id: "Shinnoki", items: by("Shinnoki") },
    { id: "Egger", items: by("Egger") },
    { id: "More", items: [...by("Wilsonart"), ...by("AGT")] },
    { id: "Painted", items: paint },
  ];
  return out.filter((t) => t.items.length);
}
