// The design in plain words: for screen readers, the quote card and the emails.
import { isFlatMirror, mirrorName } from "@/lib/vanity/cabinet";
import { finishOf, stoneName } from "@/lib/vanity/catalog";
import { inches } from "@/lib/vanity/price";
import { countFronts, layoutVanity } from "@/lib/vanity/layout";
import { styleOf } from "@/lib/vanity/rules";
import { finishWords } from "@/lib/vanity/say";
import type { VanityDesign } from "@/lib/vanity/types";

export const HANDLE_NAMES = { channel: "No handles", push: "Push to open", bar: "Bar handles", knob: "Round handles", edge: "Edge handles" } as const;
export const METAL_NAMES = { brass: "Brass", black: "Black", nickel: "Nickel", chrome: "Chrome" } as const;
export const SHELF_NAMES = { none: "None", left: "Left", middle: "Middle", right: "Right", both: "Both sides" } as const;
export const CABINET_NAMES = { "framed-shelf": "Framed, with an open shelf", framed: "Framed", led: "Lighted mirror, no storage" } as const;

const many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** What is really on the front: "3 drawers", "2 doors, 2 drawers". A style name can say two where the size has one. */
export function fronts(d: VanityDesign): string {
  const { drawers, doors } = countFronts(d);
  return [doors && many(doors, "door"), drawers && many(drawers, "drawer")].filter(Boolean).join(", ");
}
const styleWords = (d: VanityDesign) => (d.style === "stone-apron" || d.style === "powder" ? `${styleOf(d.style).name}, ${fronts(d)}` : fronts(d));

/** "36 inches wide, Sheer Beauty color, 2 drawers, 1 sink." */
export function say(d: VanityDesign): string {
  const f = finishOf(d.finish);
  const wood = f ? `${f.name}${f.wood ? " wood" : ""}` : "";
  if (d.piece === "cabinet") return `${mirrorName(d.cabinet)}, ${inches(d.cabinet.width)} inches wide, ${wood}.`;
  return `${inches(d.width)} inches wide, ${wood}, ${styleWords(d).toLowerCase()}, ${many(d.sinks, "sink")}.`;
}

/** Label and value pairs, for the customer. No trade words. */
export function summary(d: VanityDesign): Array<[string, string]> {
  const rows: Array<[string, string]> = [];
  if (d.piece !== "cabinet") {
    const L = layoutVanity(d);
    rows.push(["Vanity", `${inches(d.width)} in wide, ${inches(d.depth)} in deep, top at ${inches(L.counterTop)} in`]);
    rows.push(["Style", `${styleWords(d)}, ${d.mount === "floating" ? "floating" : "on the floor"}, ${many(d.sinks, "sink")}`]);
  }
  rows.push(["Color", finishWords(d.finish)]);
  if (d.piece !== "cabinet") {
    rows.push(["Stone top", stoneName(d.counter)]);
    const metal = d.handle === "channel" || d.handle === "push" ? "" : `, ${METAL_NAMES[d.metal].toLowerCase()}`;
    rows.push(["Handles", `${HANDLE_NAMES[d.handle]}${metal}`]);
    rows.push(["Faucet color", METAL_NAMES[d.metal]]);
    if (d.shelf !== "none") rows.push(["Open shelves", SHELF_NAMES[d.shelf]]);
    if (d.openBase) rows.push(["Open shelf at the bottom", "Yes"]);
    if (d.qty > 1) rows.push(["How many", String(d.qty)]);
  }
  if (d.piece !== "vanity") {
    const size = `${inches(d.cabinet.width)} in wide, ${inches(d.cabinet.height)} in high`;
    rows.push(isFlatMirror(d.cabinet) ? ["Lighted mirror", `${size}, no storage`] : ["Mirror cabinet", `${size}, ${CABINET_NAMES[d.cabinet.style].toLowerCase()}`]);
  }
  return rows;
}

/** The design in three or four short lines, for the quote card. */
export function short(d: VanityDesign): string[] {
  const f = finishOf(d.finish);
  const out: string[] = [];
  if (d.piece !== "cabinet") out.push(`${d.qty > 1 ? `${d.qty} vanities, ` : ""}${inches(d.width)} in wide, ${inches(d.depth)} in deep`, `${styleWords(d)}, ${d.mount === "floating" ? "floating" : "on the floor"}, ${many(d.sinks, "sink")}`);
  if (d.piece !== "vanity") out.push(`${isFlatMirror(d.cabinet) ? "Lighted mirror" : "Mirror cabinet"}, ${inches(d.cabinet.width)} in wide`);
  if (f) out.push(`${f.name} by ${f.brand}`);
  if (d.piece !== "cabinet") out.push(d.counter === "own" ? "My own top" : `${stoneName(d.counter)} stone top`);
  return out;
}
