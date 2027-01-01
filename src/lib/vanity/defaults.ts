import type { VanityDesign } from "./types";

/** The first vanity everybody sees: the size most small New York bathrooms take, in honey light wood. */
export const DEFAULT_DESIGN: VanityDesign = {
  piece: "vanity",
  style: "two-drawer",
  width: 36,
  height: 20,
  depth: 21,
  counterHeight: 34,
  mount: "floating",
  sinks: 1,
  sink: "undermount",
  sinkSide: "center",
  faucet: "deck",
  rowSplit: "even",
  shelf: "none",
  shelfWidth: 12,
  openBase: false,
  finish: "tafisa-sheer-beauty",
  grain: "across",
  handle: "channel",
  metal: "brass",
  counter: "raphael-borghini-extra",
  // nobody asked yet: the shop sheet says so
  drain: "unsure",
  wallLeft: false,
  wallRight: false,
  qty: 1,
  cabinet: { style: "framed-shelf", width: 36, height: 32, depth: 5, mount: "surface", shelf: "right", shelfWidth: 8, openBase: false, qty: 1 },
  wall: "plaster",
};
