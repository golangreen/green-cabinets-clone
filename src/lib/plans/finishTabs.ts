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

// ------------------------------------------------------------ by look

export type FinishLook = "light-wood" | "dark-wood" | "white" | "color";

export const FINISH_LOOKS: Array<{ id: FinishLook; label: string }> = [
  { id: "light-wood", label: "Light wood" },
  { id: "dark-wood", label: "Dark wood" },
  { id: "white", label: "White" },
  { id: "color", label: "Color" },
];

// Finishes with a supplier photo carry no color of their own, so their looks are listed here
// (sorted by the average color of each photo). Any other Tafisa or Shinnoki is a light wood.
const PHOTO_LOOKS: Partial<Record<FinishLook, string>> = {
  "dark-wood":
    "tafisa-prodigy tafisa-maestro tafisa-pioneer tafisa-black tafisa-beach-memories tafisa-fashionista tafisa-kiss-curl tafisa-tea-for-two tafisa-candlelight tafisa-sweet-&amp;-savory tafisa-salt-of-the-earth tafisa-rocky-mountain tafisa-sunday-brunch tafisa-sugar-on-ice tafisa-bora-bora tafisa-antigua tafisa-rustik-cherry tafisa-hot-cinnamon tafisa-copa-cabana tafisa-summer-flame tafisa-dark-rum-cherry tafisa-shiraz-cherry tafisa-iron-horse tafisa-new-wave tafisa-sunset-cruise tafisa-home-sweet-home tafisa-urban-vibe tafisa-southwester tafisa-breakwater tafisa-first-class tafisa-tuxedo tafisa-grenada tafisa-truffle tafisa-spring-blossom tafisa-chocolate-pear-tree tafisa-dark-chocolate tafisa-latitude-west tafisa-tête-à-tête tafisa-black-tie tafisa-after-hours tafisa-camera-obscura shinnoki-s4-terra-sapele shinnoki-s4-cinnamon-triba shinnoki-s4-smoked-walnut shinnoki-s4-pure-walnut shinnoki-s4-shadow-eucalyptus shinnoki-s4-burley-oak shinnoki-s4-stardust-walnut shinnoki-s4-raven-oak",
  white:
    "tafisa-winter-fun! tafisa-latitude-north tafisa-white-chocolate tafisa-fogo-harbour tafisa-carte-blanche tafisa-white tafisa-white-- tafisa-glacier-white tafisa-classic-white tafisa-froth-of-sea tafisa-vanilla-orchid tafisa-gardenia tafisa-cashmere tafisa-snowfall tafisa-ivory tafisa-winter-horizon",
  color:
    "tafisa-brushed-aluminum tafisa-cream-puff tafisa-sea-fog tafisa-daybreak tafisa-milky-way tafisa-slate tafisa-sundown tafisa-sand-castle tafisa-tiramisu tafisa-sunflower tafisa-steampunk tafisa-terrarossa tafisa-sage-leaf tafisa-secret-garden tafisa-eucalyptus tafisa-summer-drops tafisa-rain-cloud tafisa-shadows tafisa-north-wind tafisa-evening-star tafisa-steel-blue tafisa-moonlight tafisa-calm-sea tafisa-midnight-sun tafisa-starry-night",
};
const photoLook = new Map<string, FinishLook>(
  (Object.entries(PHOTO_LOOKS) as Array<[FinishLook, string]>).flatMap(([look, ids]) => ids.split(" ").map((id) => [id, look] as [string, FinishLook])),
);

/** How a finish looks, in the four words people use. */
export function finishLook(f: FinishInfo): FinishLook {
  const listed = photoLook.get(f.id);
  if (listed) return listed;
  const m = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(f.hex || "");
  if (!m) return "light-wood";
  const light = 0.2126 * parseInt(m[1], 16) + 0.7152 * parseInt(m[2], 16) + 0.0722 * parseInt(m[3], 16);
  if (light >= 212) return "white";
  if (!f.woodgrain) return "color";
  return light >= 125 ? "light-wood" : "dark-wood";
}

/** Every door finish with this look, from all suppliers and the paints. */
export function finishesByLook(look: FinishLook): FinishInfo[] {
  return finishTabs().flatMap((t) => t.items).filter((f) => finishLook(f) === look);
}
