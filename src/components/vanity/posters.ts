// The picture that ships with the page, one for each kind of screen. Each is the live 3D view itself,
// taken on a screen of size `shot` (scripts/build-vanity-posters.mjs), so nothing moves when the 3D takes over.
// Exactly one fits any screen: the page preloads only that one.
export interface Poster {
  file: string;
  media: string;
  shot: [number, number];
}

const one = (file: string, shot: [number, number], ...media: string[]): Poster => ({ file: `/finishes/vanity/${file}.webp`, shot, media: media.map((m) => `(${m})`).join(" and ") });
const LAND = "orientation: landscape";
const PORT = "orientation: portrait";

export const POSTERS: Poster[] = [
  one("first-wide", [1440, 900], "min-width: 1024px"),
  // an open iPhone Duo on its side; any phone on its side
  one("first-book", [951, 585], "min-width: 560px", "max-width: 1023.98px", "min-height: 481px", LAND),
  one("first-slim", [594, 368], "min-width: 560px", "max-width: 640px", "max-height: 480.98px", LAND),
  one("first-side", [844, 340], "min-width: 640.02px", "max-width: 1023.98px", "max-height: 480.98px", LAND),
  // a tablet; an open iPhone Duo held upright
  one("first-tablet", [820, 1106], "min-width: 700px", "max-width: 1023.98px", PORT),
  one("first-open", [669, 867], "min-width: 560px", "max-width: 699.98px", PORT),
  // a closed iPhone Duo; an iPhone with Safari's bars; without them
  one("first-short", [382, 580], "max-width: 559.98px", "max-height: 599.98px"),
  one("first-phone", [390, 664], "max-width: 559.98px", "min-height: 600px", "max-height: 739.98px"),
  one("first-tall", [390, 820], "max-width: 559.98px", "min-height: 740px"),
];
