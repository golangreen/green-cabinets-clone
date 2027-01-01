// The colors and stones customers pick from, in customer words.
import data from "./finish-data.json";

export type ColorGroup = "light" | "medium" | "dark" | "white" | "color" | "stone";

export interface Finish {
  id: string;
  name: string;
  brand: string;
  group: ColorGroup;
  /** It shows wood grain. */
  wood: boolean;
  /** A thin layer of real wood. */
  real: boolean;
  /** "Honey light" */
  hint: string;
  /** The average color of the maker's own photo or color card. */
  hex: string;
  /** Inches of panel the photo shows: across, and along the grain. */
  size: [number, number];
  /** true: woodgrain and patterns, shown with the maker's photo. false: one even color, shown as that color. */
  photo: boolean;
  /** The maker's code, for the shop. */
  code: string;
  file: string;
}

export interface Stone {
  id: string;
  name: string;
  hint: string;
  hex: string;
  /** Inches of slab the photo shows. */
  size: [number, number];
  flat: boolean;
  file: string;
}

// Only colors whose photo or color card was checked against the maker (January 2027).
const ORDER: ColorGroup[] = ["light", "medium", "dark", "white", "color", "stone"];
const bright = (hex: string) => [1, 3, 5].reduce((s, i, k) => s + parseInt(hex.slice(i, i + 2), 16) * [0.3, 0.59, 0.11][k], 0);
/** Light woods to dark woods, then white, colors and stone looks. */
export const FINISHES = (data.finishes as Finish[]).slice().sort((a, b) => ORDER.indexOf(a.group) - ORDER.indexOf(b.group) || bright(b.hex) - bright(a.hex));
export const STONES = data.stones as Stone[];
const byId = new Map(FINISHES.map((f) => [f.id, f]));
export const finishOf = (id: string): Finish | undefined => byId.get(id);

const PHOTOS = "/finishes/vanity";
/** A small square photo for a tile. undefined: paint the tile with hex. */
export const tileOf = (f: Finish) => (f.photo ? `${PHOTOS}/${f.file}-360.webp` : undefined);
/** The sharp photo the 3D and "Look closer" use. */
export const photoOf = (f: Finish) => (f.photo ? `${PHOTOS}/${f.file}-1024.webp` : undefined);

export const FAVORITES: Array<{ title: string; ids: string[] }> = [
  { title: "Wood look, by Tafisa", ids: ["tafisa-kiss-curl", "tafisa-sheer-beauty", "tafisa-tuxedo"] },
  { title: "Real wood, by Shinnoki", ids: ["shinnoki-s4-natural-oak", "shinnoki-s4-pure-walnut", "shinnoki-s4-milk-oak"] },
  { title: "Plain and black, by Tafisa", ids: ["tafisa-snowfall", "tafisa-muse", "tafisa-black"] },
];

/** Our main panel makers first, in the owner's order. The rest wait under "More makers". */
export type MakerId = "Shinnoki" | "Egger" | "Tafisa" | "more";
export const MAKERS: Array<{ id: MakerId; name: string; about: string }> = [
  { id: "Shinnoki", name: "Shinnoki", about: "Real wood veneer, finished at the factory." },
  { id: "Egger", name: "Egger", about: "Wood looks and plain colors." },
  { id: "Tafisa", name: "Tafisa", about: "Wood looks, plain colors and stone looks. Our widest choice." },
  { id: "more", name: "More makers", about: "Plain colors from AGT and Wilsonart." },
];
const MAIN = new Set<string>(["Shinnoki", "Egger", "Tafisa"]);
export const makerOf = (f: Finish): MakerId => (MAIN.has(f.brand) ? (f.brand as MakerId) : "more");

const LOOKS: Array<{ title: string; has: (f: Finish) => boolean }> = [
  { title: "Light wood", has: (f) => f.wood && f.group === "light" },
  { title: "Medium wood", has: (f) => f.wood && f.group === "medium" },
  { title: "Dark wood", has: (f) => f.wood && f.group === "dark" },
  { title: "White", has: (f) => f.group === "white" },
  { title: "Color", has: (f) => !f.wood && f.group !== "white" && f.group !== "stone" },
  { title: "Stone look", has: (f) => f.group === "stone" },
  { title: "More wood looks", has: () => true },
];
/** One maker's colors, in groups people search by. Every color is in one group. */
export function byLook(maker: MakerId): Array<{ title: string; items: Finish[] }> {
  let left = FINISHES.filter((f) => makerOf(f) === maker);
  return LOOKS.map(({ title, has }) => {
    const items = left.filter(has);
    left = left.filter((f) => !items.includes(f));
    return { title, items };
  }).filter((g) => g.items.length);
}

export type Chip = "all" | "light" | "medium" | "dark" | "real" | "white" | "color";
export const CHIPS: Array<{ id: Chip; name: string }> = [
  { id: "all", name: "All" },
  { id: "light", name: "Light wood" },
  { id: "medium", name: "Medium wood" },
  { id: "dark", name: "Dark wood" },
  { id: "real", name: "Real wood" },
  { id: "white", name: "White" },
  { id: "color", name: "Color" },
];

export function findFinishes(chip: Chip, text: string): Finish[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  return FINISHES.filter((f) => {
    if (chip === "real" && !f.real) return false;
    if ((chip === "light" || chip === "medium" || chip === "dark") && !(f.wood && f.group === chip)) return false;
    if (chip === "white" && f.group !== "white") return false;
    if (chip === "color" && (f.wood || f.group === "white")) return false;
    const hay = `${f.name} ${f.hint} ${f.brand} ${f.group} ${f.real ? "real wood veneer" : ""} ${f.code}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

export const OWN_TOP = "own";
export const LEAD_STONES = ["raphael-borghini-extra", "raphael-calacatta-noah", "raphael-pure-white-engineered-stone", "raphael-calacatta-itali", "raphael-navona-travertine", "raphael-nero-marquina-marble"];
const stones = new Map(STONES.map((s) => [s.id, s]));
export const stoneOf = (id: string): Stone | undefined => stones.get(id);
export const stoneName = (id: string) => (id === OWN_TOP ? "My own top" : (stones.get(id)?.name ?? "Stone"));
export const stoneTile = (s: Stone) => (s.flat ? undefined : `${PHOTOS}/${s.file}-360.webp`);
export const stonePhoto = (s: Stone, wide: boolean) => (s.flat ? undefined : `${PHOTOS}/${s.file}-${wide ? 2048 : 1024}.webp`);
